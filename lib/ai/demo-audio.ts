import { buildCaption, lastStep } from '@/lib/ui/led-build';

export const welcome = 'Let’s build! Try saying “make it blue,” or ask me a circuit question.';
export const followUp = 'I’m listening. What would you like to change?';

const clips = new Map([
  [welcome, 'hello'],
  [followUp, 'follow'],
  [buildCaption({ color: 'blue', ohms: 1000, step: lastStep }), 'blue'],
  [buildCaption({ color: 'blue', ohms: 330, step: lastStep }), 'bright'],
]);

export function demoAudio(text: string) {
  const clip = clips.get(text);
  return clip ? '/voice/' + clip + '.mp3' : null;
}
