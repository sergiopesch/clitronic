# Deployment and key rotation

Clitronic targets Node.js 24.x. Use the repository root and Next.js auto-detection on Vercel.
Install with `npm ci` and build with `npm run build`. On another Node host, serve the result
with `npm start` behind HTTPS.

## Runtime requirements

**How it works → Play example** needs the bundled assets only. It does not exercise server credentials.
For live and recorded questions, configure the following in the server's secret store.

- `OPENAI_API_KEY` enables live session creation, recorded transcription, model answers and
  speech. Never expose it through a `NEXT_PUBLIC_` variable, client bundle or logs.
- A long, random `OPENAI_SAFETY_ID_SECRET` keeps pseudonymous safety identifiers stable
  through key rotations. Without it, the API key doubles as the HMAC key.
- `BRAVE_API_KEY` enables optional Brave image search. Wikimedia and bundled references
  are available without a Brave key.

Use separate preview and production credentials and budgets where possible. Open the app
directly over HTTPS (or localhost for development). Keep browser and server origins aligned.
The app blocks framing and permits microphone use on its own origin. Live voice requires
microphone permission. Allow first-party cookies and let the
browser load `/voice-frames.js` as a same-origin AudioWorklet module and POST WAV audio to
`/api/transcribe`. The recording fallback requires
microphone permission and a supported `MediaRecorder` format. Preserve the 4 MiB request
limit for `/api/transcribe` and allow streaming PCM responses from `/api/speech`.

## Rotate an OpenAI key

1. Create a replacement key in the intended OpenAI project while the current key is active.
2. Replace `OPENAI_API_KEY` in local `.env.local` or the hosting secret store. Restart local
   servers and redeploy each affected environment so running processes pick up the change.
3. Verify a live question that requires model generation, the matching spoken answer and a
   recorded question. If the replacement fails, restore the previous key only if still valid.
4. Revoke the previous key and review provider usage.

If a key may have been exposed, revoke it immediately and complete the rotation with a new key.

## Release and rollback

**A merge or push to `main` can reach [production](https://clitronic.vercel.app) before CI
finishes.** Vercel auto-deploys independently of GitHub Actions. The current setup has no
required-check or environment approval gate. Run the complete local check on the reviewed
revision synchronized with `main` before pushing or merging.

```bash
nvm use
npm ci
npm --prefix cli ci
npm run release:check
```

This checks production dependencies, web validation, tests and build, plus CLI types, tests
and startup. GitHub CI checks pushes and pull requests targeting `main` and `master`. Run the
[credentialed quality loop](autoresearch-quality-loop.md) separately for answer changes.

1. In preview, verify example playback and seeking without microphone access. On a
   permission-enabled device start live voice from the example, ask a follow-up, enable captions,
   interrupt and replay a reply, then end the session. Check that the microphone closes.
2. Confirm voice opens directly to listening with no example or greeting. Verify the countdown. Ask two questions and
   check for one transcription per pause. Mute, end and verify microphone release. Then
   disable AudioWorklet. Check automatic live capture through the backup processor.
   Disable both processors to test manual recording, discard, send and the single-question
   Hands-free option. Enable **Keep listening after replies** and try “show me the LED build,”
   “next step” and “end session.” Verify that recording stops during replies and stays off
   after ending the session. Test rate limits and Wikimedia fallback in preview. Check that secrets
   are absent from client bundles and logs.
3. After promotion, monitor both the GitHub CI workflow and Vercel through completion.
   Verify the canonical URL with an LED calculation, a model-backed spoken answer and an
   image request. Monitor hosting errors and provider usage.
4. If CI, deployment or smoke checks fail, stop promotion and restore the last known-good
   Vercel deployment. Correct the issue in a new commit. Keep required provider keys active
   during application rollback unless a credential has been exposed.

## Abuse controls

The browser requests a 60-second window from `/api/demo` after microphone access.
A signed, HTTP-only, same-site cookie remembers the start for 24 hours. The server verifies
it before each paid request and propagates the remaining time to OpenAI. A visitor can
clear cookies or switch browsers. IP quotas help limit repeated starts but reset on process
restart and are separate across instances. Shared networks can hit them together. For a
global spend ceiling, configure provider limits and add a durable shared quota.

Use a trusted reverse proxy to strip incoming IP headers before setting a canonical client
address. The OpenAI safety identifier uses an HMAC of the best available client IP.

## Browser smoke test

Run `python3 scripts/voice-smoke.py` with Playwright and Chrome or Chromium installed against
the local production build. The optional `--production` switch targets the public deployment.
The manual **Production voice check** workflow runs the same check in Chrome. The synthetic
fixture says “Please make it blue.” The test verifies silent startup, timer, microphone input,
blue LED, 1.8 mA display, spoken reply and End control without chat or speech synthesis calls.
It then taps the blink and rate controls to verify the 1 Hz and 2 Hz traces and spoken
replies. After ending the session, it checks the half-hertz and steady states by touch
without any more API calls. Check the one-minute expiry separately with a fresh browser.
Confirm the mic closes and the last LED circuit remains available by touch.

Check the workflow annotations for **Provider transcription** or **Guided LED recognition**.
The second means only the fixed LED demo was verified. Check the production
`OPENAI_API_KEY`, model access and provider status before testing general questions.
Replace a rejected key in Vercel’s Production environment and redeploy. Never put the
key in a browser, workflow log or issue. The guided fallback processes short mono WAV
commands on the server using bundled English acoustic data and obeys the same signed
window and IP limits. Subsequent guided commands skip the provider for that connection.

The optional **conversation** input runs one additional synthetic ESP32 question
through transcription, chat and speech. Choose **webkit** for iPhone emulation
or **chromium** for Pixel emulation. The test requires the question to appear in
captions and a spoken answer about voltage levels to start before ending the call.
It fails on guided recognition. Run locally with `python3 scripts/mobile-voice.py`
or add `--webkit` after installing Playwright WebKit. Emulation supplies an audio
track. Check hardware permissions, the silent switch and Bluetooth on a real phone.

The same workflow checks seven recovery cases with API calls intercepted in the test.
Choose **webkit-recovery** to run only these checks without any billable requests.
Run `python3 scripts/mobile-recovery.py` locally. This covers permission denial, blocked
or missing AudioWorklet, a processor that never delivers samples, and normal capture.
A brief microphone interruption during each live case must recover. Two more cases hold
the demo response until the first question finishes, then check upload and cancellation.
The permission-denied check also exercises all three simulations without an API call. No API key is needed.

The live path waits for the first audio frame before claiming the signed minute.
After the mic is ready, the first question can be captured locally while the session request
is in flight. Upload waits for authorization. Cancel, failure and expiry discard pending audio.
Compare tap-to-listening separately from question onset to caption and answer playback.
The ESP32 fixture includes 5.7 seconds of audio. Playwright timing includes browser automation.
A completed turn is sent as 16 kHz mono PCM in a WAV container on standard mobile devices.
The compatibility path uses ScriptProcessorNode only when needed and available.
If a backup processor is available, it takes over after 480 ms without a first frame.
The recovery suite reports elapsed times from pointer input to click, microphone grant,
first frame and the listening UI inside the browser. The mock grant excludes time spent
reading a native permission sheet. It also verifies the processor used during simulated failures.
