import { buildCaption, buildDescription, starter, type Build } from './led-build';
// Cue points and amplitude are derived from the bundled two-voice recording.
// One hexadecimal digit per 50 ms RMS window keeps seeking and the orb in
// sync without decoding the audio a second time on a mobile device.
const levels =
  '68948886006416889578636832876422000000000009a56a7ac4296477a978aa9415a9967cd943bba976a98632641228988a9987531320000000000000033bba98853850149a958879a8a9459989659a99a95875467637975565444343100000000000000000001d921b899798489629b824238a588751453000000007ba816a849bb98a84899899999898876446520000000000015cb21b78baba8cb613aba58bb9aa99628bbbb3469aaba873020000000000000027ec339b512785169888559aa9327746aa988622a9a7489988a65754253210000000000000029db44a9245249644200000007dcda8995bb7377ba511158abdecbaa8753347610000002a889bcb65aabb5788969726a999889984576654310000016987688754a9888869888646898887983100888533787558986100000000000023ac602953558999962976322210000000000007ccbbd7558bdc97410005cc375eccca8237db9aab73aa954631899852288444443100000000000226cb98575200000cc76ccbb6269989bba9a7695525431002bda408cc5249bba93000037939b8579754200000000000017c2498549a95528997478489984457aa888999833587555896367544300000007aa754bb6798863300000597556863496531110000000000028e921347aaa985653a989a96422200000002aca4078229baa85bb937a998530054b709bb9426999860000005ba834bdbbba92024925bbb334cb7531100000000000000149b331269abaaa89983000000009b9a619ba93ab87ba9432ac948997999500006a334bba646a36aa987751000000000000000159bbcb9976574000000189a712336aabba9a999865529885699aa9798620000000000';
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

const boardStart = [31.02, 36.82, 41.67, 47.37, 54.12, 58.97];

type Cue = { at: number; text: string; ohms: Build['ohms'] | null; step?: number };
export const cues: Cue[] = [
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
  { at: 27.77, text: 'Can you show me how to wire it on a breadboard?', ohms: 1000 },
  ...boardStart.map((at, step) => ({
    at,
    text: buildCaption({ ...starter, step }),
    ohms: starter.ohms,
    step,
  })),
];

export function buildAt(cue: number): Build | null {
  const { step, ohms } = cues[cue];
  return ohms ? { color: 'red', ohms, step: step ?? null } : null;
}

export function cueAt(time: number) {
  return Math.max(
    0,
    cues.findLastIndex((cue) => time >= cue.at)
  );
}

export function exampleDescription(cue: number) {
  const build = buildAt(cue);
  if (build && build.step !== null)
    return (
      'The example changed from 330 ohms (9.1 mA) to 1 kilohm (3 mA). ' + buildDescription(build)
    );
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
