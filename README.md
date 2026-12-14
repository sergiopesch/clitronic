# Clitronic

Clitronic is a voice-first demo for learning electronics. Ask a question aloud. You can turn on
**Captions** to read along. The reply pairs a short spoken explanation with a visual answer,
such as a resistor calculation, a pinout or a wiring diagram.

## Try the demo

Choose **Tap to talk**, allow the microphone and ask your own question as soon as
**Listening** appears. The session opens silently with no circuit or example in the conversation.
Try “What is voltage?” or “Show me a square wave.”

### Simulations

Tap any simulation to explore without microphone access, credentials or API calls. Use
**Tap to talk** inside a simulation to continue from its current state. In a live session
you can also say the title or tap a control to interrupt a reply.

- **Ohm’s law** displays an ideal voltage source and resistor. Try “Double the voltage”
  and then “Double the resistance.” Compare current before and after each change.
- **Waveforms** plots one second of a sine, square or triangle wave. Try “Double the
  frequency.” Watch the period shrink while the peak voltage remains the same.
- **LED circuit** shows a simulated breadboard. Try “Make it blue,” “Make it brighter,”
  “Make it blink” and “Blink faster.” Watch the resistor bands and current change.

The LED circuit’s scope sweeps across two seconds. At 1 Hz the LED is on for half a second, then off
for half a second. At 2 Hz each pulse is 250 ms. The displayed peak current flows during
the high part of the cycle. Blinking comes from the simulated switching supply. The same
LED and resistor wired to steady 5 V would stay lit. Reduced motion keeps the trace static.

Each browser gets **one 60-second live window every 24 hours**. It starts after microphone
access and audio setup succeed. The countdown continues if you leave, mute or reload.
At zero, live capture, playback and pending work stop. Continue exploring by touch. **Play example** stays free and unlimited.

Open **How it works** with the question mark and choose **Play example** for a 63-second conversation between two AI voices. The example
runs without a microphone or an API key. Watch what happens to a red LED on a 5 V supply
when the series resistor changes from 330 Ω to 1 kΩ. The estimated current falls from
9.1 mA to 3 mA, assuming a 2 V LED drop. The glow illustrates the difference in current.
It is not a brightness measurement. Check the actual LED’s forward voltage and continuous
current rating before building.

The second half shows how to place the parts on a breadboard. Tap the orb to pause,
resume or replay. Use the arrows to revisit a step or drag the waveform to compare resistors.
Choose **Tap to talk** during the example to ask about the circuit on screen. Try
“Why did it get dimmer?” after the resistor changes.

You can also drive the build by voice. Choose **Tap to talk** and try this sequence.

1. Say “Show me the LED build” to start with the power off.
2. Say “Next step” to add a part. Try “Go back” or “Step six” to jump to the lit LED.
3. Say “Make it blue” to see 1.8 mA with 1 kΩ. Say “Make it brighter” to try 330 Ω at 5.5 mA.
4. Say “Show the circuit” to check the values, then “End session” to release the mic.

These controls use a fixed 5 V demonstration with assumed LED drops of 2 V for red,
2.2 V for green and 3.2 V for blue. The browser handles the commands after transcription.
Open-ended questions still go through the usual chat flow.

