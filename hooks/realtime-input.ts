import { OPENAI_REALTIME_SDP_URL } from '@/lib/ai/openai-config';
import { abortable, safelyCleanup } from './speech-playback';
import {
  canReuseRealtimeConnection,
  decodeRealtimeSessionSecret,
  decodeRealtimeVoiceEvent,
  trySendRealtimeEvent,
  type RealtimeVoiceEvent,
} from './voice-realtime-state';

export type VoiceInput = { clear: () => void; close: () => void; ready: () => boolean };
export type VoiceEvents = (event: RealtimeVoiceEvent) => void;

export class SessionError extends Error {}

// A blocked ICE path can hang for tens of seconds. Bound the whole startup,
// including body reads and opening the event channel, before using HTTPS.
export async function openRealtimeInput(
  stream: MediaStream,
  signal: AbortSignal,
  onEvent: VoiceEvents,
  onLost: () => void
): Promise<VoiceInput> {
  signal.throwIfAborted();
  const controller = new AbortController();
  const peer = new RTCPeerConnection();
  const track = stream.getAudioTracks()[0];
  let channel: RTCDataChannel | undefined;
  let connected = false;
  let grace: number | undefined;
  const abort = () => controller.abort();
  const timeout = window.setTimeout(abort, 6500);
  signal.addEventListener('abort', abort, { once: true });

  function close() {
    if (channel) {
      channel.onopen = channel.onclose = channel.onmessage = channel.onerror = null;
      safelyCleanup(() => channel?.close());
    }
    peer.onconnectionstatechange = null;
    window.clearTimeout(grace);
    safelyCleanup(() => peer.close());
  }
  function lost() {
    if (controller.signal.aborted) return;
    abort();
    if (connected) {
      close();
      onLost();
    }
  }
  async function connect() {
    const { signal } = controller;
    const session = await fetch('/api/realtime/session', { method: 'POST', signal });
    if (!session.ok) {
      // An unavailable Realtime endpoint can still leave transcription
      // healthy. A missing server credential affects both paths.
      if (session.status === 503) {
        const payload = await session.json().catch(() => null);
        if (payload?.error === 'OPENAI_API_KEY is not configured.')
          throw new SessionError('Voice is unavailable. The server needs an OpenAI API key.');
      } else {
        void session.body?.cancel().catch(() => {});
      }
      if (session.status === 429)
        throw new SessionError('Voice session limit reached. Try again later.');
      if (session.status === 403)
        throw new SessionError('Open Clitronic directly to use the microphone.');
      throw new Error('Session setup failed.');
    }
    const key = decodeRealtimeSessionSecret(await session.json());
    signal.throwIfAborted();
    if (!key) throw new Error('Missing voice session key.');
    peer.addTrack(track, stream);
    peer.onconnectionstatechange = () => {
      window.clearTimeout(grace);
      if (peer.connectionState === 'failed' || peer.connectionState === 'closed') lost();
      else if (peer.connectionState === 'disconnected') {
        grace = window.setTimeout(lost, connected ? 2500 : 1000);
      }
    };
    const events = peer.createDataChannel('oai-events');
    channel = events;
    events.onclose = events.onerror = lost;
    events.onmessage = (event) => {
      if (signal.aborted) return;
      try {
        const decoded = decodeRealtimeVoiceEvent(JSON.parse(event.data));
        if (decoded) onEvent(decoded);
      } catch {
        // Ignore malformed events.
      }
    };
    const opened = new Promise<void>((resolve) => {
      events.onopen = () => resolve();
    });
    const offer = await peer.createOffer();
    signal.throwIfAborted();
    await peer.setLocalDescription(offer);
    const response = await fetch(OPENAI_REALTIME_SDP_URL, {
      method: 'POST',
      signal,
      body: offer.sdp,
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/sdp' },
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw new Error('Voice negotiation failed.');
    }
    const sdp = await response.text();
    signal.throwIfAborted();
    await peer.setRemoteDescription({ type: 'answer', sdp });
    await opened;
    return events;
  }

  try {
    const events = await abortable(connect(), controller.signal);
    controller.signal.throwIfAborted();
    connected = true;
    return {
      ready: () =>
        canReuseRealtimeConnection(peer.connectionState, events.readyState, track.readyState),
      clear: () => trySendRealtimeEvent(events, { type: 'input_audio_buffer.clear' }),
      close: () => {
        abort();
        close();
      },
    };
  } catch (error) {
    abort();
    close();
    throw error;
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}
