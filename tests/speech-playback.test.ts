import assert from 'node:assert/strict';
import test from 'node:test';
import { playSpeech } from '@/hooks/speech-playback';

const noop = () => {};
const pcmHeaders = { 'Content-Type': 'audio/pcm', 'X-Audio-Sample-Rate': '24000' };

// Use an explicit audio clock. Finishing a response body must not cut off
// the portions of speech already queued on a device.
function audioDevice() {
  const sources: { onended: (() => void) | null; stopped: boolean; disconnected: boolean }[] = [];
  const ctx = {
    state: 'running',
    currentTime: 0,
    destination: {},
    createBuffer(_channels: number, size: number, rate: number) {
      return { duration: size / rate, copyToChannel: noop };
    },
    createBufferSource() {
      const node = {
        onended: null,
        stopped: false,
        disconnected: false,
        start: noop,
        connect: noop,
        stop() {
          this.stopped = true;
        },
        disconnect() {
          this.disconnected = true;
        },
      };
      sources.push(node);
      return node;
    },
  };
  return { ctx: ctx as unknown as AudioContext, sources };
}

test('plays the exact canonical text once and waits for the speaker to finish', async (t) => {
  const { ctx, sources } = audioDevice();
  const requests: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push([url, JSON.parse(String(init.body))]);
    return new Response(new Uint8Array(48), { headers: pcmHeaders });
  });
  const text = 'The answer is 330 Ω.';
  let done = false;
  const playback = playSpeech(ctx, text, new AbortController(), noop, noop).then(() => {
    done = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requests, [['/api/speech', { text }]]);
  assert.equal(done, false);
  assert.equal(sources.length, 1);
  sources[0].onended?.();
  await playback;
  assert.equal(sources[0].disconnected, true);
  assert.equal(sources[0].stopped, false);
});

test('barge-in cuts scheduled PCM, cancels a stalled body and releases the reader', async (t) => {
  const { ctx, sources } = audioDevice();
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(48));
    },
    cancel() {
      cancelled = true;
    },
  });
  t.mock.method(globalThis, 'fetch', async () => new Response(stream, { headers: pcmHeaders }));
  const stop = new AbortController();
  const playback = playSpeech(ctx, 'Audio', stop, noop, noop);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sources.length, 1);
  stop.abort();
  await assert.rejects(playback, { name: 'AbortError' });
  assert.equal(sources[0].stopped, true);
  assert.equal(sources[0].disconnected, true);
  assert.equal(sources[0].onended, null);
  assert.equal(cancelled, true);
  assert.equal(stream.locked, false);
});

test('truncated speech cannot leave scheduled audio playing after failure', async (t) => {
  const { ctx, sources } = audioDevice();
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(new Uint8Array(49), { headers: pcmHeaders })
  );
  await assert.rejects(playSpeech(ctx, 'Audio', new AbortController(), noop, noop), /Invalid PCM/);
  assert.equal(sources[0].stopped, true);
  assert.equal(sources[0].disconnected, true);
});

test('a missing user gesture cannot stall replay or issue a billable speech request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'));
  const ctx = {
    state: 'suspended',
    resume: () => new Promise(() => {}),
  } as unknown as AudioContext;
  const playback = playSpeech(ctx, 'Audio', new AbortController(), noop, noop);
  t.mock.timers.tick(4000);
  await assert.rejects(playback, { name: 'TimeoutError' });
  assert.equal(fetch.mock.calls.length, 0);
});

test('a speech stream with headers but no audio times out and releases its reader', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ctx } = audioDevice();
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      cancelled = true;
    },
  });
  t.mock.method(globalThis, 'fetch', async () => new Response(stream, { headers: pcmHeaders }));
  const playback = playSpeech(ctx, 'Audio', new AbortController(), noop, noop);
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(21000);
  await assert.rejects(playback, { name: 'TimeoutError' });
  assert.equal(cancelled, true);
  assert.equal(stream.locked, false);
});
