'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { amplitude, cueAt, exampleDuration } from '@/lib/ui/example';

type Phase = 'off' | 'playing' | 'paused' | 'ended' | 'error';

export function useVoiceExample() {
  const playerRef = useRef<HTMLAudioElement | null>(null);
  const [phase, setPhase] = useState<Phase>('off');
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(exampleDuration);

  const release = useCallback(() => {
    const audio = playerRef.current;
    playerRef.current = null;
    audio?.pause();
  }, []);

  const close = useCallback(() => {
    release();
    setPhase('off');
    setTime(0);
  }, [release]);

  useEffect(() => release, [release]);
  useEffect(() => {
    if (phase !== 'playing') return;
    const timer = window.setInterval(() => {
      const audio = playerRef.current;
      if (audio && !audio.paused) setTime(audio.currentTime);
    }, 50);
    return () => window.clearInterval(timer);
  }, [phase]);

  function fail(audio: HTMLAudioElement) {
    if (playerRef.current !== audio) return;
    release();
    setPhase('error');
  }

  function createPlayer() {
    const audio = new Audio('/led-example.mp3');
    setTime(0);
    audio.onerror = () => fail(audio);
    audio.onloadedmetadata = () => {
      if (playerRef.current === audio && Number.isFinite(audio.duration))
        setDuration(audio.duration);
    };
    audio.onpause = () => {
      if (playerRef.current !== audio || !audio.paused) return;
      setTime(audio.currentTime);
      setPhase(audio.ended ? 'ended' : 'paused');
    };
    audio.onended = () => {
      if (playerRef.current !== audio) return;
      setPhase('ended');
      setTime(audio.duration);
    };
    playerRef.current = audio;
    return audio;
  }

  function toggle() {
    const current = playerRef.current;
    if (current && !current.paused) {
      current.pause();
      return;
    }

    const audio = current && !current.ended ? current : createPlayer();
    setPhase('playing');
    void audio.play().catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === 'AbortError')) fail(audio);
    });
  }

  function seek(seconds: number) {
    const audio = playerRef.current;
    if (!audio || !Number.isFinite(seconds)) return;
    const target = Math.max(0, Math.min(duration, seconds));
    audio.currentTime = target;
    setTime(target);
    if (phase === 'ended' && target < duration) setPhase('paused');
  }

  const playing = phase === 'playing';
  return {
    phase,
    playing,
    time,
    duration,
    cue: cueAt(time),
    level: playing ? amplitude(time) : 0,
    seek,
    toggle,
    close,
  };
}
