import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BuildDiagram } from '@/components/ui/led-board';
import { buildAt, cues, cueAt, exampleDescription, exampleDuration } from '@/lib/ui/example';
import {
  buildCaption,
  buildDescription,
  buildSuggestions,
  buildResponse,
  changeBuild,
  starter,
  lastStep,
  type Build,
} from '@/lib/ui/led-build';
import { getCanonicalSpeechText } from '@/lib/ai/voice-presentation';
import { serializeStructuredResponseContext } from '@/lib/ai/conversation-context';
import { decodeStructuredResponse } from '@/lib/ai/response-contract';

test('the recording and interactive build share the same six ordered wiring steps', () => {
  const board = cues.filter((cue) => cue.step !== undefined);
  assert.equal(board.length, lastStep + 1);
  for (const [step, cue] of board.entries()) {
    assert.ok(cue.at < exampleDuration);
    const index = cueAt(cue.at);
    assert.equal(cueAt(cue.at - 0.01), index - 1);
    const build = buildAt(index);
    assert.ok(build);
    assert.equal(build.step, step);
    assert.equal(buildCaption(build), cue.text);
    const html = renderToStaticMarkup(createElement(BuildDiagram, { build }));
    assert.equal(html.includes('class="resistor"'), step >= 1);
    assert.equal(html.includes('class="diode"'), step >= 2);
    assert.equal(html.includes('>5 V<'), step >= 3);
    assert.equal(html.includes('data-powered="true"'), step === lastStep);
    assert.equal(html.includes('Power off'), step !== lastStep);
  }
  assert.match(exampleDescription(cueAt(60)), /330 ohms.*1 kilohm.*E3 to E10.*C10.*C12.*A3.*A12/);
});

test('spoken navigation supports previous, next, jump, start over and a return to the calculation', () => {
  const start = changeBuild(null, 'Show me the LED build.');
  assert.deepEqual(start, starter);
  const two = changeBuild(start, 'Can you go to step two?');
  assert.equal(two?.step, 1);
  assert.deepEqual(changeBuild(two, 'Go back.'), starter);
  assert.equal(changeBuild(two, 'Next step!')?.step, 2);
  const end = changeBuild(two, 'Step 6');
  assert.equal(end?.step, lastStep);
  assert.deepEqual(changeBuild(end, 'continue'), end);
  assert.deepEqual(changeBuild(end, 'start over'), starter);
  const diagram = changeBuild(end, 'show me the circuit');
  assert.equal(diagram?.step, null);
  assert.deepEqual(changeBuild(diagram, 'show me the breadboard'), starter);
});

test('LED edits recompute both the spoken reply and the next question’s context', () => {
  let build: Build = { ...starter, step: lastStep };
  for (const [phrase, expected] of [
    ['Make it blue', '1.8 mA'],
    ['Make the LED brighter', '5.5 mA'],
    ['Make it green', '8.5 mA'],
    ['Use one kilohm', '2.8 mA'],
    ['Make it red', '3 mA'],
    ['Try 330 ohms', '9.1 mA'],
  ]) {
    const result = changeBuild(build, phrase);
    assert.ok(result, phrase);
    build = result;
    const answer = buildResponse(build);
    assert.ok(decodeStructuredResponse(answer));
    assert.ok(getCanonicalSpeechText(answer)?.includes(expected));
    const context = serializeStructuredResponseContext(answer);
    assert.ok(context.includes(expected));
    assert.ok(context.includes(build.color + ' LED'));
    assert.ok(context.includes(build.ohms + ' ohm'));
    assert.ok(buildDescription(build).includes('forward drop'));
    for (const command of buildSuggestions(build)) assert.ok(changeBuild(build, command));
  }
});

test('spoken controls are confined to the LED demonstration', () => {
  for (const question of [
    'next step',
    'make it brighter',
    'show me the breadboard',
    'try 330 ohms',
    'make it blue',
  ]) {
    assert.equal(changeBuild(null, question), null);
  }
  for (const question of [
    'How can I make it brighter?',
    'use 3.30 ohms',
    'use 3,30 ohms',
    'use 330 ohms at 12 volts',
    'switch to mains',
    'next step for my motor',
    'step 7',
    'make the wire blue',
    'How do I build it?',
  ]) {
    assert.equal(changeBuild(starter, question), null, question);
  }
});

