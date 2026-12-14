# Voice demo interaction guide

The home screen has two actions. The cyan **Tap to talk** orb starts live voice.
**Play example** plays a bundled recording without microphone access or API calls.
Keep the Clitronic wordmark, dark background and cyan accents consistent across both paths.

## Playing the example

The two AI voices demonstrate a red LED on a 5 V supply in about 63 seconds. Assuming a 2 V
forward drop, a 330 Ω series resistor gives about 9.1 mA. Changing it to 1 kΩ reduces the
current to 3 mA. Keep the circuit, current and captions synchronized with the audio when
the listener seeks on the waveform, uses the step arrows, pauses, resumes or replays.

At 0:31 the view switches to a six-step breadboard demonstration. On this board each
numbered column connects A through E. With power off, the resistor goes from E3 to E10,
the LED’s long leg goes in C10 and its short leg in C12. The 5 V wire goes to A3 and
ground to A12. Check the polarity and current rating before switching on. Only the final
step lights the LED. Moving back must remove the glow and restore the correct parts.

**Tap to talk** during the example stops the audio and carries a brief description of the
visible scene into the live session. Check that “Why did it get dimmer?” after the change
has enough context. In the build, say “next step,” “go back” or “step six.” Say “make it
blue” and “make it brighter” to change the LED and resistor. Check that the spoken current,
resistor bands and displayed estimate agree. Say “show the circuit” to compare the two views.
Closing the example or hiding the page stops playback.

## Asking a question

- After microphone permission and audio setup, play the short greeting and show the
  live countdown. The mic stays open for interruptions. At zero stop all live activity
  and offer the free example.
  A pause ends the question. The first answer should be readable with **Captions** off.
- The orb shows what it does at each stage. During an answer the user can interrupt by
  speaking again or tapping the orb. Muting affects microphone input only.
- **Captions** shows the current question and spoken answer. Replaying the answer keeps
  its card and makes no new chat request. Spoken follow-ups use recent turns in memory.
- “Repeat that,” “stop speaking,” “show captions,” “hide captions” and “end session” are
  local commands after transcription. The app still uses speech synthesis to replay a reply.
- **End**, pressing Escape or hiding the page releases the microphone, stops audio and
  clears the session.

## Recording when live voice fails

On supported browsers, **Record a question** captures up to 30 seconds. Show the mic level
and remaining time. Leave the clip in the browser for **Send recording** or **Discard**.
**Retry live voice** starts a new connection attempt.

**Hands-free** sends one question by default. Explain before capture that a sustained,
varying signal followed by a pause sends the clip to OpenAI for transcription. A manual stop
or timeout still leaves the user in control. Discarding or hiding the page clears unsent audio.

**Keep listening after replies** starts unchecked. When selected with **Hands-free**, each
pause sends a separate clip. Release the mic before answering. Show that listening will
resume and offer a way to end the session. Interrupting speech, playback failure, a manual
stop or a timeout must cancel automatic listening.

## Visual answers and accessibility

- Use `CardHeader` and `CountBadge` from `components/ui/card-layout.tsx` for titles and counts.
  Keep the result and units easy to scan. Label library photos and diagrams clearly.
- Show the first five wiring steps or troubleshooting checks with a toggle for the remainder.
  **Copy steps** includes the full wiring sequence. Keep `SafetyCallout` and all wiring warnings
  visible above collapsed content.
- Keep mains electrical, fire, battery, structural and code-compliance advice at the planning
  level. Recommend licensed professionals where appropriate.
- Check labels, keyboard navigation, visible focus, reduced motion and narrow screens. Provide
  accessible names for icon controls and text equivalents for circuit values and playback state.
  Keep the orb and session controls reachable without horizontal scrolling.
