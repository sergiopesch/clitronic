'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { openHttpsInput, type VoiceInput } from './https-input';
import { DemoError } from './useDemoWindow';
import { abortable, playSpeech, readNormalizedLevel, safelyCleanup } from './speech-playback';
import type { StructuredResponse } from '@/lib/ai/response-schema';
import { getCanonicalSpeechText } from '@/lib/ai/voice-presentation';
import { cleanTranscriptLight } from '@/lib/ai/transcript-utils';
import {
  canAcceptVoiceTurnEvent,
  canStartVoiceInputTurn,
  completeVoiceTurn,
  createVoiceStartAttempt,
  createVoiceTeardownSnapshot,
  createVoiceTurnTracker,
  getVoiceMuteAction,
  invalidateVoiceTurn,
  isActiveVoiceStartAttempt,
  isActiveVoiceTurn,
  shouldIgnoreVoiceStartFailure,
  startVoiceTurn,
  type VoiceEvent,
  type VoiceStartAttempt,
} from './voice-realtime-state';

export type VoiceState =
  | 'idle'
  | 'requesting_mic'
  | 'starting_voice'
  | 'listening'
  | 'capturing'
  | 'transcribing'
  | 'processing'
  | 'speaking'
  | 'unavailable'
  | 'error';

type UseVoiceInteractionOptions = {
  onFinalTranscript?: (payload: {
    raw: string;
    cleaned: string;
    guided: boolean;
  }) => StructuredResponse | null | Promise<StructuredResponse | null>;
  onInterrupt?: () => void;
  claim: (signal: AbortSignal) => Promise<void>;
};

const TRANSCRIPT_TIMEOUT_MS = 15_000;

function subscribeToClientSnapshot() {
  return () => {};
}

function getClientSnapshot() {
  return true;
}

function getServerSnapshot() {
  return false;
}

// Retire unfinished items too, so a duplicate speech_started after a mute,
// interruption, or later utterance cannot reclaim the active turn.
function retireTurn(tracker: ReturnType<typeof createVoiceTurnTracker>) {
  if (tracker.activeItemId) completeVoiceTurn(tracker, tracker.activeItemId);
  invalidateVoiceTurn(tracker);
}

