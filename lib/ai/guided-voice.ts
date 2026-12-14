import type { Decoder } from 'soundswallower';

// Fixed LED controls only. This grammar cannot answer general questions or
// generate electronics advice. Keep audio and decoded results request-local.
const grammar = `#JSGF V1.0;
grammar led;
<led> = it | the l e d;
<color> = blue | green | red;
public <command> = [can you | could you] [please] (make <led> (<color> | brighter | dimmer | blink | steady | faster | slower)
 | turn <led> <color> | (change | switch | set) [<led>] to <color>
 | blink (<led> | faster | slower) | (start | stop) blinking | speed it up | slow it down
 | show [me] the (circuit | breadboard | l e d build) | end [the] session
 | next step | go back | step (one | two | three | four | five | six));`;

async function loadEngine() {
  const { default: initialize } = await import('soundswallower');
  const engine = await initialize();
  const decoder = new engine.Decoder({
    hmm: process.cwd() + '/node_modules/soundswallower/model/en-us',
    samprate: 16000,
    loglevel: 'ERROR',
  });
  await decoder.initialize();
  decoder.add_words(['breadboard', 'B R EH D B AO R D']);
  decoder.set_grammar(grammar);
  return decoder;
}

let engine: Promise<Decoder> | undefined;

// Accept only the exact, bounded PCM layout produced by voice-frames.ts.
// Supply raw samples to the decoder, never untrusted file metadata.
function samples(wav: Buffer) {
  if (
    wav.length < 44 ||
    wav.toString('ascii', 0, 4) !== 'RIFF' ||
    wav.toString('ascii', 8, 16) !== 'WAVEfmt ' ||
    wav.readUInt32LE(16) !== 16 ||
    wav.readUInt16LE(20) !== 1 ||
    wav.readUInt16LE(22) !== 1 ||
    wav.readUInt16LE(34) !== 16 ||
    wav.toString('ascii', 36, 40) !== 'data' ||
    wav.readUInt32LE(40) !== wav.length - 44
  )
    return;
  const rate = wav.readUInt32LE(24);
  const count = (wav.length - 44) / 2;
  if (
    rate < 16000 ||
    rate > 96000 ||
    !Number.isInteger(count) ||
    count < rate * 0.3 ||
    count > rate * 4.5
  )
    return;
  const pcm = new Float32Array(Math.floor((count * 16000) / rate));
  let energy = 0;
  let offset = 0;
  for (let i = 0; i < pcm.length; i++) {
    const next = Math.floor(((i + 1) * rate) / 16000);
    let sum = 0;
    for (let j = offset; j < next; j++) sum += wav.readInt16LE(44 + 2 * j);
    pcm[i] = sum / ((next - offset) * 32768);
    energy += pcm[i] ** 2;
    offset = next;
  }
  // A closed grammar can force even silence into a command.
  if (Math.sqrt(energy / pcm.length) < 0.002) return;
  return pcm;
}

export async function guidedCommand(wav: Buffer) {
  const pcm = samples(wav);
  if (!pcm) return null;
  engine ??= loadEngine();
  const d = await engine;
  // No await inside this section. Concurrent requests cannot interleave turns.
  d.start();
  try {
    d.process_audio(pcm, false, true);
  } finally {
    d.stop();
  }
  const text = d.get_text().trim();
  if (!text) return null;
  const words = d.get_alignment().w?.filter((word) => /^[a-z]/.test(word.t)) ?? [];
  const voiced = words.reduce((sum, word) => sum + word.d, 0);
  if (
    words.length < 2 ||
    voiced < (pcm.length / 16000) * 0.48 ||
    words.some((word) => word.p < 0.8) ||
    words.reduce((sum, w) => sum + w.p, 0) / words.length < 0.9
  )
    return null;
  return text.replace(/^(?:can|could) you /, '').replace('l e d', 'LED');
}
