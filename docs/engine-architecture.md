# Voice interaction architecture

Each spoken question produces one structured answer. The card, optional captions and speech use
that answer. The prerecorded example runs separately.

```mermaid
flowchart LR
  Mic["Live microphone"] --> RT["WebRTC transcription"]
  Mic -->|WebRTC unavailable| Pauses["Local pause detection"]
  Pauses --> Transcribe["/api/transcribe"]
  Clip["One recording"] --> Transcribe
  RT --> Turn["Completed transcript"]
  Transcribe --> Turn
  Turn --> Command{"Local command?"}
  Command -->|yes| Controls["Replay, stop, captions or end"]
  Command -->|no| Chat["/api/chat"]
  Chat --> Contract["Decode StructuredResponse"]
  Contract --> Card["Current answer"]
  Contract --> Context["In-memory follow-up context"]
  Contract --> Speech["Bounded speech text"]
  Speech --> TTS["/api/speech"]
  TTS --> Audio["PCM playback"]
  Card -->|"imageBlock"| Images["Image resolution"]
```

## Input paths

- **Play example** uses bundled AI voices and timed visuals. Playback needs no microphone, API
  request or conversation turn. Starting live voice from the example stops playback and adds a
  brief description of the current scene to the session for spoken follow-ups.
- **Tap to talk** opens the microphone with permission. `/api/realtime/session` checks the
  origin and rate limit before issuing a short-lived, non-cacheable client secret.
  The browser posts its WebRTC offer to OpenAI at `/v1/realtime/calls?intent=transcription`.
  Omitting the intent can cause a model-required error even with a transcription secret.
  The session uses far-field noise reduction and semantic voice activity detection.
  `hooks/useVoiceInteraction.ts` matches events by `item_id`, displays optional partial captions
  and accepts a completed transcript only once.
- **Live HTTPS** takes over when WebRTC is missing, fails negotiation, exceeds a 6.5-second
  setup budget or disconnects. The app closes the peer and keeps the original microphone
  and audio context. `public/voice-frames.js` captures mono PCM. A short rolling buffer
  preserves the start of the utterance. After 800 ms of quiet, `hooks/https-input.ts`
  sends one WAV to `/api/transcribe`, sharing its request limits with recorded questions.
  No unfinished WebRTC turn is resent. The same turn tracker accepts the completed transcript.
  Mute clears buffered frames and aborts pending transcription. End or page hide also stops
  the track. Server configuration, origin and session limit errors remain visible.
- **Recording fallback** uses `MediaRecorder` when live voice fails. By default the browser holds
  one clip for Send recording or Discard. Opting into Hands-free allows one automatic upload
  after sustained, varying input followed by a pause. A manual stop or the 30-second limit
  leaves the clip for review. The detector measures signal level and cannot identify speech.
  `/api/transcribe` checks origin, rate limits, size (4 MiB), media type and file signatures
  before sending WebM, MP4 or WAV to OpenAI. Its response contains the transcript only.

When the user checks **Keep listening after replies** and starts Hands-free, the shell
waits for successful speech playback before mounting a fresh recorder. After 550 ms it
checks that the page is visible and capture is still enabled. End, interruption and
failed playback cancel automatic capture. The preference stays in memory for this session.

## Turn ownership and validation

Whole control phrases are handled by `lib/ai/voice-commands.ts` after transcription.
`lib/ui/led-build.ts` handles the fixed 5 V LED demonstration. A spoken request to start
the build, a matching example cue or a matching red LED calculation (330 Ω or 1 kΩ)
activates it. Only complete commands change the step, color or resistance. Each edit
produces a structured response with a spoken summary and circuit details for follow-ups.
These edits skip chat and still use speech synthesis. Other questions use the chat flow.

1. `useConversationState` submits the cleaned question with recent messages and `inputMode: "voice"`.
   Optional `transcriptMeta` is untrusted diagnostic data. The browser's 45-second deadline covers
   the request and response body. A new spoken turn cancels the previous request and playback.
2. `/api/chat` validates and sanitizes the input. Matching mains safety, simple LED resistor and
   photo requests can return deterministic responses. Other questions use structured generation,
   normalization and server validation. The browser decodes every successful payload with the
   shared Zod contract before updating the display, usage counter, context or speech.
3. Successful turns retain up to four complete question and answer-summary pairs in memory.
   A daily usage counter can persist in local storage. Ending the session or hiding the page
   clears conversation context. A stale, aborted or duplicate result cannot replace the active answer.
4. Speech derives from the validated response, including safety warnings. `/api/speech` accepts
   a same-origin JSON body containing only `text` (up to 600 characters and 4 KiB per request).
   `hooks/speech-playback.ts` checks the stream format and schedules 24 kHz PCM through Web Audio.
   Replay requests speech again for the current answer without submitting a chat turn. A speech
   failure leaves the card visible.
5. Muting discards an open input turn and leaves answer generation and playback alone. Ending,
   hiding or unmounting stops capture and playback, aborts outstanding work and releases tracks,
   connections and timers. Late callbacks must check ownership before updating the UI.

## Images and safety

Photo cards can show an attributed bundled reference while remote results load. The search
service distinguishes `ready`, `possible` and `empty`. Provider or transport failure is
`unavailable`. Only confident, proxy-compatible results enter the long-lived cache. The image
proxy checks HTTPS host policy, public DNS, byte limits, media type and raster signatures.
The renderer can retain a working thumbnail, promote reserve candidates or offer a labelled
local photo or diagram. See `public/references/credits.json` for photo credits.

Keep safety guidance visible on the card and in the speech projection. Mains electrical work,
structural changes, batteries, fire risks and code compliance require planning guidance and
licensed-professional advice where appropriate.

## Verification

Run `npm run validate`, `npm test` and `npm run build` for web changes. Tests cover turn ownership,
cancellation, recording limits, response validation, warning retention, audio streaming and
image handling. Use the [quality loop](autoresearch-quality-loop.md) for answer changes and the
[release checks](deployment.md) for real microphone, playback and deployment verification.
