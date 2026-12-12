import credits from '@/public/references/credits.json';

// A named example is suitable for a broad request, but never substitute a
// different model for a specific variant or a part for a complete scene.
type Reference = { label: string } & ({ aliases: string[] } | { scene: string });
const references: Record<keyof typeof credits, Reference> = {
  workbench: {
    label: 'Electronics workbench with test instruments and parts drawers',
    scene: 'pegboard oscilloscope soldering station component drawers',
  },
  'network-rack': {
    label: 'Ethernet switches and labelled patch panels in a rack',
    scene: 'patch panel poe switch cable labels service loops',
  },
  'esp32-prototype': {
    label: 'ESP32 breadboard prototype with OLED and USB power meter',
    scene: 'esp32 breadboard jumper wires oscilloscope',
  },
  'uno-r3': {
    label: 'Arduino Uno R3',
    aliases: ['arduino', 'arduino uno', 'arduino r3', 'uno r3', 'arduino uno rev3'],
  },
  esp32: {
    label: 'ESP32 development board',
    aliases: ['esp32', 'esp32 dev', 'esp32 devkit', 'esp wroom 32', 'esp32 wroom'],
  },
  pico: { label: 'Raspberry Pi Pico', aliases: ['pi pico', 'rpi pico'] },
  pi4: {
    label: 'Raspberry Pi 4 Model B',
    aliases: ['raspberry pi', 'raspberry pi 4', 'raspberry pi 4b', 'rpi 4', 'pi 4'],
  },
  breadboard: {
    label: '400-point solderless breadboard',
    aliases: ['breadboard', 'solderless breadboard', 'breadboards'],
  },
  resistors: {
    label: 'Axial resistors',
    aliases: ['resistor', 'resistors', 'axial resistor', 'through hole resistor'],
  },
  led: {
    label: '5 mm red LED',
    aliases: ['led', 'red led', '5mm red led', '5mm led', 'light emitting diode'],
  },
  capacitors: {
    label: 'Electrolytic capacitors',
    aliases: ['capacitor', 'capacitors', 'electrolytic capacitor'],
  },
  dht11: {
    label: 'DHT11 sensor module',
    aliases: ['dht11', 'dht11 sensor', 'dht11 temperature humidity sensor'],
  },
  'hc-sr04': {
    label: 'HC-SR04 ultrasonic distance sensor',
    aliases: ['hc sr04', 'hcsr04', 'hc sr04 ultrasonic sensor', 'ultrasonic sensor'],
  },
  tmp36: { label: 'TMP36 temperature sensor', aliases: ['tmp36', 'tmp36 sensor'] },
};

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[-_]/g, ' ')
    .replace(
      /\b(?:photo|image|closeup|close up|electronics|component|development board|board|module)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchReferencePhoto(query: string) {
  const subject = normalize(query);
  if (!subject) return null;
  for (const id of Object.keys(references) as (keyof typeof references)[]) {
    const reference = references[id];
    const matches =
      'scene' in reference
        ? query.trim().toLowerCase() === reference.scene
        : subject === normalize(reference.label) || reference.aliases.includes(subject);
    if (matches) {
      return { label: reference.label, src: `/references/${id}.jpg`, ...credits[id] };
    }
  }
  return null;
}
