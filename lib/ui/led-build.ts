import type { StructuredResponse } from '@/lib/ai/response-schema';
import { commandPhrase } from '@/lib/ai/voice-commands';
import { forwardDrop, ledCurrent, type LedColor } from './led-circuit';

export type Build = {
  color: LedColor;
  ohms: 330 | 1000;
  step: number | null;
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

export function buildCaption({ step, ohms, color }: Build) {
  const current = ledCurrent({ supply: 5, ohms }, color);
  if (step === null || (step === lastStep && (color !== 'red' || ohms !== 1000))) {
    return `With a ${color} LED and ${ohms === 330 ? '330 Ω' : '1 kΩ'}, expect about ${current} mA.`;
  }
  if (step === 1 && ohms === 330) return 'Place the 330 Ω resistor from E3 to E10.';
  return instructions[step];
}

export function buildHint({ step, color, ohms }: Build) {
  if (step === null) return 'show the breadboard';
  if (step !== lastStep) return 'next step';
  if (color === 'red') return 'make it blue';
  return ohms === 1000 ? 'make it brighter' : 'show the circuit';
}

export function buildResponse(build: Build): StructuredResponse {
  return {
    intent: 'led_build_step',
    mode: 'text',
    ui: null,
    behavior: null,
    text: buildDescription(build),
    voice: { spokenSummary: buildCaption(build) },
  };
}

export function buildDescription(build: Build) {
  const { step, color, ohms } = build;
  const circuit = `5 V DC, one ${color} LED with an assumed ${forwardDrop[color]} V forward drop and a ${ohms} ohm series resistor. Estimated current when powered: ${ledCurrent({ supply: 5, ohms }, color)} mA.`;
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
  const { step } = previous;
  if (
    /^(?:show (?:me )?(?:the )?breadboard|show (?:me )?how to wire (?:it|this)|wire it up|build it|start over)$/.test(
      phrase
    )
  )
    return { ...previous, step: 0 };
  if (/^(?:show (?:me )?(?:the )?(?:circuit|calculation)|back to the circuit)$/.test(phrase))
    return { ...previous, step: null };
  if (/^(next( step)?|continue|go on|what's next)$/.test(phrase))
    return { ...previous, step: Math.min(lastStep, (step ?? -1) + 1) };
  if (step !== null && /^(previous( step)?|go back|back( one step)?)$/.test(phrase))
    return { ...previous, step: step === 0 ? null : step - 1 };
  const n = /^(?:go to )?step ([1-6]|one|two|three|four|five|six)$/.exec(phrase)?.[1];
  if (step !== null && n) {
    const index = /^[1-6]$/.test(n)
      ? Number(n) - 1
      : ['one', 'two', 'three', 'four', 'five', 'six'].indexOf(n);
    return { ...previous, step: index };
  }
  const color =
    /^(?:make (?:it|the led) |(?:change|switch)(?: (?:it|the led))? to |use )(?:a )?(red|green|blue)(?: led)?$/.exec(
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
    color: color ?? previous.color,
    ohms: brighter ? 330 : dimmer ? 1000 : previous.ohms,
    step: step === lastStep ? lastStep : null,
  };
}
