import { buildCaption, lastStep, starter, pulseLines, steadyLine } from '@/lib/ui/led-build';

export const welcome = 'Let’s light up this board! Say “make it blue.” Then “make it brighter.”';
export const followUp = 'I’m listening. What would you like to change?';

const clips = new Map([
  [welcome, 'hello'],
  [followUp, 'follow'],
  [pulseLines[0.5], 'slow'],
  [pulseLines[1], 'pulse'],
  [pulseLines[2], 'fast'],
  [steadyLine, 'steady'],
  [buildCaption({ color: 'blue', ohms: 1000, step: lastStep }), 'blue'],
  [buildCaption({ color: 'blue', ohms: 330, step: lastStep }), 'bright'],
]);
for (const color of ['green', 'red'] as const) {
  for (const ohms of [330, 1000] as const) {
    clips.set(buildCaption({ color, ohms, step: null }), color + '-' + ohms);
  }
}
for (let step = 0; step <= lastStep; step++) {
  clips.set(buildCaption({ ...starter, step }), 'step-' + (step + 1));
}
clips.set(buildCaption({ ...starter, step: 1, ohms: 330 }), 'step-330');

export function demoAudio(text: string) {
  const clip = clips.get(text);
  return clip ? '/voice/' + clip + '.mp3' : null;
}