// Keep a deadline around response bodies and audio setup as well as
// request headers. The owning attempt aborts its fetches on teardown.
async function startupStep<T>(promise: Promise<T>, signal: AbortSignal, ms: number) {
  let timer: number | undefined;
  try {
    return await abortable(
      Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = window.setTimeout(
            () => reject(new DOMException('Voice setup timed out', 'TimeoutError')),
            ms
          );
        }),
      ]),
      signal
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export function useVoiceInteraction({
  onFinalTranscript,
  onInterrupt,
  claim,
}: UseVoiceInteractionOptions) {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [guided, setGuided] = useState(false);
  const [finalTranscript, setFinalTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [speechWarning, setSpeechWarning] = useState<string | null>(null);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const isMicMutedRef = useRef(false);
  const [inputLevel, setInputLevel] = useState(0);
  const [outputLevel, setOutputLevel] = useState(0);
  const [sessionReady, setSessionReady] = useState(false);

  const inputRef = useRef<VoiceInput | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const speechControllerRef = useRef<AbortController | null>(null);
  const transcriptTimerRef = useRef<number | null>(null);
  const turnTrackerRef = useRef(createVoiceTurnTracker());
  const localTurnRef = useRef(0);
  const audioContextRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const micDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const meterTimerRef = useRef<number | null>(null);
  const smoothedInputRef = useRef(0);
  const startAttemptRef = useRef<VoiceStartAttempt | null>(null);
  const handleVoiceEventRef = useRef<(event: VoiceEvent) => void>(() => {});
  const hasMounted = useSyncExternalStore(
    subscribeToClientSnapshot,
    getClientSnapshot,
    getServerSnapshot
  );

  const isSupported =
    hasMounted &&
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof AudioWorkletNode !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function';

  const getAudioContext = useCallback(() => {
    if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
      audioContextRef.current = new AudioContext();
    }
    return audioContextRef.current;
  }, []);

  // Both live Talk and recorded Send must unlock output synchronously during
  // the click, before requesting permission or waiting for transcription.
  const prepareRecordingPlayback = useCallback(() => {
    if (document.hidden) return;
    safelyCleanup(() => {
      const context = getAudioContext();
      if (context.state !== 'running') void context.resume().catch(() => {});
    });
  }, [getAudioContext]);

  const clearTranscriptTimer = useCallback(() => {
    if (transcriptTimerRef.current !== null) {
      window.clearTimeout(transcriptTimerRef.current);
      transcriptTimerRef.current = null;
    }
  }, []);

  const stopSpeechPlayback = useCallback(() => {
    speechControllerRef.current?.abort();
    speechControllerRef.current = null;
    setOutputLevel(0);
  }, []);

  const finishTurn = useCallback((itemId: string) => {
    if (!isActiveVoiceTurn(turnTrackerRef.current, itemId)) return;
    retireTurn(turnTrackerRef.current);
    setVoiceState(audioTrackRef.current?.enabled ? 'listening' : 'idle');
  }, []);

  const playSpeechForTurn = useCallback(
    async (itemId: string, structured: StructuredResponse): Promise<boolean> => {
      if (!isActiveVoiceTurn(turnTrackerRef.current, itemId)) return false;
      const speechText = getCanonicalSpeechText(structured);
      if (!speechText || structured.intent === 'rate_limit') {
        finishTurn(itemId);
        return false;
      }
      const controller = new AbortController();
      speechControllerRef.current = controller;
      setSpeechWarning(null);
      setVoiceState('processing');
      try {
        await playSpeech(
          getAudioContext(),
          speechText,
          controller,
          () => {
            setVoiceState('speaking');
          },
          setOutputLevel
        );
        return speechControllerRef.current === controller;
      } catch {
        if (
          speechControllerRef.current === controller &&
          isActiveVoiceTurn(turnTrackerRef.current, itemId)
        ) {
          setSpeechWarning('The answer is ready, but speech playback was unavailable.');
        }
        return false;
      } finally {
        if (speechControllerRef.current === controller) {
          stopSpeechPlayback();
          finishTurn(itemId);
        }
      }
    },
    [getAudioContext, stopSpeechPlayback, finishTurn]
  );

  // Replay shares the speech lifecycle but never starts another chat turn,
  // clears the existing card, or touches the microphone.
  const replayAnswer = useCallback(
    async (response: StructuredResponse): Promise<boolean> => {
      const tracker = turnTrackerRef.current;
      if (
        document.hidden ||
        startAttemptRef.current ||
        tracker.activeItemId ||
        response.intent === 'rate_limit'
      )
        return false;
      const itemId = 'replay-' + ++localTurnRef.current;
      if (!startVoiceTurn(tracker, itemId) || !completeVoiceTurn(tracker, itemId)) return false;
      return playSpeechForTurn(itemId, response);
    },
    [playSpeechForTurn]
  );

  const finalizeTurn = useCallback(
    async (itemId: string, transcript: string, guidedOnly = false) => {
      if (!isActiveVoiceTurn(turnTrackerRef.current, itemId)) return;
      const raw = transcript.trim();
      const cleaned = cleanTranscriptLight(raw);
      if (!itemId.startsWith('suggestion-')) setFinalTranscript(cleaned);
      if (!cleaned || !onFinalTranscript) {
        finishTurn(itemId);
        return;
      }

      setVoiceState('processing');
      try {
        const structured = await onFinalTranscript({ raw, cleaned, guided: guidedOnly });
        if (!structured) finishTurn(itemId);
        else return await playSpeechForTurn(itemId, structured);
      } catch {
        if (!isActiveVoiceTurn(turnTrackerRef.current, itemId)) return;
        finishTurn(itemId);
        setError('Could not process voice input.');
      }
    },
    [finishTurn, onFinalTranscript, playSpeechForTurn]
  );

  const clearInputBuffer = useCallback(() => inputRef.current?.clear(), []);

  const setIsMuted = useCallback<Dispatch<SetStateAction<boolean>>>(
    (nextValue) => {
      const previousValue = isMicMutedRef.current;
      const nextMuted =
        typeof nextValue === 'function'
          ? (nextValue as (value: boolean) => boolean)(previousValue)
          : nextValue;
      if (nextMuted === previousValue) return;

      isMicMutedRef.current = nextMuted;
      setIsMicMuted(nextMuted);

      const track = audioTrackRef.current;
      if (nextMuted) {
        if (track) track.enabled = false;
        clearInputBuffer();
        smoothedInputRef.current = 0;
        setInputLevel(0);

        // The mute button owns microphone input only. Discard an unfinished
        // utterance, but let an already-processing answer and local TTS finish.
        const muteAction = getVoiceMuteAction(voiceState);
        const tracker = turnTrackerRef.current;
        if (canAcceptVoiceTurnEvent(tracker, tracker.activeItemId ?? undefined)) {
          clearTranscriptTimer();
          retireTurn(tracker);
          setFinalTranscript('');
          setVoiceState('idle');
        } else if (muteAction === 'go-idle') {
          setVoiceState('idle');
        }
      } else if (track?.readyState === 'live' && inputRef.current) {
        clearInputBuffer();
        track.enabled = true;
        setVoiceState((prev) => (prev === 'idle' || prev === 'error' ? 'listening' : prev));
      }
    },
    [clearTranscriptTimer, clearInputBuffer, voiceState]
  );

  const stopSpeaking = useCallback(() => {
    const tracker = turnTrackerRef.current;
    // Only completed input can own an answer. A stale Stop click during a new
    // utterance must leave that utterance and its transcript untouched.
    if (!tracker.activeItemId || !tracker.completedItemIds.has(tracker.activeItemId)) return;
    stopSpeechPlayback();
    finishTurn(tracker.activeItemId);
  }, [finishTurn, stopSpeechPlayback]);

  const beginTurn = useCallback(
    (itemId: string | undefined) => {
      const tracker = turnTrackerRef.current;
      if (!itemId || itemId === tracker.activeItemId || tracker.completedItemIds.has(itemId))
        return false;
      clearTranscriptTimer();
      retireTurn(tracker);
      if (!startVoiceTurn(tracker, itemId)) return false;
      stopSpeechPlayback();
      setFinalTranscript('');
      setError(null);
      setSpeechWarning(null);
      onInterrupt?.();
      return true;
    },
    [clearTranscriptTimer, onInterrupt, stopSpeechPlayback]
  );

  // Tapping a visible LED command interrupts the current turn exactly once.
  // Discard any partial mic audio and restrict the command to the local build.
  const runSuggestion = useCallback(
    (text: string) => {
      if (document.hidden || !inputRef.current?.ready() || startAttemptRef.current) return;
      prepareRecordingPlayback();
      clearInputBuffer();
      const id = 'suggestion-' + ++localTurnRef.current;
      if (beginTurn(id) && completeVoiceTurn(turnTrackerRef.current, id)) {
        void finalizeTurn(id, text, true);
      }
    },
    [beginTurn, clearInputBuffer, finalizeTurn, prepareRecordingPlayback]
  );

  const submitRecording = useCallback(
    (text: string) => {
      if (document.hidden || audioTrackRef.current || startAttemptRef.current) return;
      if (!text.trim() || text.length > 2000) return;
      const itemId = `recording-${++localTurnRef.current}`;
      if (!beginTurn(itemId) || !completeVoiceTurn(turnTrackerRef.current, itemId)) return;
      return finalizeTurn(itemId, text);
    },
    [beginTurn, finalizeTurn]
  );

  const handleVoiceEvent = useCallback(
    (event: VoiceEvent) => {
      if (!event?.type) return;
      if (event.type === 'started') {
        if (
          !canStartVoiceInputTurn(isMicMutedRef.current, Boolean(audioTrackRef.current?.enabled))
        ) {
          return;
        }
        if (!beginTurn(event.id)) return;
        if (audioTrackRef.current?.enabled) {
          setVoiceState('capturing');
        }
        return;
      }

      if (event.type === 'stopped') {
        if (!canAcceptVoiceTurnEvent(turnTrackerRef.current, event.id)) return;
        const itemId = event.id;
        if (itemId && audioTrackRef.current?.enabled && transcriptTimerRef.current === null) {
          setVoiceState('transcribing');
          transcriptTimerRef.current = window.setTimeout(() => {
            transcriptTimerRef.current = null;
            if (!completeVoiceTurn(turnTrackerRef.current, itemId)) return;
            setError('Transcription timed out. Please try again.');
            finishTurn(itemId);
          }, TRANSCRIPT_TIMEOUT_MS);
        }
        return;
      }

      if (!event.id || !completeVoiceTurn(turnTrackerRef.current, event.id)) return;
      clearTranscriptTimer();
      setGuided(!!event.guided);
      if (event.type === 'failed')
        setError(
          event.guided
            ? 'Try saying or tapping one of the LED commands below.'
            : 'I could not transcribe that turn. Please try again.'
        );
      void finalizeTurn(event.id, event.type === 'completed' ? event.transcript : '', event.guided);
    },
    [beginTurn, clearTranscriptTimer, finalizeTurn, finishTurn]
  );

  useEffect(() => {
    handleVoiceEventRef.current = handleVoiceEvent;
  }, [handleVoiceEvent]);

  const startMeterLoop = useCallback(() => {
    if (meterTimerRef.current !== null) return;
    meterTimerRef.current = window.setInterval(() => {
      const micAnalyser = micAnalyserRef.current;
      const micData = micDataRef.current;
      const micTrackEnabled = Boolean(audioTrackRef.current?.enabled);

      const rawInput =
        micAnalyser && micData && micTrackEnabled ? readNormalizedLevel(micAnalyser, micData) : 0;

      smoothedInputRef.current = smoothedInputRef.current * 0.65 + rawInput * 0.35;

      const nextInput = smoothedInputRef.current < 0.015 ? 0 : smoothedInputRef.current;

      setInputLevel((prev) => (Math.abs(prev - nextInput) > 0.012 ? nextInput : prev));
    }, 66);
  }, []);

  const stopMeterLoop = useCallback(() => {
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
  }, []);

  const attachMicAnalyser = useCallback(
    (stream: MediaStream) => {
      // Missing Web Audio metering should not force a working microphone into fallback.
      safelyCleanup(() => {
        const ctx = getAudioContext();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);
        micAnalyserRef.current = analyser;
        micDataRef.current = new Uint8Array(analyser.fftSize);
        startMeterLoop();
      });
    },
    [getAudioContext, startMeterLoop]
  );

  const releaseMicrophone = useCallback(() => {
    startAttemptRef.current?.controller.abort();
    startAttemptRef.current = null;
    clearTranscriptTimer();
    stopMeterLoop();
    stopSpeechPlayback();
    retireTurn(turnTrackerRef.current);

    inputRef.current?.close();
    inputRef.current = null;

    streamRef.current?.getTracks().forEach((track) => {
      track.onended = null;
      safelyCleanup(() => track.stop());
    });
    streamRef.current = null;
    audioTrackRef.current = null;
    isMicMutedRef.current = false;
    setIsMicMuted(false);

    safelyCleanup(() => micAnalyserRef.current?.disconnect());
    micAnalyserRef.current = null;
    micDataRef.current = null;

    if (audioContextRef.current) {
      const ctx = audioContextRef.current;
      safelyCleanup(() => void ctx.close().catch(() => {}));
      audioContextRef.current = null;
    }

    smoothedInputRef.current = 0;
    const clearedState = createVoiceTeardownSnapshot();
    setInputLevel(clearedState.inputLevel);
    setOutputLevel(clearedState.outputLevel);
    setGuided(false);
    setFinalTranscript(clearedState.finalTranscript);
    setSessionReady(clearedState.sessionReady);

    setSpeechWarning(null);
  }, [clearTranscriptTimer, stopMeterLoop, stopSpeechPlayback]);

  const failTransport = useCallback(
    (message: string) => {
      onInterrupt?.();
      releaseMicrophone();
      setVoiceState('error');
      setError(message);
    },
    [onInterrupt, releaseMicrophone]
  );

  const openMicrophone = useCallback(
    async (attempt: VoiceStartAttempt) => {
      const isCurrent = () => isActiveVoiceStartAttempt(startAttemptRef.current, attempt);
      const { signal } = attempt.controller;
      setVoiceState('requesting_mic');
      setError(null);
      setSpeechWarning(null);
      setSessionReady(false);
      const microphone = navigator.mediaDevices
        .getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        })
        .then((stream) => {
          // getUserMedia cannot itself be aborted. A late permission grant
          // must release the stream even when the caller has already returned.
          if (!isCurrent()) {
            stream.getTracks().forEach((track) => safelyCleanup(() => track.stop()));
            return null;
          }
          streamRef.current = stream;
          return stream;
        });
      const stream = await startupStep(microphone, signal, 18_000);
      if (!stream || !isCurrent()) return false;
      const track = stream.getAudioTracks()[0] ?? null;
      if (!track || track.readyState === 'ended') throw new Error('No audio track available.');
      track.enabled = false;
      audioTrackRef.current = track;
      track.onended = () => {
        if (audioTrackRef.current !== track) return;
        failTransport('Microphone disconnected. Please reconnect it and try again.');
      };
      attachMicAnalyser(stream);
      setVoiceState('starting_voice');
      const onEvent = (event: VoiceEvent) => handleVoiceEventRef.current(event);

      const input = await startupStep(
        openHttpsInput(
          stream,
          getAudioContext(),
          signal,
          onEvent,
          failTransport,
          () => !!speechControllerRef.current
        ),
        signal,
        5000
      );
      if (!isCurrent()) {
        input.close();
        return false;
      }
      inputRef.current = input;
      // Wait until permission and the audio processor are ready before
      // spending any of the visitor's minute.
      await startupStep(claim(signal), signal, 7000);
      return isCurrent();
    },
    [attachMicAnalyser, claim, failTransport, getAudioContext]
  );

  const startCapture = useCallback(
    async (greeting: string) => {
      if (document.hidden || startAttemptRef.current) return;
      if (!isSupported) {
        setVoiceState(
          typeof navigator.mediaDevices?.getUserMedia === 'function' ? 'error' : 'unavailable'
        );
        setError(
          !window.isSecureContext
            ? 'Open Clitronic over HTTPS to use the microphone.'
            : 'This browser can’t start live audio. Try a recording or the example.'
        );
        return;
      }

      const reuse = inputRef.current?.ready();
      if (!reuse && (inputRef.current || streamRef.current)) releaseMicrophone();
      stopSpeechPlayback();
      clearTranscriptTimer();
      retireTurn(turnTrackerRef.current);
      prepareRecordingPlayback();
      const attempt = createVoiceStartAttempt();
      startAttemptRef.current = attempt;

      try {
        const connected = reuse || (await openMicrophone(attempt));
        if (!isActiveVoiceStartAttempt(startAttemptRef.current, attempt)) return;
        if (!connected) throw new Error('Failed to start microphone.');
        const track = audioTrackRef.current;
        if (!track) throw new Error('Audio track unavailable.');
        setSessionReady(true);
        setFinalTranscript('');
        setError(null);
        setSpeechWarning(null);
        smoothedInputRef.current = 0;
        setInputLevel(0);
        setOutputLevel(0);
        clearInputBuffer();
        const shouldRemainMuted = isMicMutedRef.current;
        track.enabled = !shouldRemainMuted;
        setVoiceState(shouldRemainMuted ? 'idle' : 'listening');
        if (!shouldRemainMuted && greeting) {
          const id = 'welcome-' + ++localTurnRef.current;
          if (
            startVoiceTurn(turnTrackerRef.current, id) &&
            completeVoiceTurn(turnTrackerRef.current, id)
          )
            void playSpeechForTurn(id, {
              intent: 'welcome',
              mode: 'text',
              ui: null,
              text: greeting,
              behavior: null,
              voice: { spokenSummary: greeting },
            });
        }
      } catch (error) {
        if (shouldIgnoreVoiceStartFailure(startAttemptRef.current, attempt)) return;
        releaseMicrophone();
        const name = error instanceof Error ? error.name : '';
        setVoiceState(
          error instanceof DemoError || name === 'NotAllowedError' || name === 'NotFoundError'
            ? 'unavailable'
            : 'error'
        );
        if (error instanceof DemoError) {
          setError(error.message);
        } else if (name === 'NotAllowedError') {
          setError('Allow microphone access in your browser settings, then try again.');
        } else if (name === 'NotFoundError') {
          setError('No microphone found. Connect a microphone and try again.');
        } else {
          setError(
            name === 'TimeoutError'
              ? 'Voice setup timed out. Check microphone access and try again.'
              : 'Could not start live audio. Try a recording or the example.'
          );
        }
      } finally {
        if (startAttemptRef.current === attempt) {
          startAttemptRef.current = null;
        }
      }
    },
    [
      openMicrophone,
      playSpeechForTurn,
      stopSpeechPlayback,
      clearTranscriptTimer,
      prepareRecordingPlayback,
      isSupported,
      clearInputBuffer,
      releaseMicrophone,
    ]
  );

  const stopCapture = useCallback(() => {
    releaseMicrophone();
    setError(null);
    setVoiceState('idle');
  }, [releaseMicrophone]);

  useEffect(() => {
    const stopForPrivacy = () => stopCapture();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') stopForPrivacy();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', stopForPrivacy);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', stopForPrivacy);
      releaseMicrophone();
    };
  }, [stopCapture, releaseMicrophone]);

  return {
    guided,
    sessionReady,
    voiceState,
    isMuted: isMicMuted,
    setIsMuted,
    finalTranscript,
    error,
    speechWarning,
    inputLevel,
    outputLevel,
    replayAnswer,
    prepareRecordingPlayback,
    submitRecording,
    runSuggestion,
    startCapture,
    cancelCapture: stopCapture,
    stopSpeaking,
  };
}
