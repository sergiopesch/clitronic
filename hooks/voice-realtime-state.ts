export type VoiceTeardownSnapshot = {
  finalTranscript: string;
  inputLevel: number;
  outputLevel: number;
  sessionReady: boolean;
};

export type VoiceStartAttempt = {
  controller: AbortController;
};

export type VoiceEvent = { id: string; guided?: boolean } & (
  { type: 'started' | 'stopped' | 'failed' } | { type: 'completed'; transcript: string }
);

export type VoiceTurnTracker = {
  activeItemId: string | null;
  completedItemIds: Set<string>;
};

export function createVoiceTurnTracker(): VoiceTurnTracker {
  return {
    activeItemId: null,
    completedItemIds: new Set(),
  };
}

export function startVoiceTurn(tracker: VoiceTurnTracker, itemId: string | undefined): boolean {
  const normalizedItemId = itemId?.trim();
  if (!normalizedItemId) return false;
  if (tracker.activeItemId === normalizedItemId || tracker.completedItemIds.has(normalizedItemId)) {
    return false;
  }
  tracker.activeItemId = normalizedItemId;
  return true;
}

export function isActiveVoiceTurn(tracker: VoiceTurnTracker, itemId: string | undefined): boolean {
  return Boolean(itemId && tracker.activeItemId === itemId);
}

export function canAcceptVoiceTurnEvent(
  tracker: VoiceTurnTracker,
  itemId: string | undefined
): boolean {
  return Boolean(
    itemId && isActiveVoiceTurn(tracker, itemId) && !tracker.completedItemIds.has(itemId)
  );
}

export function canStartVoiceInputTurn(isMuted: boolean, trackEnabled: boolean): boolean {
  return !isMuted && trackEnabled;
}

export type VoiceMuteAction = 'discard-input' | 'go-idle' | 'preserve-output';

export function getVoiceMuteAction(voiceState: string): VoiceMuteAction {
  if (voiceState === 'capturing' || voiceState === 'transcribing') return 'discard-input';
  if (voiceState === 'listening') return 'go-idle';
  return 'preserve-output';
}

export type VoicePrimaryStopAction = 'interrupt-output' | 'stop-session';

export function getVoicePrimaryStopAction(voiceState: string): VoicePrimaryStopAction {
  return voiceState === 'processing' || voiceState === 'speaking'
    ? 'interrupt-output'
    : 'stop-session';
}

export function completeVoiceTurn(tracker: VoiceTurnTracker, itemId: string | undefined): boolean {
  if (!canAcceptVoiceTurnEvent(tracker, itemId) || !itemId) {
    return false;
  }
  tracker.completedItemIds.add(itemId);
  while (tracker.completedItemIds.size > 32) {
    const oldest = tracker.completedItemIds.values().next().value;
    if (!oldest) break;
    tracker.completedItemIds.delete(oldest);
  }
  return true;
}

export function invalidateVoiceTurn(tracker: VoiceTurnTracker): void {
  tracker.activeItemId = null;
}

export function createVoiceStartAttempt(): VoiceStartAttempt {
  return { controller: new AbortController() };
}

export function isActiveVoiceStartAttempt(
  current: VoiceStartAttempt | null,
  candidate: VoiceStartAttempt
): boolean {
  return current === candidate && !candidate.controller.signal.aborted;
}

export function canToggleVoiceMute(
  voiceState: string,
  isMuted: boolean,
  isLocked: boolean
): boolean {
  if (isLocked) return false;
  if (['requesting_mic', 'starting_voice'].includes(voiceState)) return false;
  if (isMuted) return true;
  return !['idle', 'error'].includes(voiceState);
}

export function shouldIgnoreVoiceStartFailure(
  current: VoiceStartAttempt | null,
  candidate: VoiceStartAttempt
): boolean {
  return !isActiveVoiceStartAttempt(current, candidate);
}

export function createVoiceTeardownSnapshot(): VoiceTeardownSnapshot {
  return {
    finalTranscript: '',
    inputLevel: 0,
    outputLevel: 0,
    sessionReady: false,
  };
}
