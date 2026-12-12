'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import {
  OPENAI_REALTIME_DATA_CHANNEL_TIMEOUT_MS,
  OPENAI_REALTIME_SDP_TIMEOUT_MS,
  OPENAI_REALTIME_SDP_URL,
  OPENAI_REALTIME_SESSION_TIMEOUT_MS,
} from '@/lib/ai/openai-config';
import { abortable, playSpeech, readNormalizedLevel, safelyCleanup } from './speech-playback';
import type { StructuredResponse } from '@/lib/ai/response-schema';
import { getCanonicalSpeechText } from '@/lib/ai/voice-presentation';
import { cleanTranscriptLight } from '@/lib/ai/transcript-utils';
import {
  canAcceptVoiceTurnEvent,
  canReuseRealtimeConnection,
  canStartVoiceInputTurn,
  completeVoiceTurn,
  createVoiceStartAttempt,
  createVoiceTeardownSnapshot,
  createVoiceTurnTracker,
  decodeRealtimeVoiceEvent,
  decodeRealtimeSessionSecret,
  getVoiceMuteAction,
  invalidateVoiceTurn,
  isActiveVoiceStartAttempt,
  isActiveVoiceTurn,
  resolveCompletedVoiceTranscript,
  shouldIgnoreVoiceStartFailure,
  startVoiceTurn,
  trySendRealtimeEvent,
  type RealtimeVoiceEvent,
  type VoiceStartAttempt,
} from './voice-realtime-state';

export type VoiceState =
  | 'idle'
  | 'requesting_mic'
  | 'connecting_realtime'
  | 'listening'
  | 'capturing'
  | 'transcribing'
  | 'processing'
  | 'speaking'
  | 'error';

type UseVoiceInteractionOptions = {
  onFinalTranscript?: (payload: {
    raw: string;
    cleaned: string;
  }) => StructuredResponse | null | Promise<StructuredResponse | null>;
  onInterrupt?: () => void;
};

const USER_TRANSCRIPT_DELTA_EVENTS = new Set([
  'conversation.item.input_audio_transcription.delta',
  'conversation.item.input_audio_transcript.delta',
  'input_audio_transcription.delta',
]);

const USER_TRANSCRIPT_DONE_EVENTS = new Set([
  'conversation.item.input_audio_transcription.completed',
  'conversation.item.input_audio_transcript.completed',
  'input_audio_transcription.completed',
]);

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

// Keep a deadline around response bodies and WebRTC promises as well as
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

async function postVoiceData(url: string, init: RequestInit) {
  const response = await fetch(url, { ...init, method: 'POST' });
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw new Error('Voice request failed');
  }
  return response.text();
}

