import { demoCookie } from '@/app/api/demo/window';
import assert from 'node:assert/strict';
import test from 'node:test';
import { POST } from '@/app/api/transcribe/route';
import { MAX_RECORDING_BYTES } from '@/lib/ai/recording';
import { OPENAI_REALTIME_TRANSCRIPTION_MODEL } from '@/lib/ai/openai-config';

let sequence = 0;
function request(
  body: BodyInit,
  type = 'audio/webm;codecs=opus',
  headers: Record<string, string> = {},
  signal?: AbortSignal
) {
  return new Request('http://localhost/api/transcribe', {
    method: 'POST',
    body,
    headers: {
      cookie: demoCookie(Date.now()),
      'Content-Type': type,
      'x-real-ip': `192.0.2.${++sequence}`,
      ...headers,
    },
    duplex: 'half',
    signal,
  } as RequestInit);
}

const wav = Buffer.alloc(64);
wav.write('RIFF');
wav.write('WAVE', 8);
const webm = Buffer.alloc(64);
webm.writeUInt32BE(0x1a45dfa3);
webm.write('webm', 24);
const mp4 = Buffer.alloc(64);
mp4.writeUInt32BE(24);
mp4.write('ftyp', 4);

const original = process.env.OPENAI_API_KEY;
test.before(() => {
  process.env.OPENAI_API_KEY = 'mock-key';
});
test.after(() => {
  if (original === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = original;
});

test('transcription accepts each recorder container, sends fixed settings and returns only cleaned speech', async (t) => {
  const provider = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ text: ' Um, what is   GPIO?? ', unexpected: 'ignore' })
  );
  for (const [type, bytes] of [
    ['audio/mp4;codecs=mp4a.40.2', mp4],
    ['audio/webm;codecs=opus', webm],
    ['audio/wav', wav],
  ] as const) {
    const response = await POST(request(bytes, type));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await response.json(), { text: 'what is GPIO?' });
    const options = provider.mock.calls.at(-1)!.arguments[1] as RequestInit;
    const form = options.body as FormData;
    assert.equal(form.get('model'), OPENAI_REALTIME_TRANSCRIPTION_MODEL);
    const file = form.get('file') as File;
    assert.equal(file.type, type.split(';')[0]);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);
  }
});

test('untrusted, oversized and mismatched recordings never reach transcription', async (t) => {
  const provider = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const body = new ReadableStream({
    start(c) {
      c.enqueue(webm);
      c.enqueue(new Uint8Array(MAX_RECORDING_BYTES));
    },
  });
  for (const [req, status] of [
    [request(webm, undefined, { Origin: 'https://other.example' }), 403],
    [request(webm, 'text/plain'), 415],
    [request(webm, undefined, { 'Content-Length': String(MAX_RECORDING_BYTES + 1) }), 413],
    [request(body), 413],
    [request(wav), 400],
    [request(webm, 'audio/mp4'), 400],
    [request(mp4, 'audio/wav'), 400],
  ] as const) {
    const response = await POST(req);
    assert.equal(response.status, status);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
  assert.equal(provider.mock.callCount(), 0);
});

test('unfinished upload is cancelled and excessive recordings are limited per IP', async (t) => {
  const provider = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const controller = new AbortController();
  let cancelled = false;
  const pending = POST(
    request(
      new ReadableStream({
        cancel() {
          cancelled = true;
        },
      }),
      undefined,
      {},
      controller.signal
    )
  );
  controller.abort();
  assert.equal((await pending).status, 499);
  assert.ok(cancelled);
  for (let i = 0; i < 7; i++) {
    const response = await POST(request(wav, undefined, { 'x-real-ip': '192.0.2.220' }));
    assert.equal(response.status, i === 6 ? 429 : 400);
  }
  assert.equal(provider.mock.callCount(), 0);
});

test('silent, oversized and malformed transcripts never enter chat or echo upstream errors', async (t) => {
  let payload: unknown;
  t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  for (const [data, status] of [
    [{ text: 'um' }, 422],
    [{ text: 'x'.repeat(2001) }, 422],
    [{ message: 'private' }, 502],
  ] as const) {
    payload = data;
    const response = await POST(request(webm));
    assert.equal(response.status, status);
    assert.deepEqual(Object.keys(await response.json()), ['error']);
  }
});

test('provider errors distinguish rejected credentials, model access and bad audio safely', async (t) => {
  let status = 401;
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { message: 'private upstream details' } }, { status })
  );
  for (const [upstream, expected] of [
    [401, 503],
    [403, 403],
    [404, 424],
    [400, 422],
  ]) {
    status = upstream;
    const response = await POST(request(wav, 'audio/wav'));
    assert.equal(response.status, expected);
    assert.doesNotMatch(await response.text(), /private/);
  }
});

test('live voice can recover an LED command after credential rejection without retrying paid transcription', async (t) => {
  const { readFileSync } = await import('node:fs');
  const audio = readFileSync('tests/fixtures/make-it-blue.wav');
  const provider = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { message: 'rejected' } }, { status: 401 })
  );
  const mode = { 'X-Clitronic-Mode': 'live' };
  const response = await POST(request(audio, 'audio/wav', mode));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('X-Clitronic-Mode'), 'guided');
  assert.match((await response.json()).text, /make it blue/);
  mode['X-Clitronic-Mode'] = 'guided';
  assert.equal((await POST(request(audio, 'audio/wav', mode))).status, 200);
  audio.fill(0, 44);
  assert.equal((await POST(request(audio, 'audio/wav', mode))).status, 422);
  assert.equal((await POST(request(audio, 'audio/wav', { ...mode, cookie: '' }))).status, 410);
  assert.equal(
    provider.mock.calls.filter((call) =>
      String(call.arguments[0]).endsWith('/audio/transcriptions')
    ).length,
    1
  );
});

test('guided pulse commands use the bounded WAV recognizer without a provider request', async (t) => {
  const { readFileSync } = await import('node:fs');
  const provider = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({}, { status: 500 })
  );
  for (const [file, phrase] of [
    ['make-it-blink', 'make it blink'],
    ['blink-faster', 'blink faster'],
  ]) {
    const audio = readFileSync('tests/fixtures/' + file + '.wav');
    const response = await POST(request(audio, 'audio/wav', { 'X-Clitronic-Mode': 'guided' }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: phrase });
  }
  assert.equal(
    provider.mock.calls.filter((call) =>
      String(call.arguments[0]).endsWith('/audio/transcriptions')
    ).length,
    0
  );
});