If the transcription service rejects its credentials or becomes unavailable, the timer
switches to **Guided LED**. Keep using short English commands like “Make it blue,”
“Make it brighter,” “Show the circuit” and “End session.” This mode uses a small
[SoundSwallower](https://github.com/ReadAlongs/SoundSwallower) recognizer on the server.
It only understands the LED demo controls. General questions and the separate recording
option require a working provider key.

To ask your own question, choose **Tap to talk** on the home screen, allow microphone
access and pause when you finish speaking. Try these questions in sequence.

1. “What resistor should I use for a red LED on five volts at ten milliamps?”
2. “What does that resistor do?”
3. “Show me a breadboard.”

You can interrupt a reply by speaking again. Muting the microphone leaves the answer
playing. Say “repeat that,” “stop speaking,” “show captions,” “hide captions” or
“end session.” The app handles these commands after transcription without calling chat.
**Replay** plays the bundled clip or uses speech synthesis again and keeps the current visual. **End**, Escape or
hiding the page releases the microphone and clears the conversation.

### How to speak

Wait for **Listening** and speak normally. Clitronic detects pauses in your browser. A pause of 480 to 720 milliseconds, depending on utterance length, sends one question through
`/api/transcribe`. Captions arrive after the pause. You can still interrupt an answer,
mute the mic or say “end the session.” Background noise can trigger a question.

### When live voice is unavailable

On iPhone, open the site directly in Safari. If microphone access was denied, open
the page menu in the address bar, choose **Website Settings**, set **Microphone** to
**Allow**, and tap **Retry live voice**. If the microphone is busy, end other calls.
If you see the network limit or an expired minute, check the displayed retry time or
use **Try by touch**. Changing microphone settings cannot extend a demo window.

Supported browsers offer two ways to record a question.

- **Record a question** keeps the clip in the browser until you select **Send recording**.
  Stop the recording or let it finish after 30 seconds. **Discard** clears the unsent clip.
- **Hands-free** opts into sending one clip automatically after sustained sound followed by
  a pause. Background noise can trigger it. Stopping manually or reaching the time limit
  leaves the clip for you to send or discard.

For a conversation, check **Keep listening after replies** before choosing **Hands-free**.
This is off by default. The mic closes while Clitronic answers and reopens after a successful
spoken reply. Each pause sends a separate recording. Choose **Close** or **End** to finish.
Hiding the page also ends the session.

Both modes send each submitted clip to `/api/transcribe` for OpenAI transcription. The resulting question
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

Open [http://localhost:3000](http://localhost:3000) and select a simulation.
Use the same hostname in the browser and server command so the app's same-origin checks
succeed.

For live questions, create `.env.local` from [`.env.example`](./.env.example) if one
doesn't already exist. Set `OPENAI_API_KEY` there or in the server environment, then
restart the server. Keep credentials server-side. Never commit `.env.local` or use a
`NEXT_PUBLIC_` prefix for a secret.

Use HTTPS or localhost and allow first-party cookies. Live voice uses Web Audio.
If AudioWorklet is unavailable or stalls on startup, a compatibility audio processor
takes over automatically where supported. Recording requires a supported `MediaRecorder` format, microphone permission
and the same server key. The server accepts WebM, MP4 and WAV audio up to 4 MiB.

## How a live answer works

1. The browser starts a signed demo window at `/api/demo` and sends individual speech
   turns over HTTPS to `/api/transcribe`. Recognized simulation commands use
   bundled AI speech. Only provider transcription uses credits for those commands.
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

The app keeps conversation context in memory and uses browser storage for chat usage
counts. Server rate limits and image caches are local to each running process.
New windows are limited to three per minute and six per day per IP per running process.
Live turns and recorded questions share a limit of six transcription attempts per
minute and 30 per day per IP.

| Variable                                                 | Purpose                                                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `OPENAI_API_KEY`                                         | Required for live transcription, recorded questions, model answers and speech |
| `OPENAI_SAFETY_ID_SECRET`                                | Optional server key for stable safety identifiers                             |
| `BRAVE_API_KEY`                                          | Optional Brave image search                                                   |
| `DAILY_RATE_LIMIT`                                       | Daily chat requests per IP, default 20                                        |
| `IMAGE_SEARCH_MINUTE_LIMIT` / `IMAGE_SEARCH_DAILY_LIMIT` | Image searches per IP, defaults 30 and 300                                    |
| `IMAGE_PROXY_MINUTE_LIMIT` / `IMAGE_PROXY_DAILY_LIMIT`   | Image fetches per IP, defaults 120 and 1,000                                  |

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