export function useVoiceInteraction({
  onFinalTranscript,
  onInterrupt,
}: UseVoiceInteractionOptions = {}) {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [partialTranscript, setPartialTranscript] = useState('');
  const [finalTranscript, setFinalTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [speechWarning, setSpeechWarning] = useState<string | null>(null);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const isMicMutedRef = useRef(false);
  const [inputLevel, setInputLevel] = useState(0);
  const [outputLevel, setOutputLevel] = useState(0);
  const [sessionReady, setSessionReady] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const speechControllerRef = useRef<AbortController | null>(null);
  const transcriptTimerRef = useRef<number | null>(null);
  const turnTrackerRef = useRef(createVoiceTurnTracker());
  const localTurnRef = useRef(0);
  const finalBufferRef = useRef('');
  const audioContextRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const micDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const meterTimerRef = useRef<number | null>(null);
  const disconnectTimerRef = useRef<number | null>(null);
  const smoothedInputRef = useRef(0);
  const startAttemptRef = useRef<VoiceStartAttempt | null>(null);
  const handleRealtimeEventRef = useRef<(event: RealtimeVoiceEvent) => void>(() => {});
  const hasMounted = useSyncExternalStore(
    subscribeToClientSnapshot,
    getClientSnapshot,
    getServerSnapshot
  );

  const isSupported =
    hasMounted &&
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof RTCPeerConnection !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);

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
    async (itemId: string, transcript: string) => {
      if (!isActiveVoiceTurn(turnTrackerRef.current, itemId)) return;
      const raw = transcript.trim();
      const cleaned = cleanTranscriptLight(raw);
      finalBufferRef.current = '';
      setPartialTranscript('');
      setFinalTranscript(cleaned);
      if (!cleaned || !onFinalTranscript) {
        finishTurn(itemId);
        return;
      }

      setVoiceState('processing');
      try {
        const structured = await onFinalTranscript({ raw, cleaned });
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

  const clearInputBuffer = useCallback(
    () => trySendRealtimeEvent(dataChannelRef.current, { type: 'input_audio_buffer.clear' }),
    []
  );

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
          finalBufferRef.current = '';
          setPartialTranscript('');
          setFinalTranscript('');
          setVoiceState('idle');
        } else if (muteAction === 'go-idle') {
          setVoiceState('idle');
        }
      } else if (
        track &&
        canReuseRealtimeConnection(
          pcRef.current?.connectionState,
          dataChannelRef.current?.readyState,
          track.readyState
        )
      ) {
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
      finalBufferRef.current = '';
      setPartialTranscript('');
      setFinalTranscript('');
      setError(null);
      setSpeechWarning(null);
      onInterrupt?.();
      return true;
    },
    [clearTranscriptTimer, onInterrupt, stopSpeechPlayback]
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

  const handleRealtimeEvent = useCallback(
    (event: RealtimeVoiceEvent) => {
      if (!event?.type) return;
      if (event.type === 'error') {
        // A Realtime event error belongs to the transcription transport. Local
        // TTS playback has separate ownership and must not be stopped or visually
        // marked idle by an unrelated, recoverable transport event. Fatal
        // transport failures are handled by the peer/data-channel callbacks.
        return;
      }

      if (event.type === 'input_audio_buffer.speech_started') {
        if (
          !canStartVoiceInputTurn(isMicMutedRef.current, Boolean(audioTrackRef.current?.enabled))
        ) {
          return;
        }
        if (!beginTurn(event.item_id)) return;
        if (audioTrackRef.current?.enabled) {
          setVoiceState('capturing');
        }
        return;
      }

      if (event.type === 'input_audio_buffer.speech_stopped') {
        if (!canAcceptVoiceTurnEvent(turnTrackerRef.current, event.item_id)) return;
        const itemId = event.item_id;
        if (itemId && audioTrackRef.current?.enabled && transcriptTimerRef.current === null) {
          setVoiceState('transcribing');
          transcriptTimerRef.current = window.setTimeout(() => {
            transcriptTimerRef.current = null;
            if (!completeVoiceTurn(turnTrackerRef.current, itemId)) return;
            finalBufferRef.current = '';
            setPartialTranscript('');
            setError('Transcription timed out. Please try again.');
            finishTurn(itemId);
          }, TRANSCRIPT_TIMEOUT_MS);
        }
        return;
      }

      if (USER_TRANSCRIPT_DELTA_EVENTS.has(event.type)) {
        if (!canAcceptVoiceTurnEvent(turnTrackerRef.current, event.item_id)) return;
        const delta = event.delta || event.text || '';
        if (delta) {
          finalBufferRef.current += delta;
          setPartialTranscript(finalBufferRef.current);
        }
        return;
      }

      const failed = event.type === 'conversation.item.input_audio_transcription.failed';
      if (!failed && !USER_TRANSCRIPT_DONE_EVENTS.has(event.type)) return;
      if (!event.item_id || !completeVoiceTurn(turnTrackerRef.current, event.item_id)) return;
      clearTranscriptTimer();
      if (failed) setError('I could not transcribe that turn. Please try again.');
      const transcript = failed
        ? null
        : resolveCompletedVoiceTranscript(event.transcript, finalBufferRef.current);
      // Failed or empty ambient turns return to listening without calling chat.
      void finalizeTurn(event.item_id, transcript ?? '');
    },
    [beginTurn, clearTranscriptTimer, finalizeTurn, finishTurn]
  );

  useEffect(() => {
    handleRealtimeEventRef.current = handleRealtimeEvent;
  }, [handleRealtimeEvent]);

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

  const teardownRealtimeSession = useCallback(() => {
    startAttemptRef.current?.controller.abort();
    startAttemptRef.current = null;
    clearTranscriptTimer();
    stopMeterLoop();
    if (disconnectTimerRef.current !== null) {
      window.clearTimeout(disconnectTimerRef.current);
      disconnectTimerRef.current = null;
    }
    stopSpeechPlayback();
    retireTurn(turnTrackerRef.current);

    const dataChannel = dataChannelRef.current;
    dataChannelRef.current = null;
    if (dataChannel) {
      dataChannel.onopen = dataChannel.onmessage = dataChannel.onerror = dataChannel.onclose = null;
      safelyCleanup(() => dataChannel.close());
    }

    const peerConnection = pcRef.current;
    pcRef.current = null;
    if (peerConnection) {
      peerConnection.onconnectionstatechange = null;
      safelyCleanup(() => peerConnection.close());
    }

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

    finalBufferRef.current = '';

    smoothedInputRef.current = 0;
    const clearedState = createVoiceTeardownSnapshot();
    setInputLevel(clearedState.inputLevel);
    setOutputLevel(clearedState.outputLevel);
    setPartialTranscript(clearedState.partialTranscript);
    setFinalTranscript(clearedState.finalTranscript);
    setSessionReady(clearedState.sessionReady);

    setSpeechWarning(null);
  }, [clearTranscriptTimer, stopMeterLoop, stopSpeechPlayback]);

  const failTransport = useCallback(
    (message: string) => {
      onInterrupt?.();
      teardownRealtimeSession();
      setVoiceState('error');
      setError(message);
    },
    [onInterrupt, teardownRealtimeSession]
  );

  const ensureRealtimeConnection = useCallback(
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
      const stream = await startupStep(microphone, signal, 45_000);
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
      setVoiceState('connecting_realtime');
      const sessionText = await startupStep(
        postVoiceData('/api/realtime/session', { signal }),
        signal,
        OPENAI_REALTIME_SESSION_TIMEOUT_MS
      );
      if (!isCurrent()) return false;
      const sessionData: unknown = JSON.parse(sessionText);
      const ephemeralKey = decodeRealtimeSessionSecret(sessionData);
      if (!ephemeralKey) {
        throw new Error('Realtime session is missing ephemeral key.');
      }

      const pc = new RTCPeerConnection();
      pcRef.current = pc;
      pc.addTrack(track, stream);
      pc.onconnectionstatechange = () => {
        if (pcRef.current !== pc) return;
        if (disconnectTimerRef.current !== null && pc.connectionState !== 'disconnected') {
          window.clearTimeout(disconnectTimerRef.current);
          disconnectTimerRef.current = null;
        }
        if (pc.connectionState === 'closed' || pc.connectionState === 'failed') {
          failTransport('Realtime voice connection failed. Please try again.');
          return;
        }
        if (pc.connectionState === 'disconnected' && disconnectTimerRef.current === null) {
          disconnectTimerRef.current = window.setTimeout(() => {
            disconnectTimerRef.current = null;
            if (pcRef.current !== pc || pc.connectionState !== 'disconnected') return;
            failTransport('Realtime voice connection was lost. Please try again.');
          }, 5_000);
        }
      };

      const channel = pc.createDataChannel('oai-events');
      dataChannelRef.current = channel;

      channel.onmessage = (event) => {
        if (dataChannelRef.current !== channel) return;
        try {
          const decoded = decodeRealtimeVoiceEvent(JSON.parse(event.data) as unknown);
          if (decoded) handleRealtimeEventRef.current(decoded);
        } catch {
          // Ignore malformed events.
        }
      };

      const channelReady = new Promise<void>((resolve) => {
        channel.onopen = () => resolve();
      });
      channel.onerror = channel.onclose = () => {
        if (dataChannelRef.current === channel)
          failTransport('Realtime voice connection closed. Please try again.');
      };

      const negotiate = async () => {
        const offer = await pc.createOffer();
        signal.throwIfAborted();
        await pc.setLocalDescription(offer);
        signal.throwIfAborted();
        const sdp = await postVoiceData(OPENAI_REALTIME_SDP_URL, {
          signal,
          body: offer.sdp,
          headers: {
            Authorization: `Bearer ${ephemeralKey}`,
            'Content-Type': 'application/sdp',
          },
        });
        signal.throwIfAborted();
        await pc.setRemoteDescription({ type: 'answer', sdp });
      };
      await startupStep(negotiate(), signal, OPENAI_REALTIME_SDP_TIMEOUT_MS);
      if (!isCurrent()) return false;
      // Only start the data-channel deadline once SDP negotiation finishes.
      await startupStep(channelReady, signal, OPENAI_REALTIME_DATA_CHANNEL_TIMEOUT_MS);
      return isCurrent() && channel.readyState === 'open';
    },
    [attachMicAnalyser, failTransport]
  );

  const startCapture = useCallback(async () => {
    if (document.hidden || startAttemptRef.current) return;
    if (!isSupported) {
      setVoiceState('error');
      setError('Voice input is not supported in this browser.');
      return;
    }

    const reuse = canReuseRealtimeConnection(
      pcRef.current?.connectionState,
      dataChannelRef.current?.readyState,
      audioTrackRef.current?.readyState
    );
    if (!reuse && (pcRef.current || streamRef.current || dataChannelRef.current))
      teardownRealtimeSession();
    stopSpeechPlayback();
    clearTranscriptTimer();
    retireTurn(turnTrackerRef.current);
    prepareRecordingPlayback();
    const attempt = createVoiceStartAttempt();
    startAttemptRef.current = attempt;

    try {
      const connected = reuse || (await ensureRealtimeConnection(attempt));
      if (!isActiveVoiceStartAttempt(startAttemptRef.current, attempt)) return;
      if (!connected) throw new Error('Failed to connect realtime session.');
      const track = audioTrackRef.current;
      if (!track) throw new Error('Audio track unavailable.');
      setSessionReady(true);
      finalBufferRef.current = '';
      setFinalTranscript('');
      setPartialTranscript('');
      setError(null);
      setSpeechWarning(null);
      smoothedInputRef.current = 0;
      setInputLevel(0);
      setOutputLevel(0);
      clearInputBuffer();
      const shouldRemainMuted = isMicMutedRef.current;
      track.enabled = !shouldRemainMuted;
      setVoiceState(shouldRemainMuted ? 'idle' : 'listening');
    } catch (error) {
      if (shouldIgnoreVoiceStartFailure(startAttemptRef.current, attempt)) return;
      teardownRealtimeSession();
      setVoiceState('error');
      const name = error instanceof Error ? error.name : '';
      if (name === 'NotAllowedError') {
        setError('Allow microphone access in your browser settings, then try again.');
      } else if (name === 'NotFoundError') {
        setError('No microphone found. Connect a microphone and try again.');
      } else {
        setError('Live voice couldn’t connect.');
      }
    } finally {
      if (startAttemptRef.current === attempt) {
        startAttemptRef.current = null;
      }
    }
  }, [
    ensureRealtimeConnection,
    stopSpeechPlayback,
    clearTranscriptTimer,
    prepareRecordingPlayback,
    isSupported,
    clearInputBuffer,
    teardownRealtimeSession,
  ]);

  const stopCapture = useCallback(() => {
    teardownRealtimeSession();
    setError(null);
    setVoiceState('idle');
  }, [teardownRealtimeSession]);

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
      teardownRealtimeSession();
    };
  }, [stopCapture, teardownRealtimeSession]);

  return {
    sessionReady,
    voiceState,
    isMuted: isMicMuted,
    setIsMuted,
    partialTranscript,
    finalTranscript,
    error,
    speechWarning,
    inputLevel,
    outputLevel,
    replayAnswer,
    prepareRecordingPlayback,
    submitRecording,
    startCapture,
    cancelCapture: stopCapture,
    stopSpeaking,
  };
}
