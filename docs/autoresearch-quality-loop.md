# AutoResearch quality loop

Use this experiment to measure answer quality, safety, structured cards and image search.
Record a baseline before optimizing prompts, model selection, search, rendering or validation.
Keep each change small and compare the same tasks, model settings and provider configuration.
Preserve safety constraints, structured JSON and schema validation. Keep image results visible.

## What the score covers

`autoresearch/run_quality_harness.ts` sends 41 single-turn questions directly to the
`/api/chat` POST handler with `inputMode: "text"`. The harness validates each response and
calls the image-search service for `imageBlock` photo queries. The service ranks and deduplicates
candidates from Wikimedia and optional Brave search.

The browser sends completed live or recorded questions with `inputMode: "voice"`, recent
session context and optional transcript metadata. The harness bypasses the microphone, voice
prompt rules, transcription, context handoff, speech, playback and UI. It also skips browser
image loading, the image proxy and bundled reference photos. Follow the
[preview checks](deployment.md) to verify those paths on a device. The prerecorded LED
example consumes no API calls and provides no evidence about live answer quality.

## Run the experiment

Use Node.js 24 and install the root dependencies with `npm ci`. The runner reads exported
variables. Supply `OPENAI_API_KEY` through the environment or load a trusted, shell-compatible
local file in a subshell to avoid putting a key in command history.

```bash
(
  set -a
  . ./.env.local
  set +a
  bash autoresearch/run_quality_experiment.sh
)
```

With variables already exported, run `bash autoresearch/run_quality_experiment.sh` directly.
The evaluation is billable. The judge defaults to `gpt-5.5` unless `AUTORESEARCH_JUDGE_MODEL`
is set. Keep `BRAVE_API_KEY` availability consistent between runs. CI runs deterministic
checks only.

The runner executes `npm run validate`, `npm test` and `npm run build` before scoring.
`AUTORESEARCH_SKIP_BUILD=1` skips the build for local iteration. A missing OpenAI key stops
the run after preflight so a fallback-only run cannot become a baseline.

## Read the evidence

The runner sets `CLITRONIC_AUTORESEARCH=1` to enable internal `_autoresearch` diagnostics.
Keep this flag out of deployed environments. Compare raw output presence, JSON parsing,
normalized mode and component, model validation and issue paths with the final response.
A valid final card can come from a fallback after invalid model output. A deterministic
LED or mains safety response can also have no model output and `fallback_kind: "none"`.

Per-run logs, traces, outputs and task scores live under `autoresearch/runs/<timestamp>/`.
Scoring writes `autoresearch/latest_score.json` and appends to `autoresearch/results.jsonl`.
A completed run exits nonzero if any absolute threshold in `autoresearch/score_quality.ts`
is missed, even when the score improves on a previous run. Distinguish that outcome from
preflight or provider failure. Keep generated runs out of Git. Compare against
`autoresearch/accepted_score.json` and `autoresearch/accepted_run.txt` and document the
before and after scores in `autoresearch/QUALITY_RESEARCH_LOG.md`.
