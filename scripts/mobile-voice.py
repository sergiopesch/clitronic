"""Check the production voice pipeline with touch input and a synthetic microphone."""

import argparse
import base64
import os
import re
import shutil
import time
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


def mark(message):
    if os.getenv('GITHUB_ACTIONS'):
        print('::notice title=Mobile voice::' + message, flush=True)
    else:
        print(message, flush=True)


def check(url, webkit):
    sample = Path(__file__).resolve().parents[1] / 'tests/fixtures/esp32-sensor.wav'
    with sync_playwright() as p:
        if webkit:
            browser = p.webkit.launch()
            page = browser.new_page(**p.devices['iPhone 13'])
        else:
            browser = p.chromium.launch(executable_path=shutil.which('google-chrome') or shutil.which('chromium'))
            page = browser.new_page(**p.devices['Pixel 7'])
        calls = []

        def response(result):
            path = urlparse(result.url).path
            if path in ('/api/demo', '/api/transcribe', '/api/chat', '/api/speech'):
                mark(f"{path} HTTP {result.status}")
                calls.append((path, result.status, result.headers.get('x-clitronic-mode')))

        def button(name):
            return page.get_by_role('button', name=name, exact=True)

        page.on('response', response)
        page.on('pageerror', lambda _: mark('Browser exception'))
        page.goto(url, wait_until='load', timeout=20000)
        # Generate a real audio track in the browser. No physical microphone,
        # provider credentials or mocked API responses are needed.
        page.evaluate("""() => {
          navigator.mediaDevices.getUserMedia = async () => {
            window.mic = new AudioContext();
            window.dest = mic.createMediaStreamDestination();
            await mic.resume();
            return dest.stream;
          };
        }""")
        mark("Starting microphone")
        started = time.monotonic()
        button('Tap to talk').tap()
        expect(page.get_by_text('Listening…', exact=True)).to_be_visible(timeout=9000)
        mark(f'Tap to listening {time.monotonic()-started:.2f}s')
        assert not page.locator('.breadboard, .experiment').count()
        assert not button('Stop speaking').count()
        button('Captions').tap()
        expect(page.get_by_text('Listening…', exact=True)).to_be_visible(timeout=11000)
        mark("Listening for question")
        page.evaluate("""async data => {
          const audio = Uint8Array.from(atob(data), c => c.charCodeAt(0));
          const source = mic.createBufferSource();
          source.buffer = await mic.decodeAudioData(audio.buffer);
          source.connect(dest);
          source.start(mic.currentTime + 0.1);
        }""", base64.b64encode(sample.read_bytes()).decode())
        sent = time.monotonic()
        captions = page.locator('.voice-captions')
        expect(captions).to_contain_text(re.compile(r'ESP[ -]?32', re.I), timeout=22000)
        mark(f'Question onset to caption {time.monotonic()-sent:.2f}s')
        expect(button('Stop speaking')).to_be_visible(timeout=25000)
        mark(f'Question onset to answer playback {time.monotonic()-sent:.2f}s')
        expect(captions).to_contain_text(re.compile(r'3[.,]3|divider|level shift', re.I))
        assert calls == [(path, 200, None) for path in
                         ['/api/demo', '/api/transcribe', '/api/chat', '/api/speech']]
        button('End').tap()
        expect(button('Tap to talk')).to_be_visible()
        assert page.evaluate("dest.stream.getAudioTracks()[0].readyState === 'ended'")
        mark('ESP32 caption, generated answer, speech playback and mic release passed')
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--production', action='store_true')
    parser.add_argument('--webkit', action='store_true')
    args = parser.parse_args()
    try:
        check('https://clitronic.vercel.app/' if args.production else 'http://localhost:3000/', args.webkit)
    except Exception as exc:
        if os.getenv('GITHUB_ACTIONS'):
            print(f'::error title=Mobile voice::{type(exc).__name__} after last checkpoint', flush=True)
        raise
