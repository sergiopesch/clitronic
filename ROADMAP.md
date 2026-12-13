# Clitronic roadmap

Clitronic focuses on one interaction. Ask a question about an electronics build, hear the
answer and see the relevant details on a card. The home screen offers **Tap to talk** and
**Play example**. The example demonstrates the experience without a live connection to OpenAI.

## Next checks

| Priority             | What to check                                                                                                      | Passing result                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| First visit          | Play the LED example before granting microphone permission or configuring a server key.                            | Seeking from 330 Ω to 1 kΩ updates the glow, bands and current together. No microphone prompt or AI request appears.         |
| Live conversation    | Ask about a board, then say “Show me one.”                                                                         | Captions reflect the spoken question and the visual matches the board under discussion.                                      |
| Interruption         | Start another question during a reply. Mute, unmute and end the session.                                           | Old speech stops on interruption. Mute affects input only. Ending the session releases the microphone.                       |
| Recording fallback   | Disable WebRTC and AudioWorklet in a browser that supports recording. Try both **Discard** and **Send recording**. | Manual recording waits for Send. Hands-free sends once by default. The resulting answer uses the usual card and speech flow. |
| Electronics accuracy | Compare spoken and displayed units, values, part numbers and safety notes.                                         | The summary agrees with the card and important warnings remain visible.                                                      |

## Follow-up checks

- Jump to the last step in the example and start voice. Say “make it blue” and “make it
  brighter.” Check that 1.8 mA changes to 5.5 mA and the board stays visible.
- Enable **Keep listening after replies** with Hands-free. Check that stopping the reply
  or hiding the page prevents another recording.

- Start a live question from the dimmer LED in the example. Ask “What if I double the resistance?”
  and check that the answer uses the 1 kΩ resistor. End the session and verify the next
  conversation starts fresh.
- Say “repeat that” and toggle captions. Verify the visual stays put and the chat request
  count stays the same. Verify Escape stops both recording and playback.

## Where to improve

- Measure the delay from the end of a question to the first visible answer and first
  audible word. Test short calculations separately from model-generated answers.
- Check captions, audio playback and interruption on phones as well as desktop browsers,
  including noisy rooms and microphone permission errors.
- Review failed photo requests against the actual rendered result. Expand the licensed
  reference set only when an image matches the requested component or scene.
- Keep representative voice and card examples in regression tests. Use the
  [quality evaluation](./docs/autoresearch-quality-loop.md) when changing model or search behavior.
