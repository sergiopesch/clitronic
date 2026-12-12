// Cue points and amplitude are derived from the bundled two-voice recording.
// One hexadecimal digit per 50 ms RMS window keeps seeking and the orb in
// sync without decoding the audio a second time on a mobile device.
const levels =
  '57737765005304778467510721765321000000000008945968a2185366986788820488856bb73299886498652154001787788775420000000000000000011aa98764274004787477688798347778548888884760056536850454333000000000000000000000001b810a788687378518a7100168467640000000000005a970587289a77873787778888777665320000000000000003aa11a67a9a97aa3028a947a989987507a99a23578999763010000000000000026db3279401674158776448887226535898775118796477777854620242100000000000000018ca3398200118533200000006bab97884aa6366984000479abcba89764321000000000183079a95498994677758515888776777346554320000000';
export const exampleDuration = levels.length * 0.05;
export function amplitude(time: number) {
  return parseInt(levels[Math.floor(time * 20)] ?? '0', 16) / 15;
}

export const waveform = Array.from({ length: 84 }, (_, index) => {
  const chunk = levels.slice(
    Math.floor((index * levels.length) / 84),
    Math.floor(((index + 1) * levels.length) / 84)
  );
  return Math.max(...Array.from(chunk, (value) => parseInt(value, 16)));
});

export const cues = [
  {
    at: 0,
    text: 'I’ve got a 5 V supply. What resistor should I use for a red LED at 10 mA?',
    ohms: null,
  },
  { at: 6.1, text: 'Try a 330 Ω resistor in series.', ohms: 330 },
  { at: 10.3, text: 'If the LED drops 2 V, that gives you about 9 mA.', ohms: 330 },
  { at: 14.8, text: 'Check the LED’s current rating before you power it up.', ohms: 330 },
  { at: 18.1, text: 'What if I only have a 1 kΩ resistor?', ohms: 330 },
  { at: 21.88, text: 'That works too.', ohms: 1000 },
  { at: 23.13, text: 'Now you get about 3 mA.', ohms: 1000 },
  { at: 25.39, text: 'The same LED will glow more dimly.', ohms: 1000 },
];

export function cueAt(time: number) {
  return Math.max(
    0,
    cues.findLastIndex((cue) => time >= cue.at)
  );
}

export function exampleDescription(cue: number) {
  const circuit =
    'In the example there is a 5 V DC supply and one red LED with a 2 V forward drop. The original target is 10 mA.';
  const ohms = cues[cue].ohms;
  if (!ohms) return circuit;
  return (
    circuit +
    (ohms === 330
      ? ' The displayed 330 ohm series resistor gives about 9.1 mA.'
      : ' The original 330 ohm series resistor gave about 9.1 mA. The new 1 kilohm resistor gives about 3 mA.')
  );
}
