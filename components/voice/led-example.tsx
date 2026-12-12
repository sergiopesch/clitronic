'use client';

import { memo } from 'react';
import { SkipBack, SkipForward, Mic, Pause, Play, RotateCcw, X } from 'lucide-react';
import { BuildDiagram } from '@/components/ui/led-board';
import { LedCircuit } from '@/components/ui/led-circuit';
import { VoiceOrb } from '@/components/voice/voice-orb';
import type { useVoiceExample } from '@/hooks/useVoiceExample';
import { cues, buildAt, waveform } from '@/lib/ui/example';

export function HighlightValues({ text }: { text: string }) {
  return text
    .split(/([ACE]\d{1,2}|\d+(?:\.\d+)? (?:k?Ω|V|mA))/)
    .map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
}

export const LedExample = memo(function LedExample({
  cue,
  paused,
}: {
  cue: number;
  paused?: boolean;
}) {
  const { text } = cues[cue];
  const build = buildAt(cue);
  return (
    <>
      <p className="lesson-caption" aria-live="polite" aria-atomic="true">
        <span key={cue}>
          <HighlightValues text={text} />
        </span>
      </p>
      {build ? (
        <BuildDiagram build={build} paused={paused} />
      ) : (
        <LedCircuit supply={5} ohms={null} paused={paused} />
      )}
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
  return Math.floor(value / 60) + ':' + String(Math.floor(value % 60)).padStart(2, '0');
}

type Player = ReturnType<typeof useVoiceExample>;

function Timeline({ player }: { player: Player }) {
  const { time, duration, seek, cue } = player;
  const total = seconds(Math.round(duration));
  const elapsed = time >= duration ? total : seconds(time);
  const progress = (time / duration) * 100 + '%';
  return (
    <div className="lesson-timeline">
      <button
        type="button"
        className="step-jump"
        aria-label="Previous step"
        disabled={cue === 0}
        onClick={() => seek(cues[cue - 1].at)}
      >
        <SkipBack />
      </button>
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
      <button
        type="button"
        className="step-jump"
        aria-label="Next step"
        disabled={cue === cues.length - 1}
        onClick={() => seek(cues[cue + 1].at)}
      >
        <SkipForward />
      </button>
    </div>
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
        status={
          phase === 'ended'
            ? 'Replay example'
            : cues[cue].step != null
              ? 'Breadboard · AI voices'
              : 'Example · AI voices'
        }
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
