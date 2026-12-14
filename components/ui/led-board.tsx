import { memo, useId, type CSSProperties } from 'react';
import { buildDescription, lastStep, type Build } from '@/lib/ui/led-build';
import { ledCurrent } from '@/lib/ui/led-circuit';
import { LedCircuit, Resistor } from './led-circuit';

const columns = Array.from({ length: 15 }, (_, i) => i + 1);
const rows = ['A', 'B', 'C', 'D', 'E'];
// One 40-unit pitch. A–E share a strip in each numbered column.
function x(column: number) {
  return 180 + 40 * column;
}
function y(row: number) {
  return 90 + 40 * row;
}

const SocketField = memo(function SocketField() {
  const id = useId();
  return (
    <svg viewBox="0 0 1000 328" className="socket-field" aria-hidden="true">
      <defs>
        <linearGradient id={id + 'face'} x2="0" y2="1">
          <stop stopColor="#405365" />
          <stop offset=".11" stopColor="#273644" />
          <stop offset=".65" stopColor="#202e3a" />
          <stop offset="1" stopColor="#152431" />
        </linearGradient>
        <linearGradient id={id + 'rim'} x2="0" y2="1">
          <stop stopColor="#02050a" />
          <stop offset=".4" stopColor="#0e1721" />
          <stop offset="1" stopColor="#6c879a" />
        </linearGradient>
        <pattern
          id={id + 'pitch'}
          width="40"
          height="40"
          patternUnits="userSpaceOnUse"
          x="200"
          y="70"
        >
          <rect x="7" y="7" width="26" height="26" rx="5" fill={`url(#${id}rim)`} />
          <rect x="11" y="11" width="18" height="18" rx="3" fill="#03080a" />
          <path d="M13 15v10m14-10v10" stroke="#ac8855" strokeWidth="2" opacity=".65" />
        </pattern>
      </defs>
      <rect
        x="149"
        y="21"
        width="702"
        height="296"
        rx="19"
        fill="#09131b"
        stroke="#344352"
        strokeWidth="2"
      />
      <rect
        x="150"
        y="12"
        width="700"
        height="295"
        rx="18"
        fill={`url(#${id}face)`}
        stroke="#536e82"
        strokeWidth="2"
      />
      <path d="M169 14H831" stroke="#9cbac9" strokeWidth="2" />
      <path
        d="M155 294Q155 305 170 305H830Q845 305 845 294"
        stroke="#405465"
        strokeWidth="2"
        fill="none"
      />
      <rect x="200" y="70" width="600" height="200" fill={`url(#${id}pitch)`} />
      <g textAnchor="middle" fill="#dae6f1" fontSize="23" fontWeight="550">
        {columns.map((c) => (
          <text key={c} x={x(c)} y="299" fill={[3, 10, 12].includes(c) ? '#65faff' : '#b1c1cc'}>
            {c}
          </text>
        ))}
        {rows.map((r, i) => (
          <g key={r}>
            <text x="179" y={y(i) + 7}>
              {r}
            </text>
            <text x="821" y={y(i) + 7}>
              {r}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
});

function Pin({ column, row }: { column: number; row: number }) {
  return (
    <g transform={`translate(${x(column)} ${y(row)})`} className="pin-focus">
      <circle r="17" fill="#02eafa26" stroke="#48faff" strokeWidth="3" />
      <circle r="7" fill="#64ffff" />
    </g>
  );
}

// Callouts stay outside the socket field, even on narrow phones.
function Targets({ left, right, top }: { left: string; right: string; top: number }) {
  return (
    <g textAnchor="middle" fill="#5dfaff" fontSize="40" fontWeight="620">
      <text x="78" y={top}>
        {left}
      </text>
      <text x="922" y={top}>
        {right}
      </text>
    </g>
  );
}

function Jumper({ positive }: { positive: boolean }) {
  const line = positive
    ? 'M300 90C300 22 210 18 168 78S128 144 58 144'
    : 'M660 90C660 12 790 25 832 78S872 144 942 144';
  return (
    <g strokeLinecap="round" fill="none">
      <path d={line} stroke="#0008" strokeWidth="17" transform="translate(0 6)" />
      <path d={line} stroke={positive ? '#970e1c' : '#114381'} strokeWidth="14" />
      <path
        d={line}
        stroke={positive ? '#ff4232' : '#278aff'}
        strokeWidth="10"
        transform="translate(0 -2)"
      />
      <path
        d={line}
        stroke={positive ? '#ffaba4' : '#a0dfff'}
        strokeWidth="2.4"
        transform="translate(0 -5)"
      />
      <path
        d={line}
        className={positive ? 'power-pulse supply' : 'power-pulse return'}
        pathLength="100"
      />
    </g>
  );
}

// One sweep spans two seconds, an integer number of cycles at every rate.
// The cursor and LED share a CSS clock and restart together on a rate change.
function SupplyScope({ hz }: { hz: Build['hz'] }) {
  const cycles = hz ? hz * 2 : 0;
  const half = cycles ? 160 / cycles : 0;
  const trace = cycles ? 'M0 8' + `h${half}v26h${half}v-26`.repeat(cycles) : 'M0 8H320';
  return (
    <div
      className="supply-scope"
      role="img"
      aria-label={
        hz
          ? `Simulated 0 to 5 volt square wave, ${hz} hertz, 50 percent duty cycle, two second sweep`
          : 'Simulated constant 5 volt supply'
      }
    >
      <span>
        5 V<br />0 V
      </span>
      <svg aria-hidden="true" viewBox="0 0 320 42" preserveAspectRatio="none">
        <path className="scope-fill" d={trace + 'V34H0Z'} />
        <path className="scope-trace" d={trace} />
        <g className="scope-cursor">
          <path d="M0 0V42" stroke="currentColor" />
          <circle cx="0" cy="8" r="3.5" fill="white" />
        </g>
      </svg>
      <span>
        {hz ? hz + ' Hz' : 'DC'}
        <br />
        <b>{hz ? '50% duty' : 'Steady'}</b>
      </span>
    </div>
  );
}

export const BuildDiagram = memo(function BuildDiagram({
  build,
  paused = false,
  scope = false,
}: {
  build: Build;
  paused?: boolean;
  scope?: boolean;
}) {
  const { step, ohms, color, hz } = build;
  if (step === null) return <LedCircuit supply={5} ohms={ohms} color={color} paused={paused} />;
  const powered = step === lastStep;
  const current = ledCurrent({ supply: 5, ohms }, color);
  return (
    <figure
      key={hz ?? 0}
      className="breadboard"
      data-hz={hz}
      data-color={color}
      data-powered={powered}
      data-paused={paused}
      style={
        {
          '--cycle': hz ? 1 / hz + 's' : undefined,
          '--intensity': powered ? Math.min(1.22, Math.sqrt(current / 6) + 0.15) : 0,
        } as CSSProperties
      }
    >
      <div className="board-stage" role="img" aria-label={buildDescription(build)}>
        <SocketField />
        <svg viewBox="0 0 1000 328" aria-hidden="true">
          {[3, 10, 12].map((c) => (
            <rect
              className="contact-strip"
              key={c}
              x={x(c) - 17}
              y="71"
              width="34"
              height="198"
              rx="11"
            />
          ))}
          {step === 1 && <Targets left="E3" right="E10" top={262} />}
          {step === 2 && <Targets left="C10" right="C12" top={182} />}
          {step === 3 && <Targets left="A3" right="A12" top={93} />}
          {step >= 1 && (
            <g>
              {[3, 10].map((c) => (
                <Pin key={c} column={c} row={4} />
              ))}
              <path d="M300 250H580" stroke="#647789" strokeWidth="9" />
              <path d="M300 248H580" stroke="#e9f9ff" strokeWidth="4" />
            </g>
          )}
          {step >= 2 && (
            <g>
              {[10, 12].map((c) => (
                <Pin key={c} column={c} row={2} />
              ))}
              <path
                d="M580 170H600V129M660 170H640V129"
                stroke="#c2ced8"
                strokeWidth="8"
                fill="none"
                strokeLinejoin="round"
              />
              <text x="550" y="178" className="lead-mark">
                +
              </text>
              <text x="690" y="178" className="lead-mark">
                −
              </text>
            </g>
          )}
          {step >= 3 && (
            <>
              <Pin column={3} row={0} />
              <Pin column={12} row={0} />
              <Jumper positive />
              <Jumper positive={false} />
              <g textAnchor="middle" fontSize="31" fontWeight="600">
                <text x="68" y="205" fill="#ff9282">
                  {hz ? '0–5 V' : '5 V'}
                </text>
                <text x="932" y="205" fill="#70c4ff">
                  0 V
                </text>
              </g>
            </>
          )}
          {powered && (
            <path className="board-flow" fill="none" d="M300 92V250H580V170M660 170V92" />
          )}
        </svg>
        {step >= 1 && <Resistor ohms={ohms} />}
        {step >= 2 && (
          <div className="diode">
            <i />
          </div>
        )}
      </div>
      <figcaption>
        <span>
          Step {step + 1} / {lastStep + 1}
        </span>
        <strong>{powered ? `${current} mA${hz ? ' peak' : ''}` : 'Power off'}</strong>
        <span>
          {ohms === 330 ? '330 Ω' : '1 kΩ'} · {color} LED
        </span>
      </figcaption>
      {scope && powered && <SupplyScope hz={hz} />}
    </figure>
  );
});
