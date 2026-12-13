import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { openRealtimeInput, SessionError } from '@/hooks/realtime-input';

const noop = () => {};

function browser(t: TestContext, mode: 'connected' | 'failed' | 'pending') {
  const channel = {
    readyState: 'open',
    onopen: noop,
    onclose: noop,
    close: t.mock.fn(),
    send: t.mock.fn(),
  };
  const peer = {
    connectionState: 'connected',
    onconnectionstatechange: noop,
    createOffer: async () => ({ sdp: 'offer' }),
    addTrack: noop,
    createDataChannel: () => channel,
    setLocalDescription: noop,
    setRemoteDescription() {
      if (mode === 'connected') channel.onopen();
      if (mode === 'failed') {
        peer.connectionState = 'failed';
        peer.onconnectionstatechange();
      }
    },
    close: t.mock.fn(),
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
  Object.defineProperty(globalThis, 'RTCPeerConnection', {
    configurable: true,
    value: class {
      constructor() {
        return peer;
      }
    },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'RTCPeerConnection');
  });
  const stream = { getAudioTracks: () => [{ readyState: 'live' }] } as unknown as MediaStream;
  const requests = t.mock.method(globalThis, 'fetch', async (url: string) =>
    url === '/api/realtime/session'
      ? Response.json({ value: 'session-key' })
      : new Response('answer', { status: 201 })
  );
  const lost = t.mock.fn();
  const controller = new AbortController();
  const connect = () => openRealtimeInput(stream, controller.signal, noop, lost);
  return { connect, channel, peer, requests, lost, controller };
}

test('successful SDP without a connected peer rejects startup and closes only the peer', async (t) => {
  const { connect, peer, channel, lost, requests } = browser(t, 'failed');
  await assert.rejects(connect(), { name: 'AbortError' });
  assert.equal(requests.mock.callCount(), 2);
  assert.equal(lost.mock.callCount(), 0);
  assert.equal(peer.close.mock.callCount(), 1);
  assert.equal(channel.close.mock.callCount(), 1);
});

test('a connected session signals a later transport loss exactly once', async (t) => {
  const { connect, channel, peer, lost } = browser(t, 'connected');
  const input = await connect();
  assert.equal(input.ready(), true);
  input.clear();
  assert.equal(channel.send.mock.callCount(), 1);
  const stale = channel.onclose;
  stale();
  stale();
  assert.equal(lost.mock.callCount(), 1);
  assert.equal(peer.close.mock.callCount(), 1);
});

test('cancelling a stalled data channel prevents late recovery', async (t) => {
  const { connect, channel, controller, lost, peer } = browser(t, 'pending');
  const pending = connect();
  await new Promise((resolve) => setImmediate(resolve));
  const late = channel.onclose;
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  late();
  assert.equal(peer.close.mock.callCount(), 1);
  assert.equal(lost.mock.callCount(), 0);
});

test('session limits and missing credentials remain explicit errors', async (t) => {
  const { connect, requests } = browser(t, 'connected');
  for (const status of [403, 429, 503]) {
    requests.mock.mockImplementationOnce(async () =>
      Response.json({ error: 'OPENAI_API_KEY is not configured.' }, { status })
    );
    await assert.rejects(connect(), SessionError);
  }
});
