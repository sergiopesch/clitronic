import assert from 'node:assert/strict';
import test from 'node:test';
import { statSync } from 'node:fs';
import { demoAudio } from '@/lib/ai/demo-audio';
import { requestBoard } from '@/lib/ui/led-build';
import { simulate, controls, lessons, type Simulation } from '@/lib/ui/simulations';

test('the first turn can request an LED explicitly without changing unrelated questions', () => {
  assert.equal(requestBoard('Please make it blue.', true)?.color, 'blue');
  assert.equal(requestBoard('Make it blue.', false), null);
  assert.equal(requestBoard('Show me a blinking LED.', true)?.hz, 1);
  assert.equal(requestBoard('What is an LED?', true)?.step, 5);
  for (const phrase of [
    'How do I wire a motor?',
    'Make it blink at 12 V',
    'LED circuit on mains',
    'What is current in a battery?',
    'What is the voltage of this cell?',
    'What is a resistor rated for?',
  ]) {
    assert.equal(requestBoard(phrase, true), null);
    assert.equal(simulate(null, phrase), null);
  }
});

test('voltage and resistance controls have consistent units and exact results', () => {
  const start = simulate(null, 'What is Ohm’s law?');
  assert.ok(start);
  assert.match(start.response.text ?? '', /5 mA/);
  const changed = simulate(start.sim, 'What happens if I double the voltage?');
  assert.ok(changed);
  assert.match(changed.response.text ?? '', /10 mA/);
  assert.match(simulate(changed.sim, 'double resistance')?.response.text ?? '', /5 mA/);
  assert.equal(simulate(changed.sim, 'double voltage'), null);
});

test('wave switching preserves frequency and computes period', () => {
  const lab = simulate(null, 'Show me a sine wave.');
  assert.ok(lab);
  const faster = simulate(lab.sim, 'Double the frequency.');
  assert.ok(faster);
  const square = simulate(faster.sim, 'Square wave');
  assert.match(square?.response.text ?? '', /square wave, ±1 V, 4 Hz, period 250 ms/);
  assert.equal(simulate(lab.sim, 'Double the frequency of a 12 volt motor'), null);
});

test('every reachable control has a bounded local result and bundled speech', () => {
  const todo: Simulation[] = [];
  for (const name of ['Ohm’s law', 'Waveforms']) {
    const initial = simulate(null, name);
    assert.ok(initial);
    todo.push(initial.sim);
  }
  const visited = new Set();
  for (const sim of todo) {
    const key = JSON.stringify(sim);
    if (visited.has(key)) continue;
    visited.add(key);
    assert.ok(visited.size <= 32);
    for (const control of controls(sim)) {
      const next = simulate(sim, control);
      assert.ok(next, control);
      assert.notDeepEqual(next.sim, sim);
      todo.push(next.sim);
    }
  }
  assert.equal(visited.size, 32);
  for (const text of Object.values(lessons)) {
    const audio = demoAudio(text);
    assert.ok(audio);
    assert.ok(statSync('public' + audio).size > 1024);
  }
});
