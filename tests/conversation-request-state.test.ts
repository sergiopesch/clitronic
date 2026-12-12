import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_MESSAGES } from '@/app/api/chat/constants';
import { isValidConversation } from '@/app/api/chat/security';
import type { ChatMessage } from '@/app/api/chat/types';
import {
  appendTurn,
  dailyUsage,
  isActiveRequest,
  requestVoiceAnswer,
} from '@/hooks/conversation-request-state';
import { maybeBuildLedResistorFallback } from '@/lib/ai/led';

test('only the current non-aborted conversation request owns state updates', () => {
  const first = new AbortController();
  const second = new AbortController();

  assert.equal(isActiveRequest(first, first), true);
  assert.equal(isActiveRequest(second, first), false);
  second.abort();
  assert.equal(isActiveRequest(second, second), false);
});

test('spoken follow-ups retain recent complete turns with card facts and no raw responses', () => {
  const led = maybeBuildLedResistorFallback('Resistor for a red LED on 5V at 10mA?', 'voice');
  assert.ok(led);
  let context: ChatMessage[] = [];
  for (let i = 0; i < 20; i++) context = appendTurn(context, 'Question ' + i, led);
  const messages = [...context, { role: 'user', content: 'What if I have a 470 ohm resistor?' }];
  assert.ok(isValidConversation(messages));
  assert.ok(messages.length <= MAX_MESSAGES);
  assert.equal(messages.at(-3)?.content, 'Question 19');
  assert.match(messages.at(-2)?.content ?? '', /330 Ω/);
  assert.doesNotMatch(JSON.stringify(messages), /Question 0|"structured"/);
});

test('a fresh day clears the browser limit and missing storage cannot decrease current usage', () => {
  const current = { date: 'today', count: 20 };
  assert.deepEqual(dailyUsage(JSON.stringify(current), null, 'today'), current);
  for (const saved of [
    null,
    'broken',
    '{"date":"today","count":-1}',
    '{"date":"today","count":"42"}',
  ]) {
    assert.deepEqual(dailyUsage(saved, current, 'today'), current);
  }
  assert.deepEqual(dailyUsage(JSON.stringify(current), current, 'tomorrow'), {
    date: 'tomorrow',
    count: 0,
  });
});

const request = {
  inputMode: 'voice' as const,
  messages: [{ role: 'user' as const, content: 'What does a diode do?' }],
};

test('chat deadline includes a stalled response body', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const controller = new AbortController();
  let streamStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    streamStarted = resolve;
  });
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    return new Response(
      new ReadableStream({
        start(stream) {
          stream.enqueue(new TextEncoder().encode('{'));
          init.signal?.addEventListener('abort', () => stream.error(init.signal?.reason), {
            once: true,
          });
          streamStarted();
        },
      })
    );
  });
  const pending = requestVoiceAnswer(request, controller);
  await started;
  t.mock.timers.tick(45_000);
  await assert.rejects(pending, /took too long/);
  assert.equal(controller.signal.aborted, true);
});

test('an interrupted question stays cancelled even if the old response arrives later', async (t) => {
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async () => {
    controller.abort();
    return Response.json({
      intent: 'late',
      mode: 'text',
      text: 'Late answer',
      ui: null,
      behavior: null,
    });
  });
  await assert.rejects(requestVoiceAnswer(request, controller), { name: 'AbortError' });
});

test('a server error does not expose internal details to the voice UI', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: 'private provider details' }, { status: 502 })
  );
  await assert.rejects(
    requestVoiceAnswer(request, new AbortController()),
    /^Error: Could not get an answer\. Please try again\.$/
  );
});
