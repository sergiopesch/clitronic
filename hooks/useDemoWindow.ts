'use client';

import { useCallback, useEffect, useState } from 'react';
import { DEMO_SECONDS } from '@/lib/ai/demo';

export class DemoError extends Error {}

export function useDemoWindow() {
  const [end, setEnd] = useState<number | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const claim = useCallback(async (signal: AbortSignal) => {
    const started = performance.now();
    const response = await fetch('/api/demo', { method: 'POST', signal });
    if (response.status === 410) {
      setSeconds(0);
      throw new DemoError('Live demo ended.');
    }
    if (response.status === 429)
      throw new DemoError('Demo limit reached on this network. Try the example.');
    if (!response.ok)
      throw new DemoError('Live voice is unavailable. You can still play the example.');
    const { remainingMs } = await response.json();
    signal.throwIfAborted();
    if (!Number.isFinite(remainingMs) || remainingMs <= 0 || remainingMs > DEMO_SECONDS * 1000)
      throw new DemoError('Unable to start the live demo.');
    // Account for the round trip conservatively. The server checks its own
    // deadline on every paid request, even across reloads and tabs.
    setEnd(started + remainingMs);
    setSeconds(Math.ceil(remainingMs / 1000));
  }, []);
  useEffect(() => {
    if (end === null) return;
    const deadline = end;
    let timer: number;
    function update() {
      const left = Math.max(0, deadline - performance.now());
      setSeconds(Math.ceil(left / 1000));
      if (left) timer = window.setTimeout(update, left % 1000 || 1000);
    }
    timer = window.setTimeout(update, 0);
    return () => window.clearTimeout(timer);
  }, [end]);
  return { claim, seconds };
}
