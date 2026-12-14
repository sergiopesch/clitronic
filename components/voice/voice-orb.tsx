'use client';

import Image from 'next/image';
import { memo, useId } from 'react';
import type { CSSProperties, ReactNode, Ref } from 'react';

// Each family converges along a bright crest. Reuse the static paths,
// scaling only the parent layer as the audio level changes.
function strands(bend: number, tilt: number) {
  return Array.from({ length: 16 }, (_, i) => {
    const t = i / 15;
    const y = Math.round(bend * (1 - t * 1.4));
    const trough = Math.round(-y * 0.86 + tilt);
    const x = Math.round(188 + tilt * 1.6 + t * 34);
    const d = `M0 0 C82 0 ${x - 76} ${y} ${x} ${y} S${x + 145} ${trough} ${x + 226} ${trough} S${x + 372} ${y} ${x + 462} ${y}`;
    return (
      <path
        key={i}
        d={d}
        opacity={i === 0 ? 1 : 0.63 - 0.47 * t}
        strokeWidth={i === 0 ? 2.8 : 0.89}
        strokeDasharray={i === 0 ? '0.5 6' : i % 3 === 0 ? '1 3' : undefined}
      />
    );
  });
}
const ribbons = [strands(-108, 7), strands(116, 37), strands(55, -26)];
const Signal = memo(function Signal({ right }: { right: boolean }) {
  const id = useId();
  return (
    <svg
      aria-hidden="true"
      className={right ? 'signal signal-right' : 'signal signal-left'}
      viewBox="0 -150 600 300"
      preserveAspectRatio="none"
      fill="none"
    >
      <defs>
        <linearGradient id={id}>
          <stop stopColor="#caffff" />
          <stop offset=".22" stopColor={right ? '#00ffff' : '#00abff'} />
          <stop offset=".6" stopColor={right ? '#009aff' : '#008cff'} />
          <stop offset="1" stopColor="#0163ff" stopOpacity=".34" />
        </linearGradient>
      </defs>
      <g stroke={`url(#${id})`} strokeLinecap="round">
        {ribbons.map((group, i) => (
          <g key={i}>{group}</g>
        ))}
      </g>
    </svg>
  );
});

interface VoiceOrbProps {
  label: string;
  status?: string;
  level?: number;
  mode?: string;
  meterRef?: Ref<HTMLDivElement>;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}

export function VoiceOrb({
  label,
  status,
  level = 0,
  meterRef,
  mode,
  active,
  onClick,
  children,
}: VoiceOrbProps) {
  const style = { '--level': Math.min(Math.max(level, 0), 1) } as CSSProperties;
  return (
    <div
      ref={meterRef}
      className="voice-focus"
      data-mode={mode}
      data-active={active || undefined}
      style={meterRef ? undefined : style}
    >
      <div className="signal-field" aria-hidden="true">
        <Signal right={false} />
        <Signal right />
      </div>
      <button className="voice-trigger" aria-label={label} onClick={onClick} type="button">
        <span className="orb-ripples" aria-hidden="true">
          <span className="orb-sphere">
            <span className="orb-glow">
              <Image
                src="/core.webp"
                unoptimized
                alt=""
                fill
                sizes="(max-width: 700px) 54vw, 380px"
                preload
                draggable={false}
              />
            </span>
          </span>
          <span className="orb-meter" />
          {children}
        </span>
        <span className="voice-prompt" role="status">
          {status ?? label}
        </span>
      </button>
    </div>
  );
}
