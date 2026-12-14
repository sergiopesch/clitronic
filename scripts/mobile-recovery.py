"""Safari compatibility checks with no API key or paid requests."""

import argparse
import base64
import shutil
import traceback
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def check(browser, device, mode, url):
    page = browser.new_page(**device)
    errors, calls = [], []
    page.on('pageerror', lambda exc: errors.append(str(exc)))

    def respond(route):
        name = route.request.url.split('/')[-1]
        calls.append(name)
        if name == 'demo':
            route.fulfill(json={'remainingMs': 60000})
        elif name == 'transcribe':
            route.fulfill(json={'text': 'Make it blue.'})
        else:
            route.abort()

    def button(name):
        return page.get_by_role('button', name=name, exact=True)

    page.route('**/api/**', respond)
    if mode == 'blocked':
        page.route('**/voice-frames.js', lambda route: route.abort())
    if mode == 'stalled':
        page.route('**/voice-frames.js', lambda route: route.fulfill(
            content_type='text/javascript',
            body="""registerProcessor('voice-frames', class extends AudioWorkletProcessor {
              process() { return true; }
            });"""))
    page.goto(url, wait_until='networkidle')
    page.evaluate("""mode => {
      // WebKit can omit Blob request bodies from Playwright's network events.
      // Inspect the WAV header at the fetch boundary in both engines.
      const gate = new Promise(resolve => {window.accept = resolve});
      const send = window.fetch;
      window.fetch = function(url, options) {
        if (url === '/api/transcribe') window.upload = options.body;
        const response = send.call(window, url, options);
        if (url === '/api/demo' && (mode === 'cancel' || mode === 'pending')) {
          return response.then(async result => {await gate; return result});
        }
        return response;
      };
      if (mode === 'legacy') Object.defineProperty(window, 'AudioWorkletNode', {value: undefined});
      navigator.mediaDevices.getUserMedia = async () => {
        if(mode === 'denied') throw new DOMException('blocked', 'NotAllowedError');
        window.mic = new AudioContext();
        window.dest = mic.createMediaStreamDestination();
        await mic.resume();
        window.track = dest.stream.getAudioTracks()[0];
        return dest.stream;
      };
    }""", mode)
    button('Tap to talk').tap()
    if mode == 'denied':
        expect(button('Retry live voice')).to_be_visible()
        expect(page.locator('main').get_by_role('alert')).to_contain_text('Microphone')
        button('Try by touch').tap()
        button('LED circuit').tap()
        button('Make it blink').tap()
        expect(page.locator('[data-hz="1"]')).to_be_visible()
        button('Close').tap()
        button('Ohm’s law').tap()
        button('Double voltage').tap()
        expect(page.locator('output')).to_contain_text('10 mA')
        button('Close').tap()
        button('Waveforms').tap()
        button('Square wave').tap()
        button('Double frequency').tap()
        expect(page.locator('output')).to_contain_text('square · 4 Hz · 250 ms')
        assert calls == []
    else:
        expect(page.get_by_text('Listening…', exact=True)).to_be_visible(timeout=9000)
        assert not page.locator('.breadboard, .experiment').count()
        page.evaluate("""async () => {
          Object.defineProperty(track, 'muted', {value: true, configurable: true});
          track.dispatchEvent(new Event('mute'));
          await new Promise(r => setTimeout(r, 300));
          delete track.muted;
          track.dispatchEvent(new Event('unmute'));
        }""")
        expect(page.get_by_text('Listening…', exact=True)).to_be_visible(timeout=8000)
        sample = Path(__file__).resolve().parents[1] / 'tests/fixtures/make-it-blue.wav'
        page.evaluate("""async data => {
          const source = mic.createBufferSource();
          source.buffer = await mic.decodeAudioData(Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer);
          source.connect(dest);
          source.start();
        }""", base64.b64encode(sample.read_bytes()).decode())
        if mode in ('cancel', 'pending'):
            expect(page.get_by_text('Transcribing…', exact=True)).to_be_visible(timeout=8000)
            page.wait_for_timeout(250)
            assert calls == ['demo']
            if mode == 'cancel':
                button('End').tap()
            page.evaluate('accept()')
        if mode == 'cancel':
            page.wait_for_timeout(350)
            assert calls == ['demo']
        else:
            expect(page.locator('.breadboard figcaption')).to_contain_text('1.8 mA', timeout=8000)
            assert calls == ['demo', 'transcribe']
            assert page.evaluate('async () => new DataView(await upload.arrayBuffer()).getUint32(24, true)') == 16000
            button('End').tap()
        expect(button('Tap to talk')).to_be_visible()
        assert page.evaluate("track.readyState === 'ended'")
    assert not errors, errors
    page.context.close()
    print(f'::notice title=Recovery::Passed {mode}', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--webkit', action='store_true')
    parser.add_argument('--production', action='store_true')
    args = parser.parse_args()
    with sync_playwright() as p:
        browser = p.webkit.launch() if args.webkit else p.chromium.launch(
            executable_path=shutil.which('google-chrome') or shutil.which('chromium'))
        url = 'https://clitronic.vercel.app/' if args.production else 'http://localhost:3000/'
        failures = []
        for mode in ['denied', 'blocked', 'legacy', 'stalled', 'normal', 'pending', 'cancel']:
            try:
                check(browser, p.devices['iPhone 13'], mode, url)
            except Exception as exc:
                line = next(f.lineno for f in traceback.extract_tb(exc.__traceback__) if f.name == 'check')
                print(f'::error title=Recovery::{mode} {type(exc).__name__} at line {line}', flush=True)
                failures.append(mode)
                traceback.print_exc()
        browser.close()
        if failures:
            raise SystemExit(f'Failed recovery cases: {failures}')
