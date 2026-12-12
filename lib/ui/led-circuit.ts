import type { CalculationCardData } from '@/lib/ai/response-schema';

export type SeriesLed = { supply: number; ohms: number };

// Only render an illustration for an unambiguous calculation from the
// indicator shortcut. Other LEDs, forward drops and formulas keep their card.
export function redLedCircuit(data: CalculationCardData): SeriesLed | null {
  if (
    data.title !== 'LED resistor' ||
    data.formula !== 'R = (Vsupply - Vf) / I' ||
    data.inputs[1]?.value !== '2 V (Red LED)'
  )
    return null;
  const voltage = /^(\d+(?:\.\d+)?) V$/.exec(data.inputs[0]?.value ?? '');
  const resistance = /^(\d+(?:\.\d+)?) (k?)Ω$/.exec(data.result.value);
  if (!voltage || !resistance) return null;
  const supply = Number(voltage[1]);
  const ohms = Number(resistance[1]) * (resistance[2] ? 1000 : 1);
  if (
    supply <= 2 ||
    supply > 12 ||
    ohms < 10 ||
    ohms > 12000 ||
    (supply - 2) / ohms > 0.020001 ||
    !resistorBands(ohms)
  )
    return null;
  return { supply, ohms };
}

const bands = [
  '#171415',
  '#77371c',
  '#ed2521',
  '#ff6a06',
  '#ffdf00',
  '#0a993a',
  '#155dd7',
  '#a43bcb',
  '#929298',
  '#fff',
];

export function resistorBands(ohms: number) {
  const exponent = Math.floor(Math.log10(ohms)) - 1;
  const digits = ohms / 10 ** exponent;
  if (exponent < 0 || exponent >= bands.length || !Number.isInteger(digits)) return null;
  return [bands[Math.floor(digits / 10)], bands[digits % 10], bands[exponent], '#efbd4c'];
}

export const forwardDrop = { red: 2, green: 2.2, blue: 3.2 };
export type LedColor = keyof typeof forwardDrop;
export function ledCurrent({ supply, ohms }: SeriesLed, color: LedColor = 'red') {
  const mA = ((supply - forwardDrop[color]) * 1000) / ohms;
  return mA < 1 ? Number(mA.toPrecision(2)) : Math.round(mA * 10) / 10;
}
