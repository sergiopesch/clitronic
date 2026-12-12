import assert from 'node:assert/strict';
import test from 'node:test';
import { maybeBuildLedResistorFallback } from '@/lib/ai/led';
import { decodeStructuredResponse } from '@/lib/ai/response-contract';

test('numeric milliamp transcripts use the requested target instead of the omitted-current default', () => {
  for (const current of [
    '2mA',
    '2 milliamp',
    '2 milliamps',
    '2 milli amps',
    '2 milli-amps',
    '2 milliampere',
    '2 milliamperes',
  ]) {
    const result = maybeBuildLedResistorFallback(`Red LED resistor on 5 V at ${current}`, 'voice');
    assert.ok(result?.ui?.component === 'calculationCard', current);
    assert.equal(result.ui.data.result.value, '1.5 kΩ');
    assert.match(result.voice?.spokenSummary ?? '', /1\.5 kΩ/);
  }
  const decimal = maybeBuildLedResistorFallback(
    'Resistor for one red LED at 2.5 milliamps on 5V',
    'text'
  );
  assert.ok(decimal?.ui?.component === 'calculationCard');
  assert.equal(decimal.ui.data.result.value, '1.2 kΩ');
});

test('unsupported units, signed, incomplete and ambiguous currents defer to chat', () => {
  for (const current of [
    '500 µA',
    '500 μA',
    '500 uA',
    '500 microamps',
    '0.002 amps',
    'two milliamps',
    'two point five mA',
    'point 5 mA',
    'zero point 5 mA',
    '10 or 15 mA',
    'two to 10 milliamps',
    '10 mA or 2 milliamps',
    '5 mA and 200 uA',
    '.5 mA',
    '1,5 mA',
    '2',
    '2 mAh',
    '−2 mA',
    '+2 milliamps',
    'minus 2 mA',
    '30 milliamperes',
  ]) {
    assert.equal(
      maybeBuildLedResistorFallback(`5V red LED resistor at ${current}`, 'voice'),
      null,
      current
    );
  }
});

test('quick calculations are limited to an unambiguous single low voltage indicator', () => {
  for (const question of [
    'LED resistor on 120V mains',
    'LED resistor 5V AC',
    'LED resistor on 5 V at 0 mA',
    '5–12 V LED resistor',
    'LED resistor 5V or 3.3V',
    'LED resistor on 5 volts with 0.2A',
    'LED resistor on 9 V at 40 mA',
    'LED strip resistor on 12V',
    'What resistor for red and blue LED on 5V?',
    'LED resistor on -5 V',
    'LED resistor on .5 V',
    'LED resistor on +5 V',
    'LED resistor on three point 3 volts',
  ]) {
    assert.equal(maybeBuildLedResistorFallback(question, 'text'), null, question);
  }
});

test('resistor dissipation uses the actual selected value, with headroom for the rating', () => {
  const answer = decodeStructuredResponse(
    maybeBuildLedResistorFallback('Red LED resistor on 12 V at 20 mA', 'text')
  );
  assert.ok(answer.ui?.component === 'calculationCard');
  assert.equal(answer.ui.data.result.value, '560 Ω');
  assert.match(answer.ui.data.result.note ?? '', /179 mW/);
  assert.match(answer.ui.data.result.note ?? '', /1\/2 W/);
});
