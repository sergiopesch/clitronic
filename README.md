# Clitronic

Clitronic is a voice demo for building electronics. Ask a question aloud. You can turn on
**Captions** to read along. The reply pairs a short spoken explanation with a visual answer,
such as a resistor calculation, a pinout or a wiring diagram.

## Try the demo

Choose **Play example** for a 28-second conversation between two AI voices. The example
runs without a microphone or an API key. Watch what happens to a red LED on a 5 V supply
when the series resistor changes from 330 Ω to 1 kΩ. The estimated current falls from
9.1 mA to 3 mA, assuming a 2 V LED drop. The glow illustrates the difference in current.
It is not a brightness measurement. Check the actual LED’s forward voltage and continuous
current rating before building.

Tap the orb to pause, resume or replay. Drag the waveform to compare the two resistors.
Choose **Tap to talk** during the example to ask about the circuit on screen. Try
“Why did it get dimmer?” after the resistor changes.

To ask your own question, choose **Tap to talk** on the home screen, allow microphone
access and pause when you finish speaking. Try these questions in sequence.

1. “What resistor should I use for a red LED on five volts at ten milliamps?”
2. “What does that resistor do?”
3. “Show me a breadboard.”

You can interrupt a reply by speaking again. Muting the microphone leaves the answer
playing. Say “repeat that,” “stop speaking,” “show captions,” “hide captions” or
“end session.” The app handles these commands after transcription without calling chat.
**Replay** uses speech synthesis again and keeps the current visual. **End**, Escape or
hiding the page releases the microphone and clears the conversation.

### When live voice is unavailable

Supported browsers offer two ways to record one question.

- **Record a question** keeps the clip in the browser until you select **Send recording**.
  Stop the recording or let it finish after 30 seconds. **Discard** clears the unsent clip.
- **Hands-free** opts into sending one clip automatically after sustained sound followed by
  a pause. Background noise can trigger it. Stopping manually or reaching the time limit
  leaves the clip for you to send or discard.

Both send the clip to `/api/transcribe` for OpenAI transcription. The resulting question
uses the same answer flow. Choose **Retry live voice** to reconnect.

## Run locally

Use Node.js 24 and npm. The repository includes `.nvmrc` and `.node-version`.

```bash
git clone https://github.com/sergiopesch/clitronic.git
cd clitronic
nvm use
npm ci
npm run dev -- --hostname localhost --port 3000
```

Open [http://localhost:3000](http://localhost:3000) and select **Play example**.
Use the same hostname in the browser and server command so the app's same-origin checks
succeed.

For live questions, create `.env.local` from [`.env.example`](./.env.example) if one
doesn't already exist. Set `OPENAI_API_KEY` there or in the server environment, then
restart the server. Keep credentials server-side. Never commit `.env.local` or use a
`NEXT_PUBLIC_` prefix for a secret.

Use HTTPS or localhost for microphone access. Live voice requires WebRTC and a connection
to OpenAI. Recording requires a supported `MediaRecorder` format, microphone permission
and the same server key. The server accepts WebM, MP4 and WAV audio up to 4 MiB.

## How a live answer works

1. The browser obtains a short-lived client secret from `/api/realtime/session` and streams
   microphone audio to OpenAI Realtime over WebRTC. Realtime transcribes the question and
   detects the end of a turn.
2. The app uses the completed transcript and recent conversation context to answer the
   question. [LED calculations](./lib/ai/led.ts) handle simple, unambiguous indicator circuits.
   [The chat route](./app/api/chat/route.ts) handles other questions, including photo requests
   and structured model responses.
3. The server and browser share a [response contract](./lib/ai/response-contract.ts).
   [The renderer](./components/ui/ui-renderer.tsx) selects a card for the answer.
   [The speech formatter](./lib/ai/voice-presentation.ts) derives a concise summary from
   the same answer. `/api/speech` streams AI-generated audio for that summary.
4. A new turn cancels stale requests and playback. Ending the session or hiding the tab
   releases the microphone.

Cards cover specifications, comparisons, explanations, recommendations, troubleshooting,
calculations, pinouts, charts, wiring and images. Image answers can use diagrams or photos.
Photo search uses Wikimedia Commons and optionally Brave. When a remote image can't be
displayed, the app can show a matching [bundled reference](./public/references/credits.json)
for supported subjects.

The web app uses Next.js 16, React 19 and Tailwind CSS 4. The active OpenAI model names
and voice settings are in [`lib/ai/openai-config.ts`](./lib/ai/openai-config.ts).

## Configuration

The app keeps conversation context in memory and uses browser storage for demo usage
counts. Server rate limits and image caches are local to each running process.
The recording endpoint allows six transcription attempts per minute and 30 per day per IP.

| Variable                                                         | Purpose                                                                       |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `OPENAI_API_KEY`                                                 | Required for live transcription, recorded questions, model answers and speech |
| `OPENAI_SAFETY_ID_SECRET`                                        | Optional server key for stable safety identifiers                             |
| `BRAVE_API_KEY`                                                  | Optional Brave image search                                                   |
| `DAILY_RATE_LIMIT`                                               | Daily chat requests per IP, default 20                                        |
| `REALTIME_SESSION_MINUTE_LIMIT` / `REALTIME_SESSION_DAILY_LIMIT` | Client secret requests per IP, defaults 12 and 120                            |
| `IMAGE_SEARCH_MINUTE_LIMIT` / `IMAGE_SEARCH_DAILY_LIMIT`         | Image searches per IP, defaults 30 and 300                                    |
| `IMAGE_PROXY_MINUTE_LIMIT` / `IMAGE_PROXY_DAILY_LIMIT`           | Image fetches per IP, defaults 120 and 1,000                                  |

See [deployment and key rotation](./docs/deployment.md) and [security](./SECURITY.md) before
hosting the demo publicly.

## Development

```bash
npm run validate       # TypeScript, lint and formatting checks
npm test               # Automated tests
npm run build          # Production build
npm run start -- --hostname localhost --port 3000
```

The optional CLI has its own dependencies. Its local component lookup works without
credentials. Its chat and image identification commands require `ANTHROPIC_API_KEY`.

```bash
npm --prefix cli ci
npm --prefix cli run start -- --help
npm --prefix cli run start -- info resistor
```

After installing both dependency sets, run `npm run release:check` for the web and CLI
checks, including production dependency audits. To evaluate changes to model or image
quality, see the [AutoResearch guide](./docs/autoresearch-quality-loop.md). Its evaluation
makes billable API requests and reads exported environment variables.

To add a visual card, run `npm run scaffold:component -- --name "Signal Meter" --kind chart`.
Follow the generated checklist to update the component registry, schema, validator, renderer
and prompt together. Check that the spoken summary matches the new card.

See the [roadmap](./ROADMAP.md) for the next demo checks.

## License

Code is available under the [MIT license](./LICENSE). Bundled photos retain their
[individual credits and licenses](./public/references/credits.json).
