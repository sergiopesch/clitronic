'use client';

import { memo } from 'react';
import { Mic, Pause, Play, RotateCcw, X } from 'lucide-react';
import { LedCircuit } from '@/components/ui/led-circuit';
import { VoiceOrb } from '@/components/voice/voice-orb';
import type { useVoiceExample } from '@/hooks/useVoiceExample';
import { cues, waveform } from '@/lib/ui/example';

export const LedExample = memo(function LedExample({
  cue,
  paused,
}: {
  cue: number;
  paused?: boolean;
}) {
  const { text, ohms } = cues[cue];
  const parts = text.split(/(\d+(?:\.\d+)? (?:k?Ω|V|mA))/);
  return (
    <>
      <p className="lesson-caption" aria-live="polite" aria-atomic="true">
        <span key={cue}>
          {parts.map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}
        </span>
      </p>
      <LedCircuit supply={5} ohms={ohms} paused={paused} />
    </>
  );
});

const bars = waveform.map((value, i) => (
  <rect
    key={i}
    x={i * 10}
    y={14 - (3 + value * 0.72)}
    height={6 + value * 1.44}
    width="3.8"
    rx="1"
  />
));

function seconds(value: number) {
  return '0:' + String(Math.floor(value)).padStart(2, '0');
}

type Player = ReturnType<typeof useVoiceExample>;

function Timeline({ player }: { player: Player }) {
  const { time, duration, seek } = player;
  const total = seconds(Math.round(duration));
  const elapsed = time >= duration ? total : seconds(time);
  const progress = (time / duration) * 100 + '%';
  return (
    <label className="lesson-timeline">
      <span>{elapsed}</span>
      <span className="waveform">
        <svg viewBox="0 0 834 28" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="elapsed" gradientUnits="userSpaceOnUse" x2="834">
              <stop offset={progress} stopColor="#24ecf7" />
              <stop offset={progress} stopColor="#18445e" />
            </linearGradient>
          </defs>
          <g fill="url(#elapsed)">{bars}</g>
        </svg>
        <input
          type="range"
          min="0"
          max={duration}
          step=".05"
          value={time}
          aria-label="Seek example"
          aria-valuetext={elapsed + ' of ' + total}
          onChange={(event) => seek(event.target.valueAsNumber)}
        />
      </span>
      <span>{total}</span>
    </label>
  );
}

export function ExamplePlayer({ player, onTalk }: { player: Player; onTalk: () => void }) {
  const { phase, playing, toggle, cue, level, close } = player;
  const paused = phase === 'paused';
  const label = playing ? 'Pause example' : paused ? 'Resume example' : 'Replay example';
  return (
    <>
      <VoiceOrb
        label={label}
        status={phase === 'ended' ? 'Replay example' : 'Example · AI voices'}
        active={playing}
        level={level}
        onClick={toggle}
      >
        {playing ? (
          <Pause fill="currentColor" />
        ) : paused ? (
          <Play fill="currentColor" />
        ) : (
          <RotateCcw />
        )}
      </VoiceOrb>
      {phase === 'error' ? (
        <p role="alert" className="text-error my-6 text-center">
          Couldn’t play the example. Check your audio and try again.
        </p>
      ) : (
        <>
          <LedExample cue={cue} paused={!playing} />
          <Timeline player={player} />
        </>
      )}
      <div className="voice-actions">
        <button
          type="button"
          className="voice-action"
          onClick={onTalk}
          aria-describedby="example-follow-up"
        >
          <Mic /> Tap to talk
          <span id="example-follow-up" hidden>
            Ask a follow-up about this circuit.
          </span>
        </button>
        <button type="button" className="voice-action end" onClick={close}>
          <X /> Close
        </button>
      </div>
    </>
  );
}
