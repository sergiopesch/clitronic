# Voice interaction architecture

Each spoken question produces one structured answer. The card, optional captions and speech use
that answer. The prerecorded example runs separately.

```mermaid
flowchart LR
  Mic["Live microphone"] --> Pauses["Local pause detection"]
  Pauses --> Transcribe["/api/transcribe"]
  Clip["One recording"] --> Transcribe
  Transcribe --> Turn["Completed transcript"]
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
- **Tap to talk** opens the microphone with permission. After audio setup, `/api/demo`
  issues a signed HTTP-only cookie. A retry gets the remaining time. The browser plays a
  local greeting with a red LED build ready for “make it blue.” The example handoff
  keeps its own circuit. The greeting and two suggested LED replies use local MP3s.
- **Live input** uses `public/voice-frames.js` to capture mono PCM. A short rolling buffer
  preserves speech onset. After 800 ms of quiet, `hooks/https-input.ts` sends one WAV
  to `/api/transcribe`. Mute discards unfinished audio and cancels pending transcription.
  The turn tracker accepts a completed transcript once. End and page hide release the mic.
- **Expiry** stops the microphone, recordings, playback and pending requests at 60 seconds.
  Before model generation, paid speech or transcription the server verifies the signed start
  time and sets a matching request deadline. The example works independently of the timer.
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
