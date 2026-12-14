import type { StructuredResponse } from '@/lib/ai/response-schema';
import { commandPhrase } from '@/lib/ai/voice-commands';
import { forwardDrop, ledCurrent, type LedColor } from './led-circuit';

export type Build = {
  color: LedColor;
  ohms: 330 | 1000;
  step: number | null;
  hz?: 0.5 | 1 | 2;
};

const instructions = [
  'Keep power off. Each numbered column connects five holes.',
  'Place the 1 kΩ resistor from E3 to E10.',
  'Long leg in C10. Short leg in C12.',
  'With power off, connect 5 V to A3 and ground to A12.',
  'Check polarity and the LED’s current rating before switching on.',
  'There it is. About 3 mA through the LED.',
] as const;

export const lastStep = instructions.length - 1;
export const starter: Build = { color: 'red', ohms: 1000, step: 0 };

export const pulseLines = {
  0.5: 'One blink every two seconds. One second on, one second off.',
  1: 'One blink per second. I’m switching 5 V on and off, right here in the simulation.',
  2: 'Two blinks per second. Each pulse lasts a quarter of a second.',
};
export const steadyLine = 'Back to steady 5 V. The LED stays on.';

export function buildCaption({ step, ohms, color, hz }: Build, previous?: Build | null) {
  if (hz && (hz !== previous?.hz || (color === previous.color && ohms === previous.ohms)))
    return pulseLines[hz];
  if (previous?.hz && !hz && step === lastStep) return steadyLine;
  const current = ledCurrent({ supply: 5, ohms }, color);
  if (hz || step === null || (step === lastStep && (color !== 'red' || ohms !== 1000))) {
    return `With a ${color} LED and ${ohms === 330 ? '330 Ω' : '1 kΩ'}, expect about ${current} mA.`;
  }
  if (step === 1 && ohms === 330) return 'Place the 330 Ω resistor from E3 to E10.';
  return instructions[step];
}

export function buildSuggestions({ step, color, ohms, hz }: Build) {
  const hue = color === 'red' ? 'Make it blue' : color === 'blue' ? 'Make it green' : 'Make it red';
  if (hz)
    return [
      hz === 2 ? 'Blink slower' : 'Blink faster',
      hz === 1 ? 'Slow it down' : hue,
      'Stop blinking',
    ];
  if (step === null) return ['Show the breadboard', 'Step six', 'Make it blink'];
  if (step !== lastStep)
    return ['Next step', 'Go back', step === 4 ? 'Show the circuit' : 'Step six'];
  const light = ohms === 1000 ? 'Make it brighter' : 'Make it dimmer';
  return [color === 'red' ? hue : light, 'Make it blink', 'Show the circuit'];
}

export function buildResponse(build: Build, previous?: Build | null): StructuredResponse {
  return {
    intent: 'led_build_step',
    mode: 'text',
    ui: null,
    behavior: null,
    text: buildDescription(build),
    voice: { spokenSummary: buildCaption(build, previous) },
  };
}

export function buildDescription(build: Build) {
  const { step, color, ohms } = build;
  const drive = build.hz
    ? `Simulated 0–5 V square wave at ${build.hz} Hz, 50% duty cycle`
    : '5 V DC';
  const circuit = `${drive}, one ${color} LED with an assumed ${forwardDrop[color]} V forward drop and a ${ohms} ohm series resistor. Estimated current when powered: ${ledCurrent({ supply: 5, ohms }, color)} mA.`;
  if (step === null) return circuit;
  return (
    circuit +
    ` Breadboard step ${step + 1} of ${instructions.length}. ${step === lastStep ? 'Power on.' : 'Power off.'} Plan: holes A through E connected within each numbered column. Resistor E3 to E10, LED anode C10 and cathode C12, supply A3 and ground A12. Current instruction: ${buildCaption(build)}`
  );
}

