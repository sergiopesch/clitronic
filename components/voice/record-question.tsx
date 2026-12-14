'use client';

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { ArrowUp, LoaderCircle, Mic, Square, X } from 'lucide-react';
import { VoiceOrb } from './voice-orb';
import { DemoError } from '@/hooks/useDemoWindow';
import { MAX_RECORDING_BYTES } from '@/lib/ai/recording';
import {
  createPauseDetector,
  METER_INTERVAL_MS,
  openRecordingMeter,
} from '@/lib/ai/recording-meter';

const seconds = 30;
function recordingFormat() {
  if (
    typeof MediaRecorder === 'undefined' ||
    !MediaRecorder.isTypeSupported ||
    !navigator.mediaDevices?.getUserMedia
  )
    return;
  return ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/wav'].find((type) =>
    MediaRecorder.isTypeSupported(type)
  );
}

const subscribe = () => () => {};

type Props = {
  message: string | null;
  onText: (text: string, keepListening: boolean) => void;
  resume: boolean;
  onRetry: () => void;
  claim: (signal: AbortSignal) => Promise<void>;
  onSend?: () => void;
};

export function RecordQuestion({ message, onText, onRetry, onSend, resume, claim }: Props) {
  const [keepListening, setKeepListening] = useState(resume);
  const [stage, setStage] = useState<'idle' | 'opening' | 'recording' | 'ready' | 'sending'>(
    'idle'
  );
  const [remaining, setRemaining] = useState(seconds);
  const [level, setLevel] = useState(0);
  const [automatic, setAutomatic] = useState(false);
  const [error, setError] = useState('');
  const currentRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const clipRef = useRef<Blob | null>(null);
  const mimeType = useSyncExternalStore(subscribe, recordingFormat, () => null);
  const canAutoSend = !!mimeType && typeof AudioContext !== 'undefined';

  const release = useCallback(() => {
    currentRef.current?.abort();
    currentRef.current = null;
    recorderRef.current = null;
    clipRef.current = null;
  }, []);
  const clear = useCallback(() => {
    release();
    setLevel(0);
    setError('');
    setKeepListening(false);
    setStage('idle');
  }, [release]);
  useEffect(() => {
    const onHidden = () => {
      if (document.hidden) clear();
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', clear);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', clear);
      release();
    };
  }, [clear, release]);

  // A fresh recorder mounts only after the previous response has finished.
  // Leave a quiet gap so the end of the answer cannot trigger the next turn.
  const resumeAfterAnswer = useEffectEvent(() => {
    if (!document.hidden && !currentRef.current && keepListening && canAutoSend) void start(true);
  });
  useEffect(() => {
    if (!resume) return;
    const timer = window.setTimeout(resumeAfterAnswer, 550);
    return () => window.clearTimeout(timer);
  }, [resume]);

  function finish() {
    const recorder = recorderRef.current;
    if (recorder?.state === 'recording') recorder.stop();
  }

  async function start(handsFree = false) {
    if (!mimeType || currentRef.current) return;
    const job = new AbortController();
    currentRef.current = job;
    setError('');
    setStage('opening');
    const meter = openRecordingMeter(job.signal);
    const openingTimeout = window.setTimeout(() => {
      clear();
      setError('Microphone access timed out. Check permissions and try again.');
    }, 15000);
    job.signal.addEventListener('abort', () => window.clearTimeout(openingTimeout), { once: true });
    try {
      if (handsFree) onSend?.();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      const stopTracks = () => stream.getTracks().forEach((track) => track.stop());
      if (job.signal.aborted || document.hidden) {
        stopTracks();
        if (!job.signal.aborted) clear();
        return;
      }
      job.signal.addEventListener('abort', stopTracks, { once: true });
      await claim(job.signal);
      window.clearTimeout(openingTimeout);
      if (job.signal.aborted || document.hidden) {
        stopTracks();
        return;
      }
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
      recorderRef.current = recorder;
      const sample = meter?.connect(stream);
      const pause = handsFree && sample ? createPauseDetector() : null;
      let sendAfterStop = false;
      setAutomatic(Boolean(pause));
      const buffers: Blob[] = [];
      const started = performance.now();
      const ticker = window.setInterval(() => {
        if (recorder.state !== 'recording' || job.signal.aborted) return;
        const elapsed = performance.now() - started;
        setRemaining(Math.max(0, seconds - Math.floor(elapsed / 1000)));
        const rms = sample?.();
        if (rms == null) {
          setLevel(0);
          return;
        }
        setLevel(Math.min(1, rms * 6));
        if (pause?.(rms) && !document.hidden && elapsed < seconds * 1000) {
          sendAfterStop = true;
          recorder.stop();
        }
      }, METER_INTERVAL_MS);
      const timeout = window.setTimeout(finish, seconds * 1000);
      const cleanup = () => {
        window.clearInterval(ticker);
        window.clearTimeout(timeout);
        if (recorder.state !== 'inactive') recorder.stop();
        stopTracks();
        if (!job.signal.aborted) meter?.close();
      };
      job.signal.addEventListener('abort', cleanup, { once: true });
      recorder.ondataavailable = ({ data }) => {
        if (!job.signal.aborted && data.size) buffers.push(data);
      };
      const interrupted = () => {
        if (job.signal.aborted) return;
        clear();
        setError('Recording was interrupted. Check your microphone and try again.');
      };
      recorder.onerror = interrupted;
      const track = stream.getAudioTracks()[0];
      track?.addEventListener('ended', interrupted, { once: true, signal: job.signal });
      if (handsFree)
        track?.addEventListener('mute', interrupted, { once: true, signal: job.signal });
      recorder.onstop = () => {
        job.signal.removeEventListener('abort', cleanup);
        cleanup();
        if (job.signal.aborted) return;
        setLevel(0);
        if (document.hidden) {
          clear();
          return;
        }
        const clip = new Blob(buffers, { type: mimeType });
        if (!clip.size || clip.size > MAX_RECORDING_BYTES) {
          clear();
          setError('Could not read this clip. Try another short recording.');
          return;
        }
        clipRef.current = clip;
        // Only a detected pause may initiate an upload. Stop and timeout
        // always leave the user in control, even in hands-free mode.
        if (sendAfterStop) void transcribe(true);
        else {
          setKeepListening(false);
          setStage('ready');
        }
      };
      recorder.start();
      setRemaining(seconds);
      setStage('recording');
    } catch (err) {
      if (job.signal.aborted) return;
      clear();
      setError(
        err instanceof DemoError
          ? err.message
          : err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Allow microphone access in your browser settings, then try again.'
            : 'Could not start recording. Check your microphone and try again.'
      );
    }
  }

  async function transcribe(autoSend = false) {
    const job = currentRef.current;
    if (!job || !clipRef.current || document.hidden) return;
    if (!autoSend) onSend?.();
    setStage('sending');
    setError('');
    const timeout = window.setTimeout(() => {
      if (job.signal.aborted) return;
      clear();
      setError('Transcription timed out. Please record again.');
    }, 30000);
    try {
      const result = await fetch('/api/transcribe', {
        method: 'POST',
        body: clipRef.current,
        signal: job.signal,
      });
      const data: unknown = await result.json();
      if (job.signal.aborted) return;
      if (
        result.ok &&
        data &&
        typeof data === 'object' &&
        'text' in data &&
        typeof data.text === 'string' &&
        data.text.trim() &&
        data.text.length <= 2000
      ) {
        clear();
        onText(data.text.trim(), autoSend && keepListening);
        return;
      }
      if (result.status === 429) setError('Recording limit reached. Please try again later.');
      else if (result.status >= 500) setError('Transcription unavailable. Try again later.');
      else setError('Could not hear a clear question. Discard this recording and try again.');
    } catch {
      if (job.signal.aborted) return;
      setError('Could not transcribe the clip. Check your connection and try again.');
    } finally {
      window.clearTimeout(timeout);
    }
    setKeepListening(false);
    setStage('ready');
  }

  if (mimeType === null) return null;

  function handleClick() {
    if (stage === 'idle' && resume && keepListening) clear();
    else if (stage === 'idle') void start();
    else if (stage === 'recording') finish();
    else if (stage === 'ready') void transcribe();
    else clear();
  }

  const resuming = stage === 'idle' && resume && keepListening && canAutoSend;
  const control = {
    idle: resuming
      ? { label: 'Cancel', icon: <Square fill="currentColor" /> }
      : { label: 'Record a question', icon: <Mic /> },
    opening: { label: 'Cancel', icon: <LoaderCircle className="animate-spin" /> },
    recording: { label: 'Stop recording', icon: <Square fill="currentColor" /> },
    ready: { label: 'Send recording', icon: <ArrowUp /> },
    sending: { label: 'Cancel', icon: <LoaderCircle className="animate-spin" /> },
  }[stage];
  const hint = {
    idle: resuming
      ? 'Listening resumes shortly…'
      : 'Record up to 30 seconds, then send or discard.',
    opening: 'Waiting for microphone access…',
    recording: automatic
      ? `${keepListening ? 'Hands-free · ' : ''}Pause to send · ${remaining} s left`
      : `Recording · ${remaining} s left`,
    ready: 'Send your recording to OpenAI to transcribe your question and hear the answer.',
    sending: 'Transcribing…',
  }[stage];

  return (
    <>
      {mimeType && (
        <VoiceOrb
          label={control.label}
          onClick={handleClick}
          active={stage === 'recording'}
          level={level}
        >
          {control.icon}
        </VoiceOrb>
      )}
      <div className="flex max-w-sm flex-col items-center gap-2 text-center text-sm text-balance">
        {stage === 'idle' && message && !error && (
          <p role="alert" className="text-cyan-100">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="text-error">
            {error}
          </p>
        )}
        <p role="status" className="text-text-secondary leading-relaxed">
          {mimeType
            ? hint
            : 'Use HTTPS and a browser with microphone support to record a question.'}
        </p>
        {stage === 'idle' && !resuming ? (
          <>
            {canAutoSend && (
              <>
                <p id="automatic-recording" className="text-text-secondary">
                  {keepListening
                    ? 'Hands-free sends each clip to OpenAI when you pause and reopens the mic after each reply. Close to end.'
                    : 'Hands-free records one question and sends it to OpenAI when you pause.'}
                </p>
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-cyan-100">
                  <input
                    type="checkbox"
                    className="size-4 accent-cyan-300"
                    checked={keepListening}
                    onChange={(e) => setKeepListening(e.target.checked)}
                  />
                  Keep listening after replies
                </label>
              </>
            )}
            <div className="flex flex-wrap items-center justify-center gap-4">
              {canAutoSend && (
                <button
                  type="button"
                  aria-describedby="automatic-recording"
                  onClick={() => void start(true)}
                  className="min-h-11 rounded-full border border-cyan-300/30 bg-cyan-300/5 px-4 font-medium text-cyan-200 hover:bg-cyan-300/10"
                >
                  Hands-free
                </button>
              )}
              <button
                type="button"
                onClick={onRetry}
                className="min-h-11 text-cyan-300 hover:underline"
              >
                Retry live voice
              </button>
            </div>
          </>
        ) : (
          (stage === 'ready' || stage === 'recording') && (
            <button type="button" className="voice-action" onClick={clear}>
              <X /> Discard
            </button>
          )
        )}
      </div>
    </>
  );
}
