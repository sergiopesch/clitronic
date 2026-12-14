import assert from 'node:assert/strict';
import test from 'node:test';
import { createUtteranceDetector } from '@/lib/ai/voice-frames';

function mic(rate = 48000) {
  const detector = createUtteranceDetector(rate);
  const send = (value: number, playing = false) =>
    detector.push(new Int16Array(Math.round(rate * 0.04)).fill(value), playing);
  return { send, reset: detector.reset };
}

test('silence, a click, a steady hum and faint speaker bleed do not start a turn', () => {
  for (const pattern of [[0], [2000], [20000, 0, 0, 0, 0]]) {
    const { send } = mic();
    for (let i = 0; i < 120; i++) assert.equal(send(pattern[i % pattern.length]), undefined);
  }
  const { send } = mic();
  for (let i = 0; i < 60; i++) assert.equal(send(i % 2 ? 500 : -1050, true), undefined);
  assert.equal(send(3500, true), undefined);
  for (let i = 0; i < 3; i++) assert.equal(send(1800, true), undefined);
  assert.equal(send(3500, true), 'start');
});

test('each pause emits one valid mono WAV with pre-roll at the speech sample rate', async () => {
  for (const rate of [16000, 44100, 48000, 96000]) {
    const { send } = mic(rate);
    for (let turn = 0; turn < 2; turn++) {
      for (let i = 0; i < 50; i++) assert.equal(send(0), undefined);
      for (const value of [650, -1100, 900, -550]) assert.equal(send(value), undefined);
      assert.equal(send(1000), 'start');
      for (let i = 0; i < 17; i++) assert.equal(send(0), undefined);
      const clip = send(0);
      assert.ok(clip instanceof Blob);
      assert.equal(clip.type, 'audio/wav');
      const bytes = Buffer.from(await clip.arrayBuffer());
      assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
      assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
      assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
      assert.equal(bytes.readUInt16LE(22), 1);
      assert.equal(bytes.readUInt32LE(24), 16000);
      assert.equal(bytes.length, 44 + 14 * 640 * 2);
      assert.equal(bytes.readUInt16LE(34), 16);
      assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
      assert.equal(bytes.readInt16LE(44 + 6 * 640 * 2), -1100);
    }
  }
});

test('mute drops pre-roll and unfinished speech, long input is discarded without an upload', () => {
  const { send, reset } = mic(96000);
  for (let i = 0; i < 10; i++) send(i % 2 ? 3000 : 1300);
  reset();
  for (let i = 0; i < 25; i++) assert.equal(send(0), undefined);
  const events = [];
  for (let i = 0; i < 600; i++) {
    const event = send(i % 2 ? 3000 : 1300);
    if (event) events.push(event);
    if (event === 'too-long') break;
  }
  assert.deepEqual(events, ['start', 'too-long']);
  for (let i = 0; i < 25; i++) assert.equal(send(0), undefined);
});

test('a quiet voice still starts a turn and a steady fan permits the pause', () => {
  for (const [floor, a, b] of [
    [25, 210, 385],
    [640, 1450, 3200],
  ]) {
    const { send } = mic();
    for (let i = 0; i < 50; i++) assert.equal(send(floor), undefined);
    for (const value of [a, b, a, b]) assert.equal(send(value), undefined);
    assert.equal(send(a), 'start');
    for (let i = 0; i < 17; i++) assert.equal(send(floor), undefined);
    assert.ok(send(floor) instanceof Blob);
  }
});

test('short fragments tolerate a pause, complete commands end in 480 ms and longer questions in 640 ms', () => {
  for (const [voiced, pause] of [
    [7, 18],
    [24, 12],
    [56, 16],
  ]) {
    const { send } = mic();
    for (let i = 0; i < voiced; i++) send(i % 2 ? 1400 : 3000);
    for (let i = 1; i < pause; i++) assert.equal(send(0), undefined);
    assert.ok(send(0) instanceof Blob);
  }
});
