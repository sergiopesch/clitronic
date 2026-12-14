'use client';

import { useCallback, useEffect, useState } from 'react';
import { Hand, Mic, Play, X } from 'lucide-react';
import { useDemoWindow } from '@/hooks/useDemoWindow';
import { LabHeader, LabMenu, Experiment } from '@/components/voice/lab';
import { DEMO_SECONDS } from '@/lib/ai/demo';
import { Logo } from '@/components/ui/logo';
import dynamic from 'next/dynamic';
import { ExamplePlayer } from '@/components/voice/led-example';
import { useVoiceExample } from '@/hooks/useVoiceExample';
import { getCanonicalSpeechText } from '@/lib/ai/voice-presentation';
import { voiceCommand } from '@/lib/ai/voice-commands';
import { LedBench, TouchBench } from '@/components/voice/led-bench';
import { buildResponse } from '@/lib/ui/led-build';

import { VoiceDock } from '@/components/voice/voice-dock';
import { VoiceOrb } from '@/components/voice/voice-orb';
import { VoiceTranscriptStrip } from '@/components/voice/voice-transcript-strip';
import { useConversationState } from '@/hooks/useConversationState';
import { useVoiceInteraction } from '@/hooks/useVoiceInteraction';

const RecordQuestion = dynamic(() =>
  import('@/components/voice/record-question').then((m) => m.RecordQuestion)
);
const UIRenderer = dynamic(() => import('@/components/ui/ui-renderer').then((m) => m.UIRenderer));

export function ConversationShell() {
  const [session, setSession] = useState<
    'home' | 'touch' | 'live' | 'recorder' | 'recorded' | 'hands-free' | 'resume'
  >('home');
  const continuous = session === 'hands-free';
  const [captions, setCaptions] = useState(false);
  const example = useVoiceExample();
  const {
    submit,
    startFromExample,
    build,
    simulation,
    runLocal,
    displayedResponse,
    responseKey,
    error,
    guardDailyLimit,
    cancelActiveRequest,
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

  const { claim, seconds, retry } = useDemoWindow();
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
    session === 'touch' ||
    !!visibleBuild ||
    showExample ||
    showRecorder ||
    !!displayedResponse ||
    !!error ||
    !!voice.error ||
    (voiceState === 'processing' && !!voice.finalTranscript && captions);
  const userText = voice.finalTranscript;
  const agentText =
    captions && displayedResponse && !visibleBuild && !simulation
      ? (getCanonicalSpeechText(displayedResponse) ?? '')
      : '';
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
    if (showExample) startFromExample(example.cue);
    example.close();
    setSession('live');
    if (expired || !guardDailyLimit()) return;
    cancelActiveRequest();
    void startCapture();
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

  const touch = (
    <button
      type="button"
      className="voice-action"
      onClick={() => {
        end();
        setSession('touch');
      }}
    >
      <Hand /> Try by touch
    </button>
  );
  const home = session === 'home' && !showExample;
  const select = (command: string) => {
    runLocal(command);
    setSession('touch');
  };
  const action = sessionReady && !expired && seconds !== null ? voice.runSuggestion : runLocal;
  const caption = displayedResponse
    ? (getCanonicalSpeechText(displayedResponse) ?? undefined)
    : undefined;
  const circuit = showRecorder ? null : simulation ? (
    <Experiment
      sim={simulation}
      caption={caption}
      onCommand={action}
      live={sessionReady && !voice.isMuted}
    />
  ) : visibleBuild ? (
    <LedBench
      build={visibleBuild}
      caption={caption}
      onCommand={action}
      touchOnly={!sessionReady || voice.isMuted}
    />
  ) : null;
  return (
    <main
      className={
        home
          ? 'voice-demo landing'
          : showExample
            ? 'voice-demo compact lesson'
            : compact
              ? 'voice-demo compact'
              : 'voice-demo'
      }
    >
      {home && <LabHeader seconds={seconds ?? DEMO_SECONDS} onPlay={playExample} />}
      <div className="voice-scene" data-led={sessionReady ? visibleBuild?.color : undefined}>
        {home ? (
          <h1>
            Learn electronics <span>by voice</span>
          </h1>
        ) : (
          <h1 aria-label="Clitronic voice demo for electronics">
            <Logo className="voice-brand" />
          </h1>
        )}
        {showExample ? (
          <ExamplePlayer player={example} onTalk={start} />
        ) : session === 'touch' ? (
          <section className="voice-answer demo-complete">
            {circuit ? (
              <>
                <h2>
                  {simulation
                    ? simulation.kind === 'ohms'
                      ? 'Ohm’s law'
                      : 'Waveforms'
                    : 'LED circuit'}
                </h2>
                {circuit}
                {!expired && (
                  <button type="button" className="voice-action" onClick={start}>
                    <Mic /> Tap to talk
                  </button>
                )}
              </>
            ) : (
              <LabMenu onSelect={select} />
            )}
            <button type="button" onClick={end} className="voice-action end">
              <X /> Close
            </button>
          </section>
        ) : home ? (
          <>
            {expired ? (
              <VoiceOrb label="Explore simulations" onClick={() => setSession('touch')}>
                <Hand />
              </VoiceOrb>
            ) : (
              <VoiceOrb label="Tap to talk" onClick={start}>
                <Mic />
              </VoiceOrb>
            )}
            <p className="invitation">
              {expired
                ? retry
                  ? 'Live voice returns ' + retry
                  : 'Live demo ended · Try a simulation'
                : 'Ask a question or start a simulation.'}
            </p>
            <LabMenu onSelect={select} />
          </>
        ) : voiceState === 'unavailable' && !expired ? (
          <section className="voice-answer demo-complete">
            <VoiceOrb label="Retry live voice" onClick={start}>
              <Mic />
            </VoiceOrb>
            <p role="alert">{voice.error}</p>
            {touch}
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
            <p>
              Mic off.{' '}
              {retry ? 'Live voice returns ' + retry + '.' : 'Keep experimenting by touch.'}
            </p>
            {visibleBuild ? (
              <TouchBench initial={visibleBuild} />
            ) : simulation ? (
              circuit
            ) : (
              <LabMenu onSelect={select} />
            )}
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
            {touch}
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
                <span className="live-dot" aria-hidden="true" />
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
                {touch}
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
            {voiceState === 'requesting_mic' && (
              <small className="demo-privacy">Choose Allow to start your live minute.</small>
            )}
            {sessionReady && !voice.isMuted && (
              <small className="demo-privacy">
                {voice.guided
                  ? 'Guided voice · LED commands only'
                  : 'Pause to send your question to OpenAI'}
              </small>
            )}
            {!circuit &&
              !displayedResponse &&
              !showRecorder &&
              sessionReady &&
              !expired &&
              !error &&
              !voice.error &&
              !userText && (
                <LabMenu
                  disabled={seconds === null || voiceState !== 'listening'}
                  onSelect={voice.runSuggestion}
                />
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
