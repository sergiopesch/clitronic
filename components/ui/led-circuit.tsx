import type { CSSProperties } from 'react';
import { redLedCurrent, resistorBands } from '@/lib/ui/led-circuit';

type Props = { supply: number; ohms: number | null; paused?: boolean };

export function LedCircuit({ supply, ohms, paused = false }: Props) {
  const stripes = ohms && resistorBands(ohms);
  const current = ohms && redLedCurrent({ supply, ohms });
  const value = ohms && ohms >= 1000 ? `${ohms / 1000} kΩ` : `${ohms ?? '?'} Ω`;
  const style = {
    '--intensity': current ? Math.min(1, current / 9.1) : 0,
    '--period': (current ? 9 / Math.max(current, 1) : 1) + 's',
  } as CSSProperties;

  return (
    <figure className="circuit" data-powered={!!current} data-paused={paused} style={style}>
      <div
        className="circuit-parts"
        role="img"
        aria-label={
          current
            ? `${supply} V, ${value} resistor and red LED in series. Estimated current ${current} mA.`
            : 'A 5 V supply and a red LED need a series resistor.'
        }
      >
        <div className="circuit-trace" />
        <span className="circuit-terminal positive" />
        <span className="circuit-terminal negative" />
        <div className="resistor" key={value}>
          {stripes && stripes.map((color, i) => <i key={i} style={{ backgroundColor: color }} />)}
        </div>
        <div className="diode" />
        <div className="part-labels" aria-hidden="true">
          <span>{supply} V</span>
          <span>{value}</span>
          <span>Red LED</span>
          <span>0 V</span>
        </div>
      </div>
      <figcaption>
        {current ? (
          <>
            (<span>{supply} V</span> − 2 V) ÷ {value} ≈ <strong>{current} mA</strong>
          </>
        ) : (
          <>
            Target current <strong>10 mA</strong>
          </>
        )}
      </figcaption>
    </figure>
  );
}
