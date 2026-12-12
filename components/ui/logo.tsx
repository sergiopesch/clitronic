'use client';

import { useId } from 'react';

/**
 * Pixel-grid logo for Clitronic.
 * Each letter is defined on a 5-row grid using rectangular blocks.
 * Blue-to-cyan gradient across the full word.
 */

// Each letter: array of [col, row, width] blocks on a 5-row grid
// col/row are 0-indexed, width in grid units
type Block = [number, number, number];

const LETTERS: Record<string, { width: number; blocks: Block[] }> = {
  C: {
    width: 4,
    blocks: [
      [0, 0, 4],
      [0, 1, 1],
      [0, 2, 1],
      [0, 3, 1],
      [0, 4, 4],
    ],
  },
  L: {
    width: 4,
    blocks: [
      [0, 0, 1],
      [0, 1, 1],
      [0, 2, 1],
      [0, 3, 1],
      [0, 4, 4],
    ],
  },
  I: {
    width: 3,
    blocks: [
      [0, 0, 3],
      [1, 1, 1],
      [1, 2, 1],
      [1, 3, 1],
      [0, 4, 3],
    ],
  },
  T: {
    width: 5,
    blocks: [
      [0, 0, 5],
      [2, 1, 1],
      [2, 2, 1],
      [2, 3, 1],
      [2, 4, 1],
    ],
  },
  R: {
    width: 4,
    blocks: [
      [0, 0, 4],
      [0, 1, 1],
      [3, 1, 1],
      [0, 2, 4],
      [0, 3, 1],
      [2, 3, 1],
      [0, 4, 1],
      [3, 4, 1],
    ],
  },
  O: {
    width: 4,
    blocks: [
      [0, 0, 4],
      [0, 1, 1],
      [3, 1, 1],
      [0, 2, 1],
      [3, 2, 1],
      [0, 3, 1],
      [3, 3, 1],
      [0, 4, 4],
    ],
  },
  N: {
    width: 4,
    blocks: [
      [0, 0, 1],
      [3, 0, 1],
      [0, 1, 2],
      [3, 1, 1],
      [0, 2, 1],
      [1, 2, 1],
      [3, 2, 1],
      [0, 3, 1],
      [2, 3, 2],
      [0, 4, 1],
      [3, 4, 1],
    ],
  },
};

const WORD = 'CLITRONIC';
const PITCH = 8;

function drawLetters() {
  const pixels = [];
  let x = 0;
  for (const key of WORD) {
    const letter = LETTERS[key];
    for (const [col, row, width] of letter.blocks) {
      for (let i = 0; i < width; i++) {
        pixels.push({ x: x + (col + i) * PITCH, y: row * PITCH });
      }
    }
    x += (letter.width + 1) * PITCH;
  }
  return { pixels, width: x - PITCH - 0.65 };
}

const { pixels, width } = drawLetters();

export function Logo({ className }: { className?: string }) {
  const gradientId = `clitronic-${useId().replace(/:/g, '')}`;
  return (
    <svg
      viewBox={`0 0 ${width} 39.35`}
      width={width}
      height="39.35"
      className={className}
      role="img"
      aria-label="Clitronic"
    >
      <defs>
        <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="0" x2={width}>
          <stop stopColor="#1474f8" />
          <stop offset="48%" stopColor="#15b8ef" />
          <stop offset="100%" stopColor="#22e8ee" />
        </linearGradient>
      </defs>
      <g fill={`url(#${gradientId})`}>
        {pixels.map(({ x, y }) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="7.35" height="7.35" rx="1.15" />
        ))}
      </g>
    </svg>
  );
}
