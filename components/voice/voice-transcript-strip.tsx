'use client';

import { memo } from 'react';

// Partial input already arrives word by word. Keep the complete answer
// readable even if speech is interrupted or playback is unavailable.
export const VoiceTranscriptStrip = memo(function VoiceTranscriptStrip({
  userText,
  agentText,
  userStreaming,
}: {
  userText: string;
  agentText: string;
  userStreaming: boolean;
}) {
  return (
    <div className="voice-captions" aria-live="polite" aria-busy={userStreaming}>
      {userText && (
        <p>
          <span className="sr-only">You said </span>
          {userText}
        </p>
      )}
      {agentText && (
        <p>
          <span className="sr-only">Clitronic said </span>
          {agentText}
        </p>
      )}
    </div>
  );
});