test('the suggested voice journey has matching local speech clips', async () => {
  const { demoAudio, welcome, followUp } = await import('@/lib/ai/demo-audio');
  const { statSync } = await import('node:fs');
  const blue = changeBuild({ ...starter, step: lastStep }, 'Please make it blue.');
  assert.ok(blue);
  const bright = changeBuild(blue, 'Make the LED brighter.');
  assert.ok(bright);
  for (const line of [welcome, followUp, buildCaption(blue), buildCaption(bright)]) {
    const file = demoAudio(line);
    assert.ok(file);
    assert.ok(statSync('public' + file).size > 1024);
  }
  for (const color of ['red', 'green', 'blue'] as const) {
    for (const ohms of [330, 1000] as const) {
      for (const step of [null, 0, 1, 2, 3, 4, 5]) {
        const file = demoAudio(buildCaption({ color, ohms, step }));
        assert.ok(file);
        assert.ok(statSync('public' + file).size > 1024);
      }
    }
  }
  assert.equal(demoAudio("What's an ESP32?"), null);
});

test('the simulated square wave stays in sync with the spoken build and resets on wiring changes', () => {
  const lit = { ...starter, step: lastStep };
  const blink = changeBuild(lit, 'Can you make the LED blink?');
  assert.equal(blink?.hz, 1);
  assert.ok(blink);
  const fast = changeBuild(blink, 'Blink faster.');
  assert.ok(fast);
  assert.equal(fast.hz, 2);
  assert.equal(changeBuild(fast, 'blink faster')?.hz, 2);
  assert.match(buildDescription(fast), /0–5 V square wave at 2 Hz, 50% duty cycle/);
  const board = renderToStaticMarkup(createElement(BuildDiagram, { build: fast, scope: true }));
  assert.match(board, /3 mA peak/);
  assert.match(board, /data-hz="2"/);
  assert.match(board, /50 percent duty/);
  const blue = changeBuild(fast, 'Turn it blue');
  assert.ok(blue);
  assert.equal(blue.hz, 2);
  assert.match(buildCaption(blue, fast), /1.8 mA/);
  assert.equal(changeBuild(blink, 'Slow it down')?.hz, 0.5);
  for (const command of [
    'Go back',
    'Show the circuit',
    'Stop blinking',
    'Show the breadboard',
    'Step two',
  ]) {
    const next = changeBuild(fast, command);
    assert.ok(next);
    assert.equal(next.hz, undefined);
  }
  assert.deepEqual(changeBuild(fast, 'Stop blinking'), lit);
  for (const question of [
    'How does it blink?',
    'Make it blink at 120 volts',
    'Show my motor',
    'Blink faster with a relay',
  ]) {
    assert.equal(changeBuild(fast, question), null);
  }
  assert.equal(changeBuild(null, 'Make it blink'), null);
});

test('every suggestion changes the circuit and has a bundled spoken reply', async () => {
  const { demoAudio } = await import('@/lib/ai/demo-audio');
  const { existsSync } = await import('node:fs');
  for (const color of ['red', 'blue', 'green'] as const)
    for (const ohms of [330, 1000] as const)
      for (const step of [null, 0, 1, 2, 3, 4, 5])
        for (const hz of step === lastStep ? ([undefined, 0.5, 1, 2] as const) : [undefined]) {
          const build = { color, ohms, step, hz };
          for (const command of buildSuggestions(build)) {
            const next = changeBuild(build, command);
            assert.ok(next, command);
            assert.notDeepEqual(next, build);
            const line = getCanonicalSpeechText(buildResponse(next, build));
            assert.ok(line);
            const file = demoAudio(line);
            assert.ok(file, line);
            assert.ok(existsSync('public' + file));
          }
        }
});
