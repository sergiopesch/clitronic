import { extractClientIp } from '../chat/client-ip';
import { checkRateLimit } from '../chat/rate-limit';
import { isTrustedBrowserRequest } from '../request-security';
import { getOpenAIApiKey } from '@/lib/ai/openai-server';
import { DEMO_SECONDS, DEMO_DAY_MS } from '@/lib/ai/demo';
import { readWindow, demoCookie } from './window';

export const runtime = 'nodejs';
export function POST(request: Request) {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  function result(status: number, remainingMs = 0) {
    return Response.json({ remainingMs }, { status, headers });
  }
  if (!isTrustedBrowserRequest(request)) return result(403);
  try {
    getOpenAIApiKey();
  } catch {
    return result(503);
  }
  const now = Date.now();
  const existing = readWindow(request, now);
  if (existing) {
    if (existing.remainingMs) return result(200, existing.remainingMs);
    headers.set('Retry-After', String(Math.ceil(existing.retryMs / 1000)));
    return result(410);
  }
  const quota = checkRateLimit(extractClientIp(request.headers), {
    scope: 'demo-start',
    minuteLimit: 3,
    dailyLimit: 6,
  });
  if (quota.limited) {
    headers.set('Retry-After', String(quota.retryAfter ?? 60));
    return result(429);
  }
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  headers.set(
    'Set-Cookie',
    demoCookie(now) +
      '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' +
      DEMO_DAY_MS / 1000 +
      secure
  );
  return result(200, DEMO_SECONDS * 1000);
}
