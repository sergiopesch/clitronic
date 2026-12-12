// Sample every 50 ms. Count actual samples rather than elapsed wall time so
// a suspended tab or a delayed callback cannot stand in for speech or a pause.
export const METER_INTERVAL_MS = 50;

export function createPauseDetector() {
  let warmup = 5;
  let voiced = 0;
  let quiet = 0;
  let low = 1;
  let high = 0;
  let heard = false;
  let sent = false;

  return (rms: number) => {
    if (sent || warmup-- > 0) return false;
    if (rms >= 0.018) {
      quiet = 0;
      low = Math.min(low, rms);
      high = Math.max(high, rms);
      // Require at least 500 ms of activity with a changing envelope.
      // A click or a steady hum alone should never arm automatic submission.
      if (++voiced >= 10 && high >= low * 1.35) heard = true;
    } else if (++quiet >= 5) {
      voiced = 0;
      low = 1;
      high = 0;
    }
    sent = heard && quiet >= 24;
    return sent;
  };
}

// Called on the user gesture. The microphone graph never feeds the speakers.
export function openRecordingMeter(signal: AbortSignal) {
  try {
    const context = new AudioContext();
    const close = () => {
      signal.removeEventListener('abort', close);
      if (context.state !== 'closed') void context.close().catch(() => {});
    };
    signal.addEventListener('abort', close, { once: true });
    if (context.state === 'suspended') void context.resume().catch(close);
    return {
      close,
      connect(stream: MediaStream) {
        try {
          const analyser = context.createAnalyser();
          analyser.fftSize = 2048;
          context.createMediaStreamSource(stream).connect(analyser);
          const samples = new Float32Array(analyser.fftSize);
          return () => {
            if (context.state !== 'running') return null;
            analyser.getFloatTimeDomainData(samples);
            let energy = 0;
            for (const sample of samples) energy += sample * sample;
            return Math.sqrt(energy / samples.length);
          };
        } catch {
          close();
          return null;
        }
      },
    };
  } catch {
    return null;
  }
}
