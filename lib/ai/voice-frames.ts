import { MAX_RECORDING_BYTES } from './recording';

// The worklet sends 40 ms mono frames. Keep the onset of short commands but
// discard surrounding silence and reject clicks and constant background tones.
const PRE_ROLL = 10;
const END_PAUSE = 20;
const MAX_FRAMES = 750;
const HEADER = 44;

export function createUtteranceDetector(rate: number) {
  const max = Math.min(
    MAX_FRAMES,
    Math.floor((MAX_RECORDING_BYTES - HEADER) / (2 * Math.round(rate * 0.04)))
  );
  let frames: Int16Array[] = [];
  let quiet = 0;
  let voiced = 0;
  let high = 0;
  let low = 1;
  let speaking = false;
  // Follow background level between turns so softer laptop microphones
  // can start a question and steady workshop noise still permits a pause.
  let floor = 0.002;
  function reset() {
    frames = [];
    quiet = voiced = high = 0;
    low = 1;
    speaking = false;
  }

  function push(frame: Int16Array, playing: boolean) {
    let energy = 0;
    for (const sample of frame) energy += sample * sample;
    const rms = Math.sqrt(energy / frame.length) / 32768;
    frames.push(frame);
    if (!speaking && frames.length > PRE_ROLL) frames.shift();
    // The mic requests hardware echo cancellation. Also require a stronger
    // signal for a new interruption than for continuing an existing question.
    const threshold = Math.max(0.004, Math.min(0.04, floor * 2.5));
    if (!speaking && !playing && rms < threshold) floor += (rms - floor) * 0.08;
    if (rms >= (playing && !speaking ? Math.max(0.035, threshold) : threshold)) {
      quiet = 0;
      high = Math.max(rms, high);
      low = Math.min(rms, low);
      if (++voiced >= 5 && high >= low * 1.35 && !speaking) {
        speaking = true;
        return 'start';
      }
      if (!speaking && voiced >= 16 && high < low * 1.35) floor = low;
    } else if (++quiet >= 4 && !speaking) {
      voiced = high = 0;
      low = 1;
    }

    if (!speaking) return;
    if (quiet >= END_PAUSE) {
      const audio = pcmWave(frames.slice(0, -END_PAUSE + 4), rate);
      reset();
      return audio;
    }
    if (frames.length >= max) {
      reset();
      return 'too-long';
    }
  }
  return { push, reset };
}

function pcmWave(frames: Int16Array[], rate: number) {
  const size = frames.reduce((sum, frame) => sum + frame.byteLength, 0);
  const bytes = new ArrayBuffer(HEADER + size);
  const view = new DataView(bytes);
  function tag(offset: number, value: string) {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  }
  tag(0, 'RIFF');
  view.setUint32(4, 36 + size, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, size, true);
  let offset = HEADER;
  for (const frame of frames) {
    for (const sample of frame) {
      view.setInt16(offset, sample, true);
      offset += 2;
    }
  }
  return new Blob([bytes], { type: 'audio/wav' });
}