// Only the fixed 5 V demonstration responds to these controls. A free-form
// question, another component or a different supply belongs to normal chat.
export function changeBuild(previous: Build | null, transcript: string): Build | null {
  // Do not strip the decimal separator and turn 3.30 ohms into 330.
  if (/\d[.,]\d/.test(transcript)) return null;
  const phrase = commandPhrase(transcript).replace(/^can you |^could you /, '');
  if (
    /^(?:show (?:me )?|start |walk me through )(?:the )?(?:led build|led example|led tutorial|breadboard example)$/.test(
      phrase
    )
  )
    return starter;
  if (!previous) return null;
  const { step, hz } = previous;
  // The virtual supply pulses only on the completed board. Returning to
  // wiring instructions or a DC calculation switches the pulse source off.
  const dc = { color: previous.color, ohms: previous.ohms };
  if (/^(?:make (?:it|the led) blink|blink (?:it|the led)|start blinking)$/.test(phrase))
    return { ...dc, step: lastStep, hz: 1 };
  if (hz) {
    if (/^(?:blink faster|make it faster|speed it up|faster)$/.test(phrase))
      return { ...previous, hz: hz === 0.5 ? 1 : 2 };
    if (/^(?:blink slower|make it slower|slow it down|slower)$/.test(phrase))
      return { ...previous, hz: hz === 2 ? 1 : 0.5 };
    if (/^(?:stop blinking|steady on|make it steady)$/.test(phrase))
      return { ...dc, step: lastStep };
  }
  if (
    /^(?:show (?:me )?(?:the )?breadboard|show (?:me )?how to wire (?:it|this)|wire it up|build it|start over)$/.test(
      phrase
    )
  )
    return { ...dc, step: 0 };
  if (/^(?:show (?:me )?(?:the )?(?:circuit|calculation)|back to the circuit)$/.test(phrase))
    return { ...dc, step: null };
  if (/^(next( step)?|continue|go on|what's next)$/.test(phrase))
    return { ...dc, step: Math.min(lastStep, (step ?? -1) + 1) };
  if (step !== null && /^(previous( step)?|go back|back( one step)?)$/.test(phrase))
    return { ...dc, step: step === 0 ? null : step - 1 };
  const n = /^(?:go to )?step ([1-6]|one|two|three|four|five|six)$/.exec(phrase)?.[1];
  if (n) {
    const index = /^[1-6]$/.test(n)
      ? Number(n) - 1
      : ['one', 'two', 'three', 'four', 'five', 'six'].indexOf(n);
    return { ...dc, step: index };
  }
  const color =
    /^(?:(?:make|turn) (?:it|the led) |(?:change|switch|set)(?: (?:it|the led))? to |use )(?:a )?(red|green|blue)(?: led)?$/.exec(
      phrase
    )?.[1] as LedColor | undefined;
  const brighter =
    /^(?:make (?:it|the led) brighter|brighter|(?:use|try|switch to) (?:a )?(?:330|three hundred (?:and )?thirty)[ -]?(?:ohms?|ω)(?: resistor)?)$/.test(
      phrase
    );
  const dimmer =
    /^(?:make (?:it|the led) dimmer|dimmer|(?:use|try|switch to) (?:a )?(?:1|one)[ -]?(?:kilohms?|k(?:ilo)?[ -]?(?:ohms?|ω)|k)(?: resistor)?)$/.test(
      phrase
    );
  if (!color && !brighter && !dimmer) return null;
  return {
    ...(hz && { hz }),
    color: color ?? previous.color,
    ohms: brighter ? 330 : dimmer ? 1000 : previous.ohms,
    step: step === lastStep ? lastStep : null,
  };
}

// Open a board only on an explicit request. A short color or blink command
// can also start the first simulation when there is no conversation yet.
export function requestBoard(text: string, firstTurn: boolean) {
  const phrase = commandPhrase(text).replace(/^(?:can you |could you )/, '');
  const board = { ...starter, step: lastStep };
  if (
    /^(?:(?:what is|what's|explain|show me|open|start|simulate|build) )?(?:(?:a|an|the) )?led(?: circuit| simulation)?$/.test(
      phrase
    )
  )
    return board;
  if (/^(?:show me |simulate |build )?(?:a )?blinking led$/.test(phrase))
    return { ...board, hz: 1 } as const;
  if (
    /^(?:make|turn|blink) (?:the led|it)\b/.test(phrase) &&
    (firstTurn || phrase.includes('the led'))
  )
    return changeBuild(board, text);
  return null;
}
