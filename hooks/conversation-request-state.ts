import { MAX_MESSAGES } from '@/app/api/chat/constants';
import type { ChatMessage, TranscriptMeta } from '@/app/api/chat/types';
import { serializeStructuredResponseContext } from '@/lib/ai/conversation-context';
import type { StructuredResponse } from '@/lib/ai/response-schema';

export function isActiveRequest(
  current: AbortController | null,
  candidate: AbortController
): boolean {
  return current === candidate && !candidate.signal.aborted;
}

// Reserve one slot for the next question, keeping only complete question/answer pairs.
const contextSize = 2 * Math.floor((MAX_MESSAGES - 1) / 2);

export function appendTurn(
  context: ChatMessage[],
  question: string,
  response: StructuredResponse
): ChatMessage[] {
  return [
    ...context,
    { role: 'user' as const, content: question },
    { role: 'assistant' as const, content: serializeStructuredResponseContext(response) },
  ].slice(-contextSize);
}

export type Usage = { date: string; count: number };

export function dailyUsage(raw: string | null, previous: Usage | null, date: string): Usage {
  const count = previous?.date === date ? previous.count : 0;
  if (raw) {
    try {
      const saved = JSON.parse(raw);
      if (saved?.date === date && Number.isSafeInteger(saved.count) && saved.count > count) {
        return { date, count: saved.count };
      }
    } catch {
      // Ignore corrupt counters, keeping successful turns from this session.
    }
  }
  return { date, count };
}

type VoiceRequest = {
  messages: ChatMessage[];
  inputMode: 'voice';
  transcriptMeta?: TranscriptMeta;
};
const timeoutMessage = 'The answer took too long. Please ask again.';

export async function requestVoiceAnswer(
  request: VoiceRequest,
  controller: AbortController
): Promise<StructuredResponse> {
  // Allow one server retry. Keep the deadline active while reading the body as well.
  const timeout = setTimeout(() => controller.abort(new Error(timeoutMessage)), 45_000);
  // Fetch the validator in parallel with the first open-ended question.
  // The microphone and fixed LED demo never need to download the schema.
  let contract: typeof import('@/lib/ai/response-contract');
  let response: Response;
  let payload: unknown;
  try {
    [contract, response] = await Promise.all([
      import('@/lib/ai/response-contract'),
      fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: controller.signal,
      }),
    ]);
    payload = await response.json().catch(() => null);
  } catch {
    if (controller.signal.aborted) throw controller.signal.reason;
    throw new Error('Could not connect. Check your connection and try again.');
  } finally {
    clearTimeout(timeout);
  }
  if (controller.signal.aborted) throw controller.signal.reason;
  if (response.status === 504) throw new Error(timeoutMessage);
  if (response.status === 429)
    throw new Error('Too many requests. Please wait a moment and try again.');
  if (!response.ok) throw new Error('Could not get an answer. Please try again.');
  return contract.decodeStructuredResponse(payload);
}
