'use client';

import { Captions, LoaderCircle, Mic, MicOff, PhoneOff, Square, Volume2, X } from 'lucide-react';
import type { useVoiceInteraction, VoiceState } from '@/hooks/useVoiceInteraction';
import { canToggleVoiceMute, getVoicePrimaryStopAction } from '@/hooks/voice-realtime-state';
import { VoiceOrb } from './voice-orb';

const labels: Record<VoiceState, string> = {
  idle: 'Tap to talk',
  requesting_mic: 'Allow microphone access',
  connecting_realtime: 'Connecting…',
  listening: 'Listening…',
  capturing: 'Listening…',
  transcribing: 'Transcribing…',
  processing: 'Thinking…',
  speaking: 'Speaking…',
  error: 'Try again',
};

type Props = {
  voice: ReturnType<typeof useVoiceInteraction>;
  captions: boolean;
  onCaptions: () => void;
  onStart: () => void;
  onEnd: () => void;
  onInterrupt: () => void;
  onReplay?: () => void;
  recorded: boolean;
  continuing: boolean;
};

export function VoiceDock({
  voice,
  captions,
  onCaptions,
  onStart,
  onEnd,
  onInterrupt,
  onReplay,
  recorded,
  continuing,
}: Props) {
  const { voiceState: state, sessionReady, isMuted, inputLevel, outputLevel, setIsMuted } = voice;
  const interrupt = getVoicePrimaryStopAction(state) === 'interrupt-output';
  const connecting = state === 'requesting_mic' || state === 'connecting_realtime';
  const toggleMute = () => setIsMuted((prev) => !prev);
  const muteLabel = isMuted ? 'Unmute microphone' : 'Mute microphone';
  const canMute = sessionReady && canToggleVoiceMute(state, isMuted, false);
  const canInterrupt = interrupt || connecting;
  const startLabel = recorded ? 'Record another question' : labels.idle;
  const action = connecting
    ? 'Cancel'
    : interrupt
      ? state === 'speaking'
        ? 'Stop speaking'
        : 'Cancel answer'
      : canMute
        ? muteLabel
        : startLabel;
  const status = canInterrupt
    ? labels[state]
    : canMute
      ? isMuted
        ? 'Microphone muted'
        : labels[state]
      : startLabel;
  return (
    <>
      <VoiceOrb
        label={action}
        status={status}
        level={state === 'speaking' ? outputLevel : inputLevel}
        active={canInterrupt || (canMute && !isMuted)}
        onClick={connecting ? onEnd : interrupt ? onInterrupt : canMute ? toggleMute : onStart}
      >
        {connecting || state === 'processing' ? (
          <LoaderCircle className="animate-spin" />
        ) : interrupt ? (
          <Square fill="currentColor" />
        ) : canMute && isMuted ? (
          <MicOff />
        ) : (
          <Mic />
        )}
      </VoiceOrb>
      {voice.usingHttps && !isMuted && !canInterrupt && (
        <span className="text-sm text-cyan-200">Sends speech to OpenAI after a pause</span>
      )}
      {continuing && (
        <span className="text-sm text-cyan-200">
          Hands-free · listening resumes after the answer
        </span>
      )}
      <div className="voice-actions">
        {canMute && interrupt && (
          <button
            type="button"
            className="voice-action"
            aria-label={muteLabel}
            onClick={toggleMute}
          >
            {isMuted ? <MicOff /> : <Mic />}
            {isMuted ? 'Unmute' : 'Mute'}
          </button>
        )}
        {onReplay && (state === 'listening' || state === 'idle') && (
          <button
            type="button"
            className="voice-action"
            onClick={onReplay}
            aria-label="Replay answer"
          >
            <Volume2 /> Replay
          </button>
        )}
        {!connecting && (
          <button
            type="button"
            className="voice-action"
            aria-pressed={captions}
            onClick={onCaptions}
          >
            <Captions /> Captions
          </button>
        )}
        <button type="button" className="voice-action end" onClick={onEnd}>
          {sessionReady ? <PhoneOff /> : <X />} {sessionReady || continuing ? 'End' : 'Close'}
        </button>
      </div>
    </>
  );
}
