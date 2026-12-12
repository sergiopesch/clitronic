import type { StructuredResponse } from './response-schema';

const LED_FORWARD_VOLTAGE_BY_COLOR: Array<[RegExp, { label: string; voltage: number }]> = [
  [/\bred\b/i, { label: 'Red LED', voltage: 2 }],
  [/\b(?:green|yellow|amber|orange)\b/i, { label: 'Green/yellow LED', voltage: 2.2 }],
  [/\b(?:blue|white|cool white|warm white)\b/i, { label: 'Blue/white LED', voltage: 3.2 }],
  [/\bir\b|\binfrared\b/i, { label: 'IR LED', voltage: 1.3 }],
];

const STANDARD_RESISTORS = [
  10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82, 100, 120, 150, 180, 220, 270, 330, 390, 470, 560,
  680, 820, 1000, 1200, 1500, 1800, 2200, 2700, 3300, 3900, 4700, 5600, 6800, 8200, 10000, 12000,
];

function formatOhms(value: number): string {
  if (value >= 1000) return `${Number((value / 1000).toFixed(1))} kΩ`;
  return `${Math.round(value)} Ω`;
}

function deriveLedForwardVoltage(source: string): { label: string; voltage: number } {
  for (const [pattern, value] of LED_FORWARD_VOLTAGE_BY_COLOR) {
    if (pattern.test(source)) return value;
  }
  return { label: 'Typical indicator LED', voltage: 2 };
}

function nearestHigherStandardResistor(ohms: number): number {
  return STANDARD_RESISTORS.find((value) => value >= ohms) ?? Math.ceil(ohms);
}

// Consume just one supply and at most one target current. If any other
// quantity remains, don't mistake an unreadable specification for omission.
function parseLedQuantities(text: string) {
  const volts = /\b(\d+(?:\.\d+)?)\s*v(?:olts?|dc)?\b/i;
  const milliamps = /\b(\d+(?:\.\d+)?)\s*(?:ma|milli[ -]?amp(?:ere)?s?)\b/i;
  const supply = volts.exec(text);
  if (!supply || /[+±−–—-]\s*\d|(^|[^\d])\.\d/.test(text)) return null;

  const current = milliamps.exec(text);
  const remaining = text.replace(volts, ' ').replace(milliamps, ' ');
  if (
    /\p{N}|[µμ]a\b|\b(?:[munp]a|(?:micro|milli|nano|pico|kilo)?amp(?:ere)?s?|volts?|vdc|v)\b/iu.test(
      remaining
    ) ||
    /\b(?:minus|negative|plus|positive|point|half|quarter|zero|one (?:a|or|to)|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)\b/i.test(
      remaining
    )
  )
    return null;

  const supplyVoltage = Number(supply[1]);
  const currentMa = current ? Number(current[1]) : 20;
  if (supplyVoltage > 12 || currentMa < 1 || currentMa > 20) return null;
  return { supplyVoltage, currentMa };
}

export function maybeBuildLedResistorFallback(
  source: string | undefined,
  inputMode: 'text' | 'voice'
): StructuredResponse | null {
  const value = source || '';
  if (!/\bled\b/i.test(value) || !/\b(resistors?|ohms?|current limit)\b/i.test(value)) {
    return null;
  }

  // Model one indicator on a low-voltage DC supply. Defer complex or
  // ambiguous inputs to the normal safety and chat paths.
  if (
    /\b(?:mains|ac|outlets?|breaker|line voltage|household|battery|driver|strip|panel|array|parallel|series of|multiple|vf|forward voltage|high[- ]power)\b/i.test(
      value
    )
  )
    return null;
  const quantities = parseLedQuantities(value);
  if (!quantities) return null;
  const { supplyVoltage, currentMa } = quantities;
  if (LED_FORWARD_VOLTAGE_BY_COLOR.filter(([pattern]) => pattern.test(value)).length > 1)
    return null;

  const led = deriveLedForwardVoltage(value);
  if (supplyVoltage <= led.voltage) return null;

  const currentA = currentMa / 1000;
  const idealOhms = (supplyVoltage - led.voltage) / currentA;
  const standardOhms = nearestHigherStandardResistor(idealOhms);
  const powerWatts = (supplyVoltage - led.voltage) ** 2 / standardOhms;
  const wattage = powerWatts > 0.125 ? '1/2' : '1/4';

  return {
    intent: 'led_resistor_calculation',
    mode: 'ui',
    ui: {
      type: 'card',
      component: 'calculationCard',
      data: {
        title: 'LED resistor',
        formula: 'R = (Vsupply - Vf) / I',
        inputs: [
          { label: 'Supply', value: `${supplyVoltage} V` },
          { label: 'LED forward voltage', value: `${led.voltage} V (${led.label})` },
          { label: 'Target current', value: `${currentMa} mA` },
          { label: 'Calculated resistance', value: formatOhms(idealOhms) },
        ],
        result: {
          label: 'Recommended resistor',
          value: formatOhms(standardOhms),
          note: `Estimated resistor power is ${Number((powerWatts * 1000).toPrecision(3))} mW. Use at least a ${wattage} W resistor. Check the LED’s forward voltage and continuous current rating before using this estimate.`,
        },
      },
    },
    text: null,
    behavior: {
      animation: 'slideUp',
      state: 'open',
    },
    voice:
      inputMode === 'voice'
        ? {
            spokenSummary: `Use about ${formatOhms(standardOhms)} in series. Verify the LED current rating first.`,
          }
        : null,
  };
}
