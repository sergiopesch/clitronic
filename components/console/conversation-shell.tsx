'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Mic, Play, X } from 'lucide-react';
import { useDemoWindow } from '@/hooks/useDemoWindow';
import { welcome, followUp } from '@/lib/ai/demo-audio';
import { cues } from '@/lib/ui/example';
import { DEMO_SECONDS } from '@/lib/ai/demo';
import { Logo } from '@/components/ui/logo';
import { UIRenderer } from '@/components/ui/ui-renderer';
import { ExamplePlayer, HighlightValues } from '@/components/voice/led-example';
import { useVoiceExample } from '@/hooks/useVoiceExample';
import { getCanonicalSpeechText } from '@/lib/ai/voice-presentation';
import { voiceCommand } from '@/lib/ai/voice-commands';
import { BuildDiagram } from '@/components/ui/led-board';
import { buildCaption, buildResponse, buildHint } from '@/lib/ui/led-build';
import { RecordQuestion } from '@/components/voice/record-question';
import { VoiceDock } from '@/components/voice/voice-dock';
import { VoiceOrb } from '@/components/voice/voice-orb';
import { VoiceTranscriptStrip } from '@/components/voice/voice-transcript-strip';
import { useConversationState } from '@/hooks/useConversationState';
import { useVoiceInteraction } from '@/hooks/useVoiceInteraction';

