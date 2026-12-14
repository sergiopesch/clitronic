'use client';

import { buildResponse, changeBuild, requestBoard, type Build } from '@/lib/ui/led-build';
import { lessons, simulate, type Simulation } from '@/lib/ui/simulations';
import { commandPhrase } from '@/lib/ai/voice-commands';
import { buildAt, exampleDescription } from '@/lib/ui/example';
import { redLedCircuit } from '@/lib/ui/led-circuit';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DAILY_LIMIT_RESPONSE, MAX_CONTENT_LENGTH } from '@/app/api/chat/constants';
import type { ChatMessage, TranscriptMeta } from '@/app/api/chat/types';
import { DAILY_LIMIT_DEFAULT } from '@/lib/ai/rate-limit';
import type { StructuredResponse } from '@/lib/ai/response-schema';
import {
  appendTurn,
  dailyUsage,
  isActiveRequest,
  requestVoiceAnswer,
  type Usage,
} from './conversation-request-state';

type SubmitInput = {
  text: string;
  inputMode: 'voice';
  transcriptMeta?: TranscriptMeta;
  guided?: boolean;
};

const RATE_LIMIT_KEY =
  process.env.NODE_ENV === 'development' ? 'clitronic_daily_dev' : 'clitronic_daily';

function readUsage(previous: Usage | null) {
  let raw = null;
  try {
    raw = localStorage.getItem(RATE_LIMIT_KEY);
  } catch {
    // The session counter still works when browser storage is unavailable.
  }
  return dailyUsage(raw, previous, new Date().toDateString());
}

export function useConversationState() {
  const [simulation, setSimulation] = useState<Simulation | null>(null);
  const [build, setBuild] = useState<Build | null>(null);
  const [displayedResponse, setDisplayedResponse] = useState<StructuredResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [responseKey, setResponseKey] = useState(0);
  const contextRef = useRef<ChatMessage[]>([]);
  const usageRef = useRef<Usage | null>(null);
  const activeRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      activeRef.current?.abort();
      activeRef.current = null;
    },
    []
  );

  const showResponse = useCallback((response: StructuredResponse) => {
    setError(null);
    setDisplayedResponse(response);
    setResponseKey((key) => key + 1);
  }, []);

  const guardDailyLimit = useCallback(() => {
    usageRef.current = readUsage(usageRef.current);
    if (usageRef.current.count < DAILY_LIMIT_DEFAULT) return true;
    showResponse(DAILY_LIMIT_RESPONSE);
    return false;
  }, [showResponse]);

  const clearDisplayedResponse = useCallback(() => {
    setDisplayedResponse(null);
    setError(null);
  }, []);

  const runLocal = useCallback(
    (question: string) => {
      const lab = simulate(simulation, question);
      const phrase = commandPhrase(question);
      if (
        !build &&
        !simulation &&
        /^(?:hello|hi|hey|can you hear me|are you there)$/.test(phrase)
      ) {
        const ready: StructuredResponse = {
          intent: 'mic_check',
          mode: 'text',
          ui: null,
          behavior: null,
          text: lessons.ready,
          voice: { spokenSummary: lessons.ready },
        };
        showResponse(ready);
        return ready;
      }
      const update = changeBuild(build, question);
      const next = lab ? null : (update ?? requestBoard(question, contextRef.current.length === 0));
      const response = lab?.response ?? (next ? buildResponse(next, build) : null);
      if (response && next && !update && !next.hz && next.color === 'red' && next.ohms === 1000) {
        response.voice = { spokenSummary: lessons.led };
      }
      if (!response) return null;
      setSimulation(lab?.sim ?? null);
      setBuild(next);
      contextRef.current = appendTurn(contextRef.current, question, response);
      showResponse(response);
      return response;
    },
    [simulation, build, showResponse]
  );

  const submit = useCallback(
    async ({
      text,
      inputMode,
      transcriptMeta,
      guided,
    }: SubmitInput): Promise<StructuredResponse | null> => {
      const question = text.trim();
      if (!question || activeRef.current) return null;
      if (!guardDailyLimit()) return DAILY_LIMIT_RESPONSE;
      if (question.length > MAX_CONTENT_LENGTH) {
        setError('Please ask a shorter question.');
        return null;
      }

      const local = runLocal(question);
      if (local) return local;
      if (guided) {
        setError('Try “show me the LED build” to restart guided voice.');
        return null;
      }
      setBuild(null);
      setSimulation(null);
      const controller = new AbortController();
      activeRef.current = controller;
      clearDisplayedResponse();

      try {
        const structured = await requestVoiceAnswer(
          {
            messages: [...contextRef.current, { role: 'user', content: question }],
            inputMode,
            transcriptMeta,
          },
          controller
        );
        if (!isActiveRequest(activeRef.current, controller)) return null;
        const today = readUsage(usageRef.current);
        if (structured.intent === 'rate_limit') {
          usageRef.current = { date: today.date, count: DAILY_LIMIT_DEFAULT };
        } else {
          contextRef.current = appendTurn(contextRef.current, question, structured);
          usageRef.current = { date: today.date, count: today.count + 1 };
          try {
            localStorage.setItem(RATE_LIMIT_KEY, JSON.stringify(usageRef.current));
          } catch {
            // The server enforces its own limits independently.
          }
        }
        if (
          structured.intent === 'led_resistor_calculation' &&
          structured.ui?.component === 'calculationCard'
        ) {
          const led = redLedCircuit(structured.ui.data);
          if (led?.supply === 5 && (led.ohms === 330 || led.ohms === 1000)) {
            setBuild({ color: 'red', ohms: led.ohms, step: null });
          }
        }
        showResponse(structured);
        return structured;
      } catch (err) {
        // Only the active request may report a failure, including its own timeout.
        if (activeRef.current !== controller) return null;
        setError(err instanceof Error ? err.message : 'Could not get an answer. Please try again.');
        return null;
      } finally {
        if (activeRef.current === controller) activeRef.current = null;
      }
    },
    [runLocal, clearDisplayedResponse, guardDailyLimit, showResponse]
  );

  const cancelActiveRequest = useCallback(() => {
    activeRef.current?.abort();
    activeRef.current = null;
    setError(null);
  }, []);

  const startFromExample = useCallback((cue: number) => {
    setBuild(buildAt(cue));
    contextRef.current = [
      { role: 'user', content: 'Which circuit is in this example?' },
      { role: 'assistant', content: exampleDescription(cue) },
    ];
  }, []);

  const reset = useCallback(() => {
    cancelActiveRequest();
    contextRef.current = [];
    setBuild(null);
    setSimulation(null);
    setDisplayedResponse(null);
  }, [cancelActiveRequest]);

  return {
    error,
    build,
    simulation,
    runLocal,
    responseKey,
    displayedResponse,
    guardDailyLimit,
    cancelActiveRequest,
    clearDisplayedResponse,
    submit,
    startFromExample,
    reset,
  };
}
