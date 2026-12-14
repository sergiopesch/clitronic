'use client';

import { useCallback, useEffect, useState } from 'react';
import { DEMO_SECONDS, DEMO_DAY_MS } from '@/lib/ai/demo';

export class DemoError extends Error {}

export function useDemoWindow() {
  const [end, setEnd] = useState<number | null>(null);
  const [availableAt, setAvailableAt] = useState<number | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const claim = useCallback(async (signal: AbortSignal) => {
    const started = performance.now();
    const response = await fetch('/api/demo', { method: 'POST', signal });
    const waitSeconds = Number(response.headers.get('Retry-After'));
    if (response.status === 410) {
      if (waitSeconds > 0) setAvailableAt(Date.now() + waitSeconds * 1000);
      setSeconds(0);
      throw new DemoError('Live demo ended.');
    }
    if (response.status === 429) {
      const retry =
        waitSeconds > 60
          ? 'Try again ' + retryTime(Date.now() + waitSeconds * 1000)
          : waitSeconds > 0
            ? 'Try again in ' + waitSeconds + ' seconds'
            : 'Try again later';
      throw new DemoError(
        'This network has reached its live demo limit. ' + retry + ' or use touch controls.'
      );
    }
    if (!response.ok)
      throw new DemoError('Live voice is unavailable. You can still play the example.');
    const { remainingMs } = await response.json();
    if (signal.aborted) throw signal.reason;
    if (!Number.isFinite(remainingMs) || remainingMs <= 0 || remainingMs > DEMO_SECONDS * 1000)
      throw new DemoError('Unable to start the live demo.');
    // Account for the round trip conservatively. The server checks its own
    // deadline on every paid request, even across reloads and tabs.
    setAvailableAt(Date.now() + DEMO_DAY_MS - DEMO_SECONDS * 1000 + remainingMs);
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
  return { claim, seconds, retry: seconds === 0 && availableAt ? retryTime(availableAt) : null };
}

function retryTime(when: number) {
  return (
    'on ' +
    new Date(when).toLocaleString(undefined, {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
    })
  );
}
