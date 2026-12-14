import { createHmac, timingSafeEqual } from 'node:crypto';
import { DEMO_SECONDS, DEMO_DAY_MS } from '@/lib/ai/demo';
import { getOpenAIApiKey } from '@/lib/ai/openai-server';

const cookieName = 'clitronic_demo';

function sign(start: string) {
  return createHmac('sha256', process.env.OPENAI_SAFETY_ID_SECRET?.trim() || getOpenAIApiKey())
    .update('clitronic-demo-v1:' + start)
    .digest('hex');
}

export function demoCookie(start: number) {
  return cookieName + '=' + start + '.' + sign(String(start));
}

export function readWindow(request: Request, now: number) {
  const token = request.headers
    .get('cookie')
    ?.split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(cookieName + '='))
    ?.slice(cookieName.length + 1);
  const parts = token?.match(/^(\d{13})\.([0-9a-f]{64})$/);
  if (!parts || !timingSafeEqual(Buffer.from(parts[2]), Buffer.from(sign(parts[1])))) return null;
  const start = Number(parts[1]);
  if (start > now || now >= start + DEMO_DAY_MS) return null;
  return {
    remainingMs: Math.max(0, start + DEMO_SECONDS * 1000 - now),
    retryMs: start + DEMO_DAY_MS - now,
  };
}

// Called immediately before each provider request, after reading and validating
// the body. The browser timer is only a UI and microphone cleanup mechanism.
export function paidWindow(request: Request) {
  const ms = readWindow(request, Date.now())?.remainingMs;
  if (!ms)
    return Response.json(
      { error: 'Live demo ended.' },
      {
        status: 410,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      }
    );
  return AbortSignal.any([request.signal, AbortSignal.timeout(ms)]);
}