export function ConversationShell() {
  const [session, setSession] = useState<
    'home' | 'live' | 'recorder' | 'recorded' | 'hands-free' | 'resume'
  >('home');
  const continuous = session === 'hands-free';
  const [greeting, setGreeting] = useState('');
  const [captions, setCaptions] = useState(false);
  const example = useVoiceExample();
  const {
    submit,
    startFromExample,
    build,
    displayedResponse,
    responseKey,
    error,
    guardDailyLimit,
    cancelActiveRequest,
    clearDisplayedResponse,
    reset,
  } = useConversationState();

  // Keep the last visual while the user is talking. A real question clears it
  // on submission, while local controls never need a second chat request.
  const onFinalTranscript = useCallback(
    ({ raw, cleaned, guided }: { raw: string; cleaned: string; guided: boolean }) => {
      switch (voiceCommand(cleaned)) {
        case 'repeat':
          return displayedResponse ?? (build ? buildResponse(build) : null);
        case 'stop':
          return null;
        case 'captionsOn':
          setCaptions(true);
          return null;
        case 'captionsOff':
          setCaptions(false);
          return null;
        case 'end':
          setSession('home');
          reset();
          return null;
      }
      return submit({
        text: cleaned,
        guided,
        inputMode: 'voice',
        transcriptMeta: { raw, cleaned },
      });
    },
    [build, displayedResponse, reset, submit]
  );

  const { claim, seconds } = useDemoWindow();
  const expired = seconds === 0;
  const voice = useVoiceInteraction({ claim, onFinalTranscript, onInterrupt: cancelActiveRequest });
  const { cancelCapture, startCapture, voiceState, sessionReady } = voice;
  const limited = displayedResponse?.intent === 'rate_limit';
  const resumeRecording = session === 'resume';
  const visibleBuild =
    !displayedResponse || displayedResponse.intent === 'led_build_step' ? build : null;
  const showRecorder = resumeRecording || session === 'recorder' || voiceState === 'error';
  const showExample = example.phase !== 'off';
  const compact =
    !!visibleBuild ||
    showExample ||
    showRecorder ||
    !!displayedResponse ||
    !!error ||
    !!voice.error ||
    voiceState === 'processing';
  const userText = voice.finalTranscript;
  const agentText = useMemo(
    () =>
      captions && displayedResponse
        ? (getCanonicalSpeechText(displayedResponse) ?? '')
        : captions && voiceState === 'speaking'
          ? greeting
          : '',
    [captions, displayedResponse, voiceState, greeting]
  );
  const showCaptions = captions && (userText || agentText);

  const end = useCallback(() => {
    cancelCapture();
    reset();
    setSession('home');
  }, [cancelCapture, reset]);

  async function answerRecording(text: string, keepListening: boolean) {
    if (!guardDailyLimit()) return;
    setSession(keepListening ? 'hands-free' : 'recorded');
    const played = await voice.submitRecording(text);
    // Stop, page hide or End may have changed sessions during playback.
    if (!keepListening) return;
    setSession((current) => {
      if (current !== 'hands-free') return current;
      return played ? 'resume' : 'recorded';
    });
  }

  function start() {
    const first = session === 'home' && !showExample;
    if (first || showExample) startFromExample(first ? cues.length - 1 : example.cue);
    example.close();
    setGreeting(first ? welcome : followUp);
    setSession('live');
    if (expired || !guardDailyLimit()) return;
    cancelActiveRequest();
    clearDisplayedResponse();
    void startCapture(first ? welcome : followUp);
  }

  useEffect(() => {
    if (limited || expired || session === 'home') cancelCapture();
    if (expired) cancelActiveRequest();
  }, [expired, limited, session, cancelCapture, cancelActiveRequest]);

  function playExample() {
    end();
    example.toggle();
  }

  const { close } = example;
  useEffect(() => {
    function leave() {
      close();
      end();
    }
    function hide() {
      if (document.hidden) leave();
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') leave();
    }
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    window.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('keydown', escape);
    };
  }, [end, close]);

  const circuit =
    visibleBuild && !showRecorder ? (
      <section className="spoken-build" aria-label="LED example">
        <p aria-live="polite">
          {!displayedResponse && greeting === welcome ? (
            <>
              Turn this LED <strong>blue</strong> with your voice.
            </>
          ) : (
            <HighlightValues text={buildCaption(visibleBuild)} />
          )}
        </p>
        <BuildDiagram build={visibleBuild} />
        <small>Try “{buildHint(visibleBuild)}”</small>
      </section>
    ) : null;
  return (
    <main
      className={
        showExample ? 'voice-demo compact lesson' : compact ? 'voice-demo compact' : 'voice-demo'
      }
    >
      <div className="voice-scene">
        <h1 aria-label="Clitronic voice demo for electronics">
          <Logo className="voice-brand" />
        </h1>
        {showExample ? (
          <ExamplePlayer player={example} onTalk={start} />
        ) : session === 'home' ? (
          <>
            <VoiceOrb label="Tap to talk" onClick={start}>
              <Mic />
            </VoiceOrb>
            <small className="demo-invite">
              {expired
                ? 'Live demo ended · Free example below'
                : seconds !== null
                  ? seconds + 's left in your live demo'
                  : DEMO_SECONDS + 's live demo · AI voice'}
            </small>
            <div className="voice-actions">
              <button
                type="button"
                className="voice-action example-launch"
                onClick={example.toggle}
              >
                <svg aria-hidden="true" viewBox="0 0 40 40" fill="none" stroke="currentColor">
                  <circle cx="20" cy="20" r="18.5" />
                  <path d="M16 12L28 20L16 28Z" stroke="none" fill="currentColor" />
                </svg>
                Play example
              </button>
            </div>
          </>
        ) : voiceState === 'unavailable' && !expired ? (
          <section className="voice-answer demo-complete">
            <VoiceOrb label="Retry live voice" onClick={start}>
              <Mic />
            </VoiceOrb>
            <p role="alert">{voice.error}</p>
            <button type="button" onClick={playExample} className="voice-action">
              <Play /> Play example
            </button>
            <button type="button" onClick={end} className="voice-action end">
              <X /> Close
            </button>
          </section>
        ) : expired ? (
          <section className="voice-answer demo-complete" aria-label="Live demo ended">
            <h2>Your live minute is up</h2>
            <p>Come back tomorrow, or keep exploring the LED build.</p>
            <button type="button" onClick={playExample} className="voice-action">
              <Play /> Play example
            </button>
            <button type="button" onClick={end} className="voice-action end">
              <X /> Close
            </button>
          </section>
        ) : limited && displayedResponse ? (
          <div className="voice-answer">
            <UIRenderer response={displayedResponse} />
            <button type="button" onClick={end} className="voice-action end">
              <X /> Close
            </button>
          </div>
        ) : (
          <>
            {seconds !== null && (
              <div
                className="live-clock"
                data-ending={seconds <= 10}
                role="timer"
                aria-label={seconds + ' seconds of live voice left'}
              >
                {voice.guided ? 'Guided LED' : 'Live'} · {Math.floor(seconds / 60)}:
                {String(seconds % 60).padStart(2, '0')}
              </div>
            )}
            {showRecorder ? (
              <div className="voice-answer">
                <RecordQuestion
                  claim={claim}
                  resume={resumeRecording}
                  message={voice.error}
                  onRetry={start}
                  onSend={voice.prepareRecordingPlayback}
                  onText={answerRecording}
                />
                <button type="button" onClick={playExample} className="voice-action">
                  <Play /> Play example
                </button>
                <button type="button" onClick={end} className="voice-action end">
                  <X /> Close
                </button>
              </div>
            ) : (
              <VoiceDock
                voice={voice}
                captions={captions}
                onCaptions={() => setCaptions((prev) => !prev)}
                onStart={() => {
                  if (session === 'recorded' && !sessionReady) {
                    if (guardDailyLimit()) setSession('recorder');
                  } else start();
                }}
                onEnd={end}
                onReplay={
                  displayedResponse ? () => void voice.replayAnswer(displayedResponse) : undefined
                }
                onInterrupt={() => {
                  if (continuous) setSession('recorded');
                  cancelActiveRequest();
                  voice.stopSpeaking();
                }}
                continuing={continuous && !voice.speechWarning && !error}
                recorded={session === 'recorded' || continuous}
              />
            )}
            {sessionReady && !voice.isMuted && voiceState === 'listening' && (
              <small className="demo-privacy">Pause to send your question to OpenAI</small>
            )}
            {!build &&
              !displayedResponse &&
              !showRecorder &&
              sessionReady &&
              voiceState === 'listening' &&
              !error &&
              !voice.error &&
              !userText && (
                <p className="mt-4 text-center text-sm text-cyan-100">
                  Try “show me the LED build”
                </p>
              )}
            {(circuit ||
              showCaptions ||
              displayedResponse ||
              error ||
              (!showRecorder && voice.error) ||
              voice.speechWarning) && (
              <div className="voice-answer">
                {showCaptions && (
                  <VoiceTranscriptStrip
                    userText={userText}
                    agentText={agentText}
                    userStreaming={voiceState === 'capturing'}
                  />
                )}
                {!showRecorder && (error || voice.error) && (
                  <p role="alert" className="text-error text-center text-sm">
                    {error || voice.error}
                  </p>
                )}
                {voice.speechWarning && (
                  <p role="status" className="text-warning text-center text-sm">
                    {voice.speechWarning}
                  </p>
                )}
                {circuit ??
                  (displayedResponse && (
                    <div className="w-full">
                      <UIRenderer key={responseKey} response={displayedResponse} />
                    </div>
                  ))}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
