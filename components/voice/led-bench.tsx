'use client';

import { memo, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { BuildDiagram } from '@/components/ui/led-board';
import { demoAudio } from '@/lib/ai/demo-audio';
import {
  buildCaption,
  buildSuggestions,
  changeBuild,
  lastStep,
  starter,
  type Build,
} from '@/lib/ui/led-build';
import { HighlightValues } from './led-example';

type Props = {
  build: Build;
  caption?: string;
  intro?: boolean;
  onCommand?: (phrase: string) => void;
  touchOnly?: boolean;
};

export const LedBench = memo(function LedBench({
  build,
  caption,
  intro,
  onCommand,
  touchOnly,
}: Props) {
  return (
    <section
      className="spoken-build"
      aria-label="LED example"
      data-intro={(intro && !!onCommand) || undefined}
    >
      <p aria-live="polite">
        {intro ? (
          <>
            Turn this LED <strong>blue</strong> with your voice.
          </>
        ) : (
          <HighlightValues text={caption ?? buildCaption(build)} />
        )}
      </p>
      <BuildDiagram build={build} scope />
      {onCommand && (
        <div className="bench-controls" role="group" aria-label="LED commands">
          <small>{touchOnly ? 'Tap to change the circuit' : 'Say or tap'}</small>
          <div>
            {buildSuggestions(build).map((phrase) => (
              <button type="button" key={phrase} onClick={() => onCommand(phrase)}>
                {phrase}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
});

// After expiry and without a mic, only a gesture can play a packaged clip.
// This path never claims a demo window or submits a voice or chat request.
export function TouchBench({ initial }: { initial: Build | null }) {
  const [state, setState] = useState(() => {
    const build = initial ?? { ...starter, step: lastStep };
    return { build, caption: buildCaption(build) };
  });
  const { build, caption } = state;
  const playerRef = useRef<HTMLAudioElement>(null);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const audio = playerRef.current;
    return () => audio?.pause();
  }, []);

  function run(phrase: string) {
    const next = changeBuild(build, phrase);
    if (!next) return;
    const line = buildCaption(next, build);
    setState({ build: next, caption: line });
    const clip = demoAudio(line);
    const audio = playerRef.current;
    if (!audio) return;
    audio.pause();
    if (muted || !clip) return;
    audio.src = clip;
    void audio.play().catch(() => {});
  }

  return (
    <>
      <LedBench build={build} caption={caption} onCommand={run} touchOnly />
      <audio ref={playerRef} />
      <button
        type="button"
        className="voice-action"
        aria-pressed={!muted}
        onClick={() => {
          playerRef.current?.pause();
          setMuted(!muted);
        }}
      >
        {muted ? <VolumeX /> : <Volume2 />} AI voice {muted ? 'off' : 'on'}
      </button>
    </>
  );
}
