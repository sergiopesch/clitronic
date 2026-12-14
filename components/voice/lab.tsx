import { ChevronRight, CircleHelp, Clock3, Play, X } from 'lucide-react';
import { useRef } from 'react';
import { controls, facts, milliamps, type Simulation } from '@/lib/ui/simulations';
import { Logo } from '@/components/ui/logo';

type Command = (text: string) => void;

export function LabHeader({ seconds, onPlay }: { seconds: number; onPlay: () => void }) {
  const helpRef = useRef<HTMLDialogElement>(null);
  return (
    <header className="lab-header">
      <Logo className="voice-brand" />
      <div>
        <Clock3 /> {seconds}s voice demo
      </div>
      <button aria-label="How it works" onClick={() => helpRef.current?.showModal()}>
        <CircleHelp />
      </button>
      <dialog ref={helpRef} aria-labelledby="help-title">
        <button aria-label="Close help" onClick={() => helpRef.current?.close()}>
          <X />
        </button>
        <h2 id="help-title">How it works</h2>
        <p>
          Tap the mic, allow access and ask about electronics. Pause to send your question to
          OpenAI. Answers use an AI voice.
        </p>
        <p>
          You get one live minute every 24 hours. Tap the orb to interrupt an answer, or End to
          release the mic.
        </p>
        <p>
          Simulations work by touch anytime. Select one, then tap the mic to control it by voice.
        </p>
        <button
          className="voice-action"
          onClick={() => {
            helpRef.current?.close();
            onPlay();
          }}
        >
          <Play /> Play example
        </button>
      </dialog>
    </header>
  );
}

export function LabMenu({ onSelect, disabled }: { onSelect: Command; disabled?: boolean }) {
  return (
    <section className="lab-menu" aria-label="Simulations">
      <h2>Simulations</h2>
      <div>
        {['LED circuit', 'Ohm’s law', 'Waveforms'].map((name) => (
          <button key={name} disabled={disabled} type="button" onClick={() => onSelect(name)}>
            <span aria-hidden="true" />
            {name}
            <ChevronRight />
          </button>
        ))}
      </div>
    </section>
  );
}

function trace({ shape, hz }: Extract<Simulation, { kind: 'scope' }>) {
  const width = 400 / hz;
  if (shape === 'square')
    return 'M0 100 ' + ('v-60 h' + width / 2 + ' v120 h' + width / 2 + ' v-60 ').repeat(hz);
  if (shape === 'triangle')
    return (
      'M0 100 ' +
      ('l' + width / 4 + ' -60 l' + width / 2 + ' 120 l' + width / 4 + ' -60 ').repeat(hz)
    );
  return Array.from(
    { length: 401 },
    (_, x) =>
      (x ? 'L' : 'M') + x + ' ' + (100 - 60 * Math.sin((2 * Math.PI * hz * x) / 400)).toFixed(1)
  ).join(' ');
}

function Diagram({ sim }: { sim: Simulation }) {
  if (sim.kind === 'scope')
    return (
      <>
        <svg viewBox="0 0 480 228" className="instrument" aria-hidden="true">
          <path
            d="M40 40H440M40 100H440M40 160H440M40 40V160M140 40V160M240 40V160M340 40V160M440 40V160"
            className="grid-wire"
          />
          <g transform="translate(40 0)">
            <path className="signal-line" d={trace(sim)} />
            <path className="sweep" d="M0 35V165" />
          </g>
          <text x="19" y="45">
            +1
          </text>
          <text x="19" y="105">
            0
          </text>
          <text x="19" y="165">
            −1
          </text>
          <text x="40" y="192">
            0 s
          </text>
          <text x="240" y="192">
            0.5 s
          </text>
          <text x="440" y="192">
            1 s
          </text>
        </svg>
        <output>
          {sim.shape} · {sim.hz} Hz · {1000 / sim.hz} ms per cycle
        </output>
      </>
    );
  const current = milliamps(sim);
  return (
    <>
      <svg viewBox="0 0 480 228" className="instrument" aria-hidden="true">
        <path className="wire" d="M92 103V60H180M300 60H388V169H92V118" />
        <path
          className="current"
          style={{ animationDuration: 5 / Math.sqrt(current) + 's' }}
          d="M92 103V60H180M300 60H388V169H92V118"
        />
        <path className="cell" d="M66 103H118M79 118H105" />
        <text x="53" y="98">
          +
        </text>
        <text x="53" y="127">
          −
        </text>
        <text x="48" y="164">
          {sim.volts} V
        </text>
        <path className="load" d="M180 60l10 -14 20 28 20 -28 20 28 20 -28 20 28 10 -14" />
        <text x="240" y="30">
          {sim.ohms} Ω
        </text>
        <text className="reading" x="240" y="132">
          {current} mA
        </text>
      </svg>
      <output>
        {sim.volts} V ÷ {sim.ohms} Ω = {current} mA
      </output>
    </>
  );
}

export function Experiment({
  sim,
  caption,
  onCommand,
  live,
}: {
  sim: Simulation;
  caption?: string;
  onCommand: Command;
  live: boolean;
}) {
  return (
    <section className="experiment" aria-label={sim.kind === 'scope' ? 'Waveforms' : 'Ohm’s law'}>
      <p>{caption}</p>
      <figure aria-label={facts(sim)}>
        <Diagram sim={sim} />
      </figure>
      <div className="bench-controls">
        <small>{live ? 'Say or tap' : 'Tap to experiment'}</small>
        <div>
          {controls(sim).map((command) => (
            <button key={command} onClick={() => onCommand(command)}>
              {command}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
