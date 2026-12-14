'use client';

import Image from 'next/image';
import { memo, useId } from 'react';
import type { CSSProperties, ReactNode, Ref } from 'react';

// Each strand leaves the edge of the orb at the same height. Three families
// of curves move independently, with the audio level scaling the whole wave.
function strands(count: number, bend: number, tilt: number) {
  return Array.from({ length: count }, (_, index) => {
    const t = (index * 2) / (count - 1) - 1;
    const h = Math.round(bend * t);
    const apex = h + tilt;
    const tail = -h - tilt * 1.8;
    const crest = 250 + Math.round(tilt * 0.72 + t * 15);
    const path = `M0 0 C103 0 114 ${apex} ${crest} ${apex} S${455 + tilt} ${tail} 620 ${tail}`;
    return <path key={index} d={path} opacity={0.94 - Math.abs(t) * 0.35} />;
  });
}

const ribbons = [strands(15, 131, 0), strands(14, 56, -19), strands(11, 12, 54)];

const Signal = memo(function Signal({ right }: { right: boolean }) {
  const id = useId();
  return (
    <svg
      aria-hidden="true"
      className={right ? 'signal signal-right' : 'signal signal-left'}
      viewBox="0 -180 600 360"
      preserveAspectRatio="none"
      fill="none"
    >
      <defs>
        <linearGradient id={id} x1="0%" x2="100%">
          <stop stopColor={right ? '#aaffff' : '#8beaff'} />
          <stop offset=".15" stopColor={right ? '#00ffff' : '#00c8ff'} />
          <stop offset=".63" stopColor={right ? '#00d4f9' : '#009aff'} />
          <stop offset="1" stopColor="#0077e6" stopOpacity=".32" />
        </linearGradient>
      </defs>
      <g stroke={`url(#${id})`} strokeLinecap="round">
        <g strokeDasharray="0.55 5.4" strokeWidth="1.25">
          {ribbons[0]}
        </g>
        <g strokeDasharray="0.65 2.4" strokeWidth="0.8">
          {ribbons[1]}
        </g>
        <g strokeWidth="0.78">{ribbons[2]}</g>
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
                src="/voice-orb.webp"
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
