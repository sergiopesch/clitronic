import type { StructuredResponse } from '@/lib/ai/response-schema';
import { commandPhrase } from '@/lib/ai/voice-commands';

export type Simulation =
  | { kind: 'ohms'; volts: number; ohms: number }
  | { kind: 'scope'; hz: number; shape: 'sine' | 'square' | 'triangle' };

export const lessons = {
  led: 'An LED is a diode that emits light. Here the resistor limits current. Try changing the color.',
  instrument: 'An oscilloscope shows voltage over time. This trace covers one second.',
  ready: 'I hear you. What would you like to learn about electronics?',
  ohms: 'Current equals voltage divided by resistance. Try doubling the voltage.',
  resistor: 'A resistor limits current. Double the resistance and watch the current drop.',
  voltage:
    'Voltage is the difference in electrical potential between two points. Here it drives current through a resistor.',
  current: 'Current is the flow of electric charge. Watch it change as you adjust the voltage.',
  scope: 'Frequency counts cycles per second. Double it and watch the peaks move closer together.',
  sine: 'A sine wave rises and falls smoothly.',
  square: 'A square wave switches between two levels.',
  triangle: 'A triangle wave rises and falls at a constant rate.',
  faster: 'Twice the frequency means half the time per cycle.',
  slower: 'Half the frequency means twice the time per cycle.',
  more: 'Twice the voltage gives twice the current.',
  less: 'Half the voltage gives half the current.',
  resist: 'Twice the resistance cuts the current in half.',
  conduct: 'Half the resistance gives twice the current.',
} as const;

type Lesson = Exclude<keyof typeof lessons, 'led' | 'ready'>;
const ohms: Simulation = { kind: 'ohms', volts: 5, ohms: 1000 };
const scope = { kind: 'scope', hz: 2, shape: 'sine' } as const;

export function facts(sim: Simulation) {
  return sim.kind === 'ohms'
    ? `Simulated circuit: ${sim.volts} V across ${sim.ohms} ohms gives ${milliamps(sim)} mA.`
    : `Simulated ${sim.shape} wave, ±1 V, ${sim.hz} Hz, period ${1000 / sim.hz} ms.`;
}

export function milliamps(sim: Extract<Simulation, { kind: 'ohms' }>) {
  return Number(((1000 * sim.volts) / sim.ohms).toFixed(4));
}

function result(sim: Simulation, lesson: Lesson) {
  const response: StructuredResponse = {
    intent: 'simulation',
    mode: 'text',
    ui: null,
    behavior: null,
    text: facts(sim),
    voice: { spokenSummary: lessons[lesson] },
  };
  return { sim, response };
}

export function controls(sim: Simulation) {
  if (sim.kind === 'scope')
    return [
      ...(['sine', 'square', 'triangle'] as const)
        .filter((shape) => shape !== sim.shape)
        .map((shape) => shape[0].toUpperCase() + shape.slice(1) + ' wave'),
      ...(sim.hz < 8 ? ['Double frequency'] : []),
      ...(sim.hz > 1 ? ['Halve frequency'] : []),
    ];
  return [
    ...(sim.volts < 10 ? ['Double voltage'] : []),
    ...(sim.volts > 1.25 ? ['Halve voltage'] : []),
    ...(sim.ohms < 4000 ? ['Double resistance'] : []),
    ...(sim.ohms > 250 ? ['Halve resistance'] : []),
  ];
}

// Whole phrases only. Pass questions with other parts, units or constraints
// through to the normal validated electronics answer path.
export function simulate(current: Simulation | null, text: string) {
  const q = commandPhrase(text)
    .replace(/’/g, "'")
    .replace(/^(?:can you |could you )/, '');
  const topic = q.replace(
    /^(?:what(?:'s| is) |explain |teach me |show (?:me )?|open |simulate |start )(?:a |an |the )?/,
    ''
  );
  if (/^ohm'?s law$/.test(topic)) return result(ohms, 'ohms');
  if (/^(?:a )?resistor$/.test(topic) || q === 'what does a resistor do' || topic === 'resistance')
    return result(ohms, 'resistor');
  if (topic === 'voltage' || topic === 'current') return result(ohms, topic);
  if (topic === 'oscilloscope') return result(scope, 'instrument');
  if (/^(?:waveforms?|frequency)$/.test(topic)) return result(scope, 'scope');
  for (const shape of ['sine', 'square', 'triangle'] as const) {
    if (topic === shape + ' wave' || topic === 'switch to a ' + shape + ' wave')
      return result(
        { ...scope, hz: current?.kind === 'scope' ? current.hz : scope.hz, shape },
        shape
      );
  }
  if (!current) return null;
  const action = q
    .replace(/^(?:what (?:happens|would happen) if (?:i|we|you) |what if (?:i|we|you) )/, '')
    .replace(' the ', ' ')
    .replace(/^(?:raise|increase) /, 'double ')
    .replace(/^(?:lower|decrease|reduce) /, 'halve ');
  if (current.kind === 'scope') {
    if (/^(?:double frequency|faster|speed it up)$/.test(action) && current.hz < 8)
      return result({ ...current, hz: current.hz * 2 }, 'faster');
    if (/^(?:halve frequency|slower|slow it down)$/.test(action) && current.hz > 1)
      return result({ ...current, hz: current.hz / 2 }, 'slower');
  } else {
    if (action === 'double voltage' && current.volts < 10)
      return result({ ...current, volts: current.volts * 2 }, 'more');
    if (action === 'halve voltage' && current.volts > 1.25)
      return result({ ...current, volts: current.volts / 2 }, 'less');
    if (action === 'double resistance' && current.ohms < 4000)
      return result({ ...current, ohms: current.ohms * 2 }, 'resist');
    if (action === 'halve resistance' && current.ohms > 250)
      return result({ ...current, ohms: current.ohms / 2 }, 'conduct');
  }
  return null;
}
