import { demoAudio } from '@/lib/ai/demo-audio';
import {
  OPENAI_SPEECH_PLAYBACK_START_BUFFER_SECONDS,
  OPENAI_SPEECH_PCM_SAMPLE_RATE,
} from '@/lib/ai/openai-config';
import {
  createPcm16LeDecodeState,
  decodePcm16LeChunk,
  hasPendingPcm16LeByte,
} from '@/lib/ai/pcm-stream';

const PCM_PLAYBACK_MIN_LEAD_SECONDS = 0.02;
const STREAM_TIMEOUT_MS = 20_000;

export function safelyCleanup(cleanup: () => void): void {
  try {
    cleanup();
  } catch {
    // Cleanup is best-effort; one browser resource must not block the others.
  }
}

export function readNormalizedLevel(
  analyser: AnalyserNode,
  binBuffer: Uint8Array<ArrayBuffer>
): number {
  analyser.getByteTimeDomainData(binBuffer);
  let sum = 0;
  for (let i = 0; i < binBuffer.length; i++) {
    const normalized = (binBuffer[i] - 128) / 128;
    sum += normalized * normalized;
  }
  const rms = Math.sqrt(sum / binBuffer.length);
  // Gate room noise and compress into a stable 0-1 range.
  return Math.min(1, Math.max(0, (rms - 0.02) / 0.24));
}

// All chunks of an answer share one meter. The speech controller owns its
// lifetime, including interruptions, even when no microphone session exists.
function createSpeechOutput(
  ctx: AudioContext,
  signal: AbortSignal,
  onLevel: (level: number) => void
): AudioNode {
  try {
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    const samples = new Uint8Array(analyser.fftSize);
    analyser.connect(ctx.destination);
    let level = 0;
    const timer = window.setInterval(() => {
      if (signal.aborted) return;
      try {
        level = level * 0.4 + readNormalizedLevel(analyser, samples) * 0.6;
        onLevel(level < 0.015 ? 0 : level);
      } catch {
        window.clearInterval(timer);
        onLevel(0);
      }
    }, 50);
    signal.addEventListener(
      'abort',
      () => {
        window.clearInterval(timer);
        safelyCleanup(() => analyser.disconnect());
      },
      { once: true }
    );
    return analyser;
  } catch {
    // Metering is optional. Preserve audible speech if Web Audio lacks an analyser.
    return ctx.destination;
  }
}

// AudioContext.resume() can remain pending if user activation was lost.
// Cancellation must release its waiter even when the browser never resolves it.
export function abortable<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    task.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

// Use the permission wait to fetch and decode the greeting. The cache belongs
// to one audio context and never contains recorded speech or model answers.
const greetings = new WeakMap<
  AudioContext,
  { path: string; buffer: Promise<AudioBuffer | null> }
>();

async function loadClip(ctx: AudioContext, path: string, signal: AbortSignal) {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error('Voice clip unavailable.');
  return ctx.decodeAudioData(await response.arrayBuffer());
}

export function warmGreeting(ctx: AudioContext, text: string, signal: AbortSignal) {
  const path = demoAudio(text);
  if (path) greetings.set(ctx, { path, buffer: loadClip(ctx, path, signal).catch(() => null) });
}

// Each invocation owns all of its audio resources. Cancelling one turn cannot
// stop a subsequent turn's sources or leave a reader blocked on missing bytes.
export async function playSpeech(
  ctx: AudioContext,
  text: string,
  controller: AbortController,
  onStart: () => void,
  onLevel: (level: number) => void
) {
  const { signal } = controller;
  if (signal.aborted) throw signal.reason;
  const sources = new Set<AudioBufferSourceNode>();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let drained: (() => void) | undefined;
  let watchdog: ReturnType<typeof setTimeout>;
  function arm(timeout: number) {
    clearTimeout(watchdog);
    watchdog = setTimeout(
      () => controller.abort(new DOMException('Speech timed out', 'TimeoutError')),
      timeout
    );
  }
  function clearPlayback() {
    clearTimeout(watchdog);
    if (reader) void reader.cancel().catch(() => {});
    for (const source of sources) {
      source.onended = null;
      safelyCleanup(() => source.stop());
      safelyCleanup(() => source.disconnect());
    }
    sources.clear();
  }
  signal.addEventListener('abort', clearPlayback, { once: true });
  try {
    const isRunning = () => ctx.state === 'running';
    if (!isRunning()) {
      arm(3000);
      await abortable(ctx.resume(), signal);
      if (signal.aborted) throw signal.reason;
      if (!isRunning()) throw new Error('Audio playback is blocked.');
    }
    arm(STREAM_TIMEOUT_MS);
    const clip = demoAudio(text);
    if (clip) {
      const warm = greetings.get(ctx);
      const cached = warm?.path === clip ? await abortable(warm.buffer, signal) : null;
      const buffer = cached ?? (await abortable(loadClip(ctx, clip, signal), signal));
      if (signal.aborted) throw signal.reason;
      const source = ctx.createBufferSource();
      sources.add(source);
      source.buffer = buffer;
      source.connect(createSpeechOutput(ctx, signal, onLevel));
      const ended = new Promise<void>((resolve) => {
        source.onended = () => resolve();
      });
      source.start();
      onStart();
      await abortable(ended, signal);
      return;
    }
    const response = await fetch('/api/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal,
    });
    const sampleRate = Number(response.headers.get('x-audio-sample-rate'));
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (
      signal.aborted ||
      !response.ok ||
      !response.body ||
      type !== 'audio/pcm' ||
      sampleRate !== OPENAI_SPEECH_PCM_SAMPLE_RATE
    ) {
      void response.body?.cancel().catch(() => {});
      throw new Error('Invalid speech response.');
    }

    reader = response.body.getReader();
    const decoder = createPcm16LeDecodeState();
    let scheduledEnd = ctx.currentTime;
    let output: AudioNode | undefined;
    let received = 0;
    while (true) {
      arm(STREAM_TIMEOUT_MS);
      const { done, value } = await reader.read();
      if (signal.aborted) throw signal.reason;
      if (done) break;
      received += value.byteLength;
      if (received > sampleRate * 2 * 120) throw new Error('Speech exceeds two minutes.');
      const samples = decodePcm16LeChunk(value, decoder);
      if (!samples.length) continue;
      const buffer = ctx.createBuffer(1, samples.length, sampleRate);
      buffer.copyToChannel(samples, 0);
      const source = ctx.createBufferSource();
      sources.add(source);
      source.buffer = buffer;
      const first = !output;
      output ??= createSpeechOutput(ctx, signal, onLevel);
      source.connect(output);
      source.onended = () => {
        sources.delete(source);
        safelyCleanup(() => source.disconnect());
        if (!sources.size) drained?.();
      };
      const lead = first
        ? OPENAI_SPEECH_PLAYBACK_START_BUFFER_SECONDS
        : PCM_PLAYBACK_MIN_LEAD_SECONDS;
      const start = Math.max(scheduledEnd, ctx.currentTime + lead);
      source.start(start);
      scheduledEnd = start + buffer.duration;
      if (first) onStart();
    }
    if (!output || hasPendingPcm16LeByte(decoder)) throw new Error('Invalid PCM stream.');
    if (sources.size) {
      // Drain the actual audio clock. A wall-clock estimate alone can cut off
      // the last word if an audio device briefly suspends during playback.
      arm(Math.max(0, scheduledEnd - ctx.currentTime) * 1000 + 3000);
      await abortable(
        new Promise<void>((resolve) => {
          drained = resolve;
        }),
        signal
      );
    }
  } finally {
    controller.abort();
    reader?.releaseLock();
  }
}
