import test from 'node:test';
import assert from 'node:assert/strict';
import { POST as start } from '@/app/api/demo/route';
import { demoCookie, readWindow, paidWindow } from '@/app/api/demo/window';
import { POST as chat } from '@/app/api/chat/route';
import { POST as speak } from '@/app/api/speech/route';
import { POST as transcribe } from '@/app/api/transcribe/route';
import { DEMO_DAY_MS, DEMO_SECONDS } from '@/lib/ai/demo';

const original = process.env.OPENAI_API_KEY;
test.beforeEach(() => {
  process.env.OPENAI_API_KEY = 'test-demo-key';
});
test.afterEach(() => {
  if (original === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = original;
});

function request(cookie = '', ip = '192.0.2.212') {
  return new Request('https://example.test/api/demo', {
    method: 'POST',
    headers: { cookie, 'x-real-ip': ip },
  });
}

test('the first start sets an HttpOnly signed cookie and retries cannot move the deadline', async (t) => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const response = start(request());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const header = response.headers.get('set-cookie')!;
  assert.match(header, /HttpOnly; SameSite=Strict; Max-Age=86400; Secure/);
  const cookie = header.split(';')[0];
  assert.equal((await response.json()).remainingMs, 60000);
  const resume = request(cookie);
  assert.equal(readWindow(resume, now + 53000)?.remainingMs, 7000);
  assert.equal(start(resume).headers.get('set-cookie'), null);
  assert.equal(readWindow(resume, now + 60000)?.remainingMs, 0);
  assert.equal(readWindow(resume, now + DEMO_DAY_MS), null);
});

test('a spent minute survives reload and becomes available after 24 hours', () => {
  const now = Date.now();
  const expired = start(request(demoCookie(now - DEMO_SECONDS * 1000)));
  assert.equal(expired.status, 410);
  assert.ok(Number(expired.headers.get('retry-after')) > 0);
  assert.equal(expired.headers.get('set-cookie'), null);
  assert.equal(start(request(demoCookie(now - DEMO_DAY_MS))).status, 200);
});

test('missing, modified and future cookies cannot pay for an answer', () => {
  const now = Date.now();
  for (const cookie of [
    '',
    demoCookie(now).replace(String(now), String(now - 1)),
    demoCookie(now + 99999),
    'clitronic_demo=invalid',
  ]) {
    const response = paidWindow(request(cookie));
    assert.ok(response instanceof Response);
    assert.equal(response.status, 410);
  }
  assert.ok(paidWindow(request(demoCookie(now))) instanceof AbortSignal);
});

test('all three paid routes stop at the same deadline without calling a provider', async (t) => {
  const calls = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 500 }));
  const cookie = demoCookie(Date.now() - 60100);
  const wav = Buffer.alloc(64);
  wav.write('RIFF');
  wav.write('WAVE', 8);
  for (const [route, handler, body] of [
    ['transcribe', transcribe, wav],
    ['speech', speak, JSON.stringify({ text: 'hello' })],
    [
      'chat',
      chat,
      JSON.stringify({ messages: [{ role: 'user', content: 'How does a buck converter work?' }] }),
    ],
  ] as const) {
    const response = await handler(
      new Request('https://example.test/api/' + route, {
        method: 'POST',
        headers: {
          cookie,
          'content-type': typeof body === 'string' ? 'application/json' : 'audio/wav',
        },
        body,
      })
    );
    assert.equal(response.status, 410, route);
  }
  assert.equal(calls.mock.callCount(), 0);
});

test('session creation blocks cross-origin requests, repeated new sessions and missing credentials', () => {
  const other = request();
  other.headers.set('origin', 'https://other.example');
  assert.equal(start(other).status, 403);
  for (let i = 0; i < 4; i++) {
    const result = start(request('', '192.0.2.88'));
    assert.equal(result.status, i < 3 ? 200 : 429);
    if (i === 3) {
      const retry = Number(result.headers.get('Retry-After'));
      assert.ok(retry > 0 && retry <= 60);
    }
  }
  delete process.env.OPENAI_API_KEY;
  assert.equal(start(request()).status, 503);
});
