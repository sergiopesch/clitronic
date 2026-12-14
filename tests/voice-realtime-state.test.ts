import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAcceptVoiceTurnEvent,
  canStartVoiceInputTurn,
  canToggleVoiceMute,
  completeVoiceTurn,
  createVoiceStartAttempt,
  createVoiceTeardownSnapshot,
  createVoiceTurnTracker,
  getVoiceMuteAction,
  getVoicePrimaryStopAction,
  isActiveVoiceStartAttempt,
  isActiveVoiceTurn,
  invalidateVoiceTurn,
  shouldIgnoreVoiceStartFailure,
  startVoiceTurn,
} from '@/hooks/voice-realtime-state';

test('a muted idle microphone can always be unmuted unless voice is locked', () => {
  assert.equal(canToggleVoiceMute('idle', true, false), true);
  assert.equal(canToggleVoiceMute('idle', false, false), false);
  assert.equal(canToggleVoiceMute('requesting_mic', false, false), false);
  assert.equal(canToggleVoiceMute('requesting_mic', true, false), false);
  assert.equal(canToggleVoiceMute('starting_voice', true, false), false);
  assert.equal(canToggleVoiceMute('listening', false, false), true);
  assert.equal(canToggleVoiceMute('listening', true, true), false);
});

test('only cancellation or replacement suppresses a voice startup failure', () => {
  const active = createVoiceStartAttempt();

  assert.equal(shouldIgnoreVoiceStartFailure(active, active), false);

  active.controller.abort();
  assert.equal(shouldIgnoreVoiceStartFailure(active, active), true);

  const replacement = createVoiceStartAttempt();
  assert.equal(shouldIgnoreVoiceStartFailure(replacement, active), true);
});

test('a cancelled voice startup cannot become current after a replacement starts', () => {
  const first = createVoiceStartAttempt();
  const second = createVoiceStartAttempt();

  assert.equal(isActiveVoiceStartAttempt(first, first), true);
  first.controller.abort();
  assert.equal(isActiveVoiceStartAttempt(first, first), false);
  assert.equal(isActiveVoiceStartAttempt(second, first), false);
  assert.equal(isActiveVoiceStartAttempt(second, second), true);
});

test('voice turns accept only the active realtime item and deduplicate completion', () => {
  const tracker = createVoiceTurnTracker();

  assert.equal(startVoiceTurn(tracker, 'item-a'), true);
  assert.equal(startVoiceTurn(tracker, 'item-a'), false);
  assert.equal(isActiveVoiceTurn(tracker, 'item-a'), true);
  assert.equal(isActiveVoiceTurn(tracker, 'item-b'), false);
  assert.equal(completeVoiceTurn(tracker, 'item-a'), true);
  assert.equal(canAcceptVoiceTurnEvent(tracker, 'item-a'), false);
  assert.equal(completeVoiceTurn(tracker, 'item-a'), false);
  assert.equal(startVoiceTurn(tracker, 'item-a'), false);

  assert.equal(startVoiceTurn(tracker, 'item-b'), true);
  assert.equal(isActiveVoiceTurn(tracker, 'item-a'), false);
  assert.equal(completeVoiceTurn(tracker, 'item-a'), false);
  assert.equal(completeVoiceTurn(tracker, 'item-b'), true);
});

test('voice turn invalidation rejects late transcript events', () => {
  const tracker = createVoiceTurnTracker();
  assert.equal(startVoiceTurn(tracker, undefined), false);
  assert.equal(startVoiceTurn(tracker, 'item-a'), true);

  invalidateVoiceTurn(tracker);

  assert.equal(isActiveVoiceTurn(tracker, 'item-a'), false);
  assert.equal(completeVoiceTurn(tracker, 'item-a'), false);
});

test('late speech-start events cannot create a turn while capture is muted or disabled', () => {
  assert.equal(canStartVoiceInputTurn(false, true), true);
  assert.equal(canStartVoiceInputTurn(true, true), false);
  assert.equal(canStartVoiceInputTurn(false, false), false);
  assert.equal(canStartVoiceInputTurn(true, false), false);
});

test('microphone mute discards open input without cancelling processing or speech output', () => {
  assert.equal(getVoiceMuteAction('listening'), 'go-idle');
  assert.equal(getVoiceMuteAction('capturing'), 'discard-input');
  assert.equal(getVoiceMuteAction('transcribing'), 'discard-input');
  assert.equal(getVoiceMuteAction('processing'), 'preserve-output');
  assert.equal(getVoiceMuteAction('speaking'), 'preserve-output');
  assert.equal(getVoiceMuteAction('error'), 'preserve-output');
});

test('stopping model output preserves the hot voice session', () => {
  assert.equal(getVoicePrimaryStopAction('processing'), 'interrupt-output');
  assert.equal(getVoicePrimaryStopAction('speaking'), 'interrupt-output');
  assert.equal(getVoicePrimaryStopAction('listening'), 'stop-session');
  assert.equal(getVoicePrimaryStopAction('capturing'), 'stop-session');
  assert.equal(getVoicePrimaryStopAction('starting_voice'), 'stop-session');
});

test('voice teardown snapshot clears UI state exposed by the hook', () => {
  assert.deepEqual(createVoiceTeardownSnapshot(), {
    finalTranscript: '',
    inputLevel: 0,
    outputLevel: 0,
    sessionReady: false,
  });
});
