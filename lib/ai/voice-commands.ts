// Match whole utterances only. "How do I mute a buzzer?" is an
// electronics question even when it contains a command word.
const commands = {
  repeat: /^(?:repeat (?:that|the answer)|say that again|replay (?:that|the answer))$/,
  stop: /^(?:stop|stop speaking|quiet)$/,
  end: /^(?:end (?:the )?(?:session|conversation)|stop listening|disconnect microphone)$/,
  captionsOn: /^(?:show captions|(?:turn )?captions on|turn on captions)$/,
  captionsOff: /^(?:hide captions|(?:turn )?captions off|turn off captions)$/,
};

export function commandPhrase(transcript: string) {
  return transcript
    .toLowerCase()
    .replace(/[.!?,]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:hey )?clitronic /, '')
    .replace(/^please | please$/g, '');
}
export function voiceCommand(transcript: string) {
  const phrase = commandPhrase(transcript);
  for (const key of Object.keys(commands) as (keyof typeof commands)[]) {
    if (commands[key].test(phrase)) return key;
  }
  return null;
}
