import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConversationShell } from '@/components/console/conversation-shell';
import { CalculationCard } from '@/components/ui/calculation-card';
import { cueAt, waveform, exampleDescription, exampleDuration, amplitude } from '@/lib/ui/example';
import { voiceCommand } from '@/lib/ai/voice-commands';
import { resistorBands, ledCurrent, redLedCircuit } from '@/lib/ui/led-circuit';
import { LedExample } from '@/components/voice/led-example';
import { maybeBuildLedResistorFallback } from '@/lib/ai/led';

test('a clean voice session offers optional labs and keeps the walkthrough inside help', () => {
  const html = renderToStaticMarkup(createElement(ConversationShell));
  assert.match(html, /aria-label="Clitronic"/);
  assert.match(html, /Tap to talk/);
  assert.match(html, /Play example/);
  assert.match(html, /Learn electronics/);
  assert.match(html, /LED circuit/);
  assert.match(html, /Ohm’s law/);
  assert.match(html, /Waveforms/);
  assert.doesNotMatch(html, /class="breadboard|hello.mp3|Make it blue/);
  assert.equal(html.match(/<button\b/g)?.length, 7);
  assert.doesNotMatch(
    html,
    /<(?:form|input|textarea|nav|audio)\b|contenteditable|project|workbench/i
  );
});

test('the LED example reveals the same component value as a spoken calculation', () => {
  const first = renderToStaticMarkup(createElement(LedExample, { cue: 0 }));
  assert.match(first, /10 mA/);
  assert.doesNotMatch(first, /330 Ω/);
  const answer = maybeBuildLedResistorFallback('Red LED resistor on 5 V at 10 mA', 'voice');
  assert.ok(answer?.ui?.component === 'calculationCard');
  const example = renderToStaticMarkup(createElement(LedExample, { cue: 1 }));
  assert.ok(example.includes(answer.ui.data.result.value));
  assert.match(example, /9\.1 mA/);
  const last = renderToStaticMarkup(createElement(LedExample, { cue: 3 }));
  assert.match(last, /current rating/);
});

test('seeking changes both the illustrated part and the context for follow-ups', () => {
  assert.doesNotMatch(exampleDescription(cueAt(1)), /330 ohm/);
  assert.match(exampleDescription(cueAt(12)), /330 ohm/);
  const swap = cueAt(24);
  assert.match(exampleDescription(swap), /1 kilohm/);
  const markup = renderToStaticMarkup(createElement(LedExample, { cue: swap, paused: true }));
  assert.match(markup, /data-paused="true"/);
  assert.match(markup, /1 kΩ/);
  assert.match(markup, /3 mA/);
  assert.doesNotMatch(markup, /330 Ω/);
  assert.equal(cueAt(0), 0);
  assert.ok(exampleDuration > 62 && exampleDuration < 64);
  assert.equal(amplitude(exampleDuration + 1), 0);
  assert.ok(waveform.every((value) => value >= 0 && value <= 15));
  assert.ok(new Set(waveform).size > 5);
});

test('only a matching red LED answer gets the illustrated circuit, with rating and notes intact', () => {
  const answer = maybeBuildLedResistorFallback('Red LED resistor on 5 V at 10 mA', 'voice');
  assert.ok(answer?.ui?.component === 'calculationCard');
  const data = answer.ui.data;
  const circuit = redLedCircuit(data);
  assert.deepEqual(circuit, { supply: 5, ohms: 330 });
  assert.equal(ledCurrent(circuit), 9.1);
  const markup = renderToStaticMarkup(createElement(CalculationCard, { data }));
  assert.match(markup, /9\.1 mA/);
  assert.match(markup, /continuous current rating/);
  assert.match(markup, /Calculated resistance/);
  assert.deepEqual(resistorBands(330), ['#ff6a06', '#ff6a06', '#77371c', '#efbd4c']);
  assert.deepEqual(resistorBands(1000), ['#77371c', '#171415', '#ed2521', '#efbd4c']);
  assert.equal(redLedCircuit({ ...data, formula: 'R = V / I' }), null);
  assert.equal(redLedCircuit({ ...data, result: { ...data.result, value: '10 Ω' } }), null);
  const blue = maybeBuildLedResistorFallback('Blue LED resistor on 5 V at 10 mA', 'voice');
  assert.ok(blue?.ui?.component === 'calculationCard');
  assert.equal(redLedCircuit(blue.ui.data), null);
});

test('control phrases match whole spoken instructions, leaving electronics questions alone', () => {
  assert.equal(voiceCommand('Hey Clitronic, repeat that please.'), 'repeat');
  assert.equal(voiceCommand('Say that again!'), 'repeat');
  assert.equal(voiceCommand('Stop speaking.'), 'stop');
  assert.equal(voiceCommand('Please end the session.'), 'end');
  assert.equal(voiceCommand('Turn captions on.'), 'captionsOn');
  assert.equal(voiceCommand('Hide captions.'), 'captionsOff');
  assert.equal(voiceCommand('How do I stop the buzzer?'), null);
  assert.equal(voiceCommand('Repeat that circuit with a green LED.'), null);
});

test('the illustrated current stays meaningful below one milliamp', () => {
  assert.equal(ledCurrent({ supply: 2.01, ohms: 330 }), 0.03);
  assert.equal(ledCurrent({ supply: 5, ohms: 1000 }), 3);
  assert.equal(resistorBands(335), null);
});

test('the circuit remains unchanged while the listener is asking about a swap', () => {
  assert.match(exampleDescription(cueAt(20)), /330 ohm/);
  assert.doesNotMatch(exampleDescription(cueAt(20)), /1 kilohm/);
  assert.match(exampleDescription(cueAt(22)), /1 kilohm/);
});
