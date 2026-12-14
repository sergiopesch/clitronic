import { safelyCleanup } from './speech-playback';

// Allow up to twelve 40 ms frames for startup. Slow module
// downloads and stalled processors share one budget, not two timeouts.
const STARTUP_BUDGET_MS = 480;

type Reader = { clear: () => void; close: () => void };

// Begin loading during the native permission sheet. No microphone samples or
// provider requests are involved. A blocked module can use the same PCM path.
export async function prepareFrames(context: AudioContext) {
  try {
    if (!context.audioWorklet || typeof AudioWorkletNode !== 'function') return false;
    await context.audioWorklet.addModule('/voice-frames.js');
    return true;
  } catch {
    return false;
  }
}

function compatibilityReader(context: AudioContext, send: (frame: Int16Array) => void) {
  const node = context.createScriptProcessor(2048, 1, 1);
  let frame = new Int16Array(Math.round(context.sampleRate * 0.04));
  let offset = 0;
  node.onaudioprocess = ({ inputBuffer }) => {
    const channel = inputBuffer.getChannelData(0);
    for (let i = 0; i < channel.length; i++) {
      frame[offset++] = Math.round(Math.max(-1, Math.min(1, channel[i])) * 32767);
      if (offset === frame.length) {
        send(frame);
        frame = new Int16Array(frame.length);
        offset = 0;
      }
    }
  };
  return {
    node,
    clear: () => {
      offset = 0;
    },
    close: () => {
      node.onaudioprocess = null;
    },
  };
}

function workletReader(
  context: AudioContext,
  send: (frame: Int16Array) => void,
  failed: () => void
) {
  const node = new AudioWorkletNode(context, 'voice-frames', {
    channelCount: 1,
    channelCountMode: 'explicit',
  });
  let generation = 0;
  node.port.onmessage = ({ data }) => {
    if (data.generation === generation) send(data.frame);
  };
  node.onprocessorerror = failed;
  return {
    node,
    clear: () => node.port.postMessage(++generation),
    close: () => {
      node.port.onmessage = node.onprocessorerror = null;
      node.port.close();
    },
  };
}

// WebKit can leave an unconnected input graph idle. Both processors write
// silence to their output. A zero-gain sink also prevents any mic monitoring.
export function connectFrames(
  context: AudioContext,
  stream: MediaStream,
  moduleReady: Promise<boolean>,
  signal: AbortSignal,
  onFrame: (frame: Int16Array) => void,
  onFailure: () => void
) {
  return new Promise<Reader>((resolve, reject) => {
    const source = context.createMediaStreamSource(stream);
    const sink = context.createGain();
    sink.gain.value = 0;
    sink.connect(context.destination);
    let reader: (Reader & { node: AudioNode }) | undefined;
    let timer: number;
    let closed = false;
    let fallback = false;
    let started = false;

    function disconnect() {
      safelyCleanup(() => source.disconnect());
      safelyCleanup(() => reader?.node.disconnect());
      safelyCleanup(() => reader?.close());
      reader = undefined;
    }

    function close() {
      if (closed) return;
      closed = true;
      window.clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      disconnect();
      safelyCleanup(() => sink.disconnect());
    }

    function abort() {
      close();
      reject(signal.reason);
    }

    function fail() {
      if (closed) return;
      close();
      if (started) onFailure();
      else reject(new Error('No microphone frames.'));
    }

    function receive(frame: Int16Array) {
      if (closed) return;
      if (!started) {
        started = true;
        window.clearTimeout(timer);
        resolve({ close, clear: () => reader?.clear() });
      }
      onFrame(frame);
    }

    function connect(compatibility: boolean) {
      if (closed || fallback) return;
      disconnect();
      fallback = compatibility;
      try {
        reader = compatibility
          ? compatibilityReader(context, receive)
          : workletReader(context, receive, () => (started ? fail() : connect(true)));
        reader.node.connect(sink);
        source.connect(reader.node);
        if (compatibility) {
          window.clearTimeout(timer);
          timer = window.setTimeout(fail, 1500);
        }
      } catch {
        if (compatibility) fail();
        else connect(true);
      }
    }

    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    if (typeof context.createScriptProcessor === 'function') {
      timer = window.setTimeout(() => connect(true), STARTUP_BUDGET_MS);
    }
    void moduleReady.then((ok) => connect(!ok));
  });
}
