import assert from 'node:assert/strict';
import test from 'node:test';
import { createPauseDetector } from '@/lib/ai/recording-meter';

const quiet = (count: number) => Array<number>(count).fill(0.003);
const voice = Array.from({ length: 12 }, (_, i) => (i % 2 ? 0.11 : 0.036));

test('hands-free waits through startup noise, clicks, silence and a steady sound', () => {
  const detect = createPauseDetector();
  const frames = [
    ...voice.slice(0, 5),
    ...quiet(100),
    ...voice.slice(0, 6),
    ...quiet(25),
    ...voice.slice(0, 6),
    ...quiet(25),
    ...Array<number>(100).fill(0.05),
    ...quiet(100),
  ];
  assert.equal(frames.some(detect), false);
});

test('one recording sends only after sustained speech and a full pause', () => {
  const detect = createPauseDetector();
  const frames = [...quiet(10), ...voice, ...quiet(16), ...voice, ...quiet(23)];
  assert.equal(frames.some(detect), false);
  assert.ok(detect(0));
  assert.equal([...voice, ...quiet(60)].some(detect), false);
});
