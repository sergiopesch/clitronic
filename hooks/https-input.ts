import { createUtteranceDetector } from '@/lib/ai/voice-frames';
import type { VoiceEvent } from './voice-realtime-state';
import { connectFrames } from './microphone-frames';

export type VoiceInput = {
  start: (permission: Promise<void>) => void;
  clear: () => void;
  close: () => void;
  ready: () => boolean;
};

let sequence = 0;

// Only a completed utterance leaves the device.
export async function openHttpsInput(
  stream: MediaStream,
  context: AudioContext,
  signal: AbortSignal,
  onEvent: (event: VoiceEvent) => void,
  onFailure: (message: string) => void,
  playing: () => boolean,
  moduleReady: Promise<boolean>,
  meter: (rms: number) => void
): Promise<VoiceInput> {
  if (signal.aborted) throw signal.reason;
  if (context.state !== 'running') await context.resume();
  if (signal.aborted) throw signal.reason;
  if (document.hidden) throw new Error('Audio unavailable.');
  const track = stream.getAudioTracks()[0];
  const detector = createUtteranceDetector(context.sampleRate, meter);
  let authorized: Promise<void> | undefined;
  let interrupted: number | undefined;

  let closed = false;
  let pending: AbortController | undefined;
  let item = '';
  let guided = false;
  const ready = () => !closed && track.readyState === 'live';
  const active = () => !!authorized && ready() && track.enabled && !document.hidden;

  function clear() {
    pending?.abort();
    pending = undefined;
    detector.reset();
    reader.clear();
  }

  function close() {
    if (closed) return;
    closed = true;
    clear();
    window.clearTimeout(interrupted);
    track.removeEventListener('mute', checkRoute);
    track.removeEventListener('unmute', checkRoute);
    context.removeEventListener('statechange', checkRoute);
    reader.close();
  }
  function disconnected() {
    if (!closed) onFailure('Microphone interrupted. Please reconnect and try again.');
  }

  // iOS briefly mutes a live track when switching between the receiver,
  // speaker and Bluetooth. Keep completed uploads alive during a route change.
  function checkRoute() {
    if (closed) return;
    window.clearTimeout(interrupted);
    if (!track.muted && context.state === 'running') return;
    if (!document.hidden && context.state !== 'running') void context.resume().catch(() => {});
    interrupted = window.setTimeout(() => {
      if (track.muted || context.state !== 'running') disconnected();
    }, 2500);
  }

  async function transcribe(audio: Blob, id: string) {
    const job = new AbortController();
    pending = job;
    const current = () => pending === job && active();
    const timeout = window.setTimeout(() => job.abort(), 14_000);
    try {
      await authorized;
      if (!current() || job.signal.aborted) return;
      const response = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'X-Clitronic-Mode': guided ? 'guided' : 'live' },
        body: audio,
        signal: job.signal,
      });
      if (!current()) return;
      if (response.status === 410) {
        onFailure('Live session unavailable. Allow first-party cookies in Safari or try by touch.');
        return;
      }
      if (response.status === 429) {
        onFailure('Voice limit reached. Please try again later.');
        return;
      }
      if (!response.ok && response.status !== 422) {
        onFailure('Voice transcription is unavailable. Please try again.');
        return;
      }
      guided = response.headers.get('X-Clitronic-Mode') === 'guided';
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
        type: 'completed',
        id,
        transcript: data.text,
        guided,
      });
    } catch {
      if (current()) onEvent({ type: 'failed', id, guided });
    } finally {
      window.clearTimeout(timeout);
      if (pending === job) pending = undefined;
    }
  }

  const reader = await connectFrames(
    context,
    stream,
    moduleReady,
    signal,
    (frame) => {
      if (!active() || track.muted) return;
      const result = detector.push(frame, playing());
      if (!result) return;
      if (result === 'start') {
        pending?.abort();
        pending = undefined;
        item = 'mic-' + ++sequence;
        onEvent({ type: 'started', id: item });
      } else if (result === 'too-long') {
        onFailure('Please pause between questions. Try a shorter question.');
      } else {
        onEvent({ type: 'stopped', id: item });
        void transcribe(result, item);
      }
    },
    disconnected
  );
  track.addEventListener('mute', checkRoute);
  track.addEventListener('unmute', checkRoute);
  context.addEventListener('statechange', checkRoute);
  checkRoute();
  return {
    ready,
    clear,
    close,
    start: (permission) => {
      clear();
      authorized = permission;
    },
  };
}
