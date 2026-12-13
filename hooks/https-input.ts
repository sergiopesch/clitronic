import { createUtteranceDetector } from '@/lib/ai/voice-frames';
import type { VoiceEvents, VoiceInput } from './realtime-input';
import { safelyCleanup } from './speech-playback';

// Use the original live mic and the existing turn tracker. Only a completed
// utterance leaves the device. A transport switch never replays old audio.
export async function openHttpsInput(
  stream: MediaStream,
  context: AudioContext,
  signal: AbortSignal,
  onEvent: VoiceEvents,
  onFailure: (message: string) => void,
  playing: () => boolean
): Promise<VoiceInput> {
  signal.throwIfAborted();
  await Promise.all([context.audioWorklet.addModule('/voice-frames.js'), context.resume()]);
  signal.throwIfAborted();
  if (document.hidden || context.state !== 'running') throw new Error('Audio unavailable.');
  const track = stream.getAudioTracks()[0];
  const detector = createUtteranceDetector(context.sampleRate);
  const source = context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(context, 'voice-frames', {
    channelCount: 1,
    channelCountMode: 'explicit',
    numberOfOutputs: 0,
  });
  let generation = 0;
  let closed = false;
  let pending: AbortController | undefined;
  let item = '';
  const ready = () => !closed && track.readyState === 'live';
  const active = () => ready() && track.enabled && !track.muted && !document.hidden;

  function clear() {
    pending?.abort();
    pending = undefined;
    detector.reset();
    node.port.postMessage(++generation);
  }

  function close() {
    if (closed) return;
    closed = true;
    clear();
    node.port.onmessage = node.onprocessorerror = null;
    track.removeEventListener('mute', disconnected);
    node.port.close();
    safelyCleanup(() => source.disconnect());
    safelyCleanup(() => node.disconnect());
  }
  function disconnected() {
    if (!closed) onFailure('Microphone interrupted. Please reconnect and try again.');
  }

  async function transcribe(audio: Blob, item_id: string) {
    const job = new AbortController();
    pending = job;
    const current = () => pending === job && active();
    const timeout = window.setTimeout(() => job.abort(), 14_000);
    try {
      const response = await fetch('/api/transcribe', {
        method: 'POST',
        body: audio,
        signal: job.signal,
      });
      if (!current()) return;
      if (response.status === 429) {
        onFailure('Voice limit reached. Please try again later.');
        return;
      }
      if (!response.ok && response.status !== 422) {
        onFailure('Voice transcription is unavailable. Please try again.');
        return;
      }
      const data: unknown = await response.json();
      if (!current()) return;
      if (
        !response.ok ||
        !data ||
        typeof data !== 'object' ||
        !('text' in data) ||
        typeof data.text !== 'string' ||
        !data.text.trim() ||
        data.text.length > 2000
      )
        throw new Error('No transcript.');
      onEvent({
        type: 'conversation.item.input_audio_transcription.completed',
        item_id,
        transcript: data.text,
      });
    } catch {
      if (current())
        onEvent({ type: 'conversation.item.input_audio_transcription.failed', item_id });
    } finally {
      window.clearTimeout(timeout);
      if (pending === job) pending = undefined;
    }
  }

  node.onprocessorerror = disconnected;
  track.addEventListener('mute', disconnected);
  node.port.onmessage = ({ data }) => {
    if (data.generation !== generation || !active()) return;
    const result = detector.push(data.frame, playing());
    if (!result) return;
    if (result === 'start') {
      pending?.abort();
      pending = undefined;
      item = crypto.randomUUID();
      onEvent({ type: 'input_audio_buffer.speech_started', item_id: item });
    } else if (result === 'too-long') {
      onFailure('Please pause between questions. Try a shorter question.');
    } else {
      onEvent({ type: 'input_audio_buffer.speech_stopped', item_id: item });
      void transcribe(result, item);
    }
  };
  try {
    source.connect(node);
  } catch (error) {
    close();
    throw error;
  }
  return { ready, clear, close };
}
