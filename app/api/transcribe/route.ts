import { guidedCommand } from '@/lib/ai/guided-voice';
import { paidWindow } from '@/app/api/demo/window';
import OpenAI, { toFile } from 'openai';
import { extractClientIp } from '@/app/api/chat/client-ip';
import { MAX_CONTENT_LENGTH } from '@/app/api/chat/constants';
import { checkRateLimit } from '@/app/api/chat/rate-limit';
import { isTrustedBrowserRequest } from '@/app/api/request-security';
import { OPENAI_REALTIME_TRANSCRIPTION_MODEL } from '@/lib/ai/openai-config';
import {
  createOpenAIClient,
  createOpenAISafetyIdentifier,
  getOpenAIServiceFailure,
  OpenAIConfigurationError,
} from '@/lib/ai/openai-server';
import { MAX_RECORDING_BYTES } from '@/lib/ai/recording';
import { cleanTranscriptLight } from '@/lib/ai/transcript-utils';

export const runtime = 'nodejs';

function json(payload: { text: string } | { error: string }, status = 200) {
  return Response.json(payload, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

function cancelled() {
  return json({ error: 'Recording cancelled.' }, 499);
}

function matchesAudioHeader(bytes: Buffer, mime: string) {
  if (bytes.length < 32) return false;
  if (mime === 'audio/webm') {
    return bytes.readUInt32BE(0) === 0x1a45dfa3 && bytes.subarray(4, 128).includes('webm');
  }
  if (mime === 'audio/mp4') {
    return (
      bytes.toString('latin1', 4, 8) === 'ftyp' &&
      bytes.readUInt32BE(0) >= 16 &&
      bytes.readUInt32BE(0) <= bytes.length
    );
  }
  return bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WAVE';
}

async function readAudio(req: Request): Promise<File | Response> {
  const mime = req.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (mime !== 'audio/webm' && mime !== 'audio/mp4' && mime !== 'audio/wav') {
    return json({ error: 'Use WebM, MP4 or WAV audio.' }, 415);
  }
  const tooLarge = () => json({ error: 'Recording exceeds 4 MB. Try a shorter question.' }, 413);
  const invalid = () => json({ error: 'Could not read this recording. Try recording again.' }, 400);
  const declared = req.headers.get('content-length');
  if (declared !== null && !/^\d+$/.test(declared)) return invalid();
  const limit = declared === null ? MAX_RECORDING_BYTES : Number(declared);
  if (limit > MAX_RECORDING_BYTES) return tooLarge();
  if (!req.body) return invalid();
  const reader = req.body.getReader();
  const cancel = () => void reader.cancel().catch(() => undefined);
  req.signal.addEventListener('abort', cancel, { once: true });
  try {
    const buffer = Buffer.alloc(limit);
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.byteLength > limit) {
        cancel();
        return tooLarge();
      }
      buffer.set(value, size);
      size += value.byteLength;
    }
    if (req.signal.aborted) return cancelled();
    if (declared !== null && size !== limit) return invalid();
    const bytes = buffer.subarray(0, size);
    if (!matchesAudioHeader(bytes, mime)) return invalid();
    return await toFile(bytes, 'question.' + mime.slice(6), { type: mime });
  } catch {
    return req.signal.aborted ? cancelled() : invalid();
  } finally {
    req.signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

async function recognizeLed(file: File, signal: AbortSignal) {
  if (signal.aborted) return cancelled();
  try {
    const text = await guidedCommand(Buffer.from(await file.arrayBuffer()));
    if (signal.aborted) return cancelled();
    const response = text ? json({ text }) : json({ error: 'Try a short LED command.' }, 422);
    response.headers.set('X-Clitronic-Mode', 'guided');
    return response;
  } catch {
    return json({ error: 'Guided voice unavailable.' }, 502);
  }
}

export async function POST(req: Request) {
  if (!isTrustedBrowserRequest(req))
    return json({ error: 'Cross-site requests are not allowed.' }, 403);
  if (req.signal.aborted) return cancelled();
  const ip = extractClientIp(req.headers);
  if (checkRateLimit(ip, { scope: 'transcribe', minuteLimit: 6, dailyLimit: 30 }).limited)
    return json({ error: 'Recording limit reached. Try again later.' }, 429);
  const file = await readAudio(req);
  if (req.signal.aborted) return cancelled();
  if (file instanceof Response) return file;
  const mode = file.type === 'audio/wav' && req.headers.get('X-Clitronic-Mode');
  try {
    const signal = paidWindow(req);
    if (signal instanceof Response) return signal;
    if (mode === 'guided') return recognizeLed(file, signal);
    const client = createOpenAIClient();
    const transcript = await client.audio.transcriptions.create(
      {
        file,
        model: OPENAI_REALTIME_TRANSCRIPTION_MODEL,
        prompt:
          'Transcribe the electronics question verbatim. Preserve part numbers, units and pin labels. Do not answer.',
        response_format: 'json',
      },
      {
        signal,
        // Leave room for guided recognition before the browser's 14s deadline.
        ...(mode === 'live' && { timeout: 8000 }),
        maxRetries: 0,
        headers: { 'OpenAI-Safety-Identifier': createOpenAISafetyIdentifier(ip) },
      }
    );
    if (req.signal.aborted) return cancelled();
    if (typeof transcript?.text !== 'string')
      return json({ error: 'Could not transcribe this recording.' }, 502);
    if (transcript.text.length > MAX_CONTENT_LENGTH)
      return json({ error: 'Try a shorter question.' }, 422);
    const text = cleanTranscriptLight(transcript.text);
    return text ? json({ text }) : json({ error: 'No speech detected. Try again.' }, 422);
  } catch (error) {
    if (req.signal.aborted) return cancelled();
    if (error instanceof OpenAIConfigurationError)
      return json({ error: 'Transcription is unavailable on this server.' }, 503);
    // Public diagnostics are limited to fixed categories. Never return the SDK
    // message, which may contain credentials or details of the audio request.
    if (error instanceof OpenAI.APIError) {
      if (
        mode === 'live' &&
        (error instanceof OpenAI.APIConnectionError ||
          (error.status && ([401, 403, 404].includes(error.status) || error.status >= 500)))
      ) {
        const signal = paidWindow(req);
        return signal instanceof Response ? signal : recognizeLed(file, signal);
      }
      if (error.status === 401)
        return json({ error: 'Voice service credentials were rejected.' }, 503);
      if (error.status === 403) return json({ error: 'The voice service denied access.' }, 403);
      if (error.status === 404)
        return json({ error: 'The transcription model is unavailable.' }, 424);
      if (error.status === 400)
        return json({ error: 'The voice service rejected the recording.' }, 422);
    }
    const failure = getOpenAIServiceFailure(error);
    if (failure) return json({ error: failure.message }, failure.status);
    return json({ error: 'Could not transcribe this recording. Try again.' }, 502);
  }
}
