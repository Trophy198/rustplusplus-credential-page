/**
 * Forwards a Rust+ push registration to Facepunch from Netlify's edge network.
 *
 * Since December 2026 Facepunch answers 404/410 when /api/callback (a regular
 * Netlify Function) sends this request, while the same request from a home
 * connection succeeds. Edge functions leave through a different network.
 *
 * The target URL is fixed and only the four known fields are forwarded, so
 * this cannot be used as an open proxy. Nothing is logged here because the
 * request carries the user's auth token; /api/callback logs the outcome.
 */
const REGISTER_URL = 'https://companion-rust.facepunch.com/api/push/register';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

const isShortString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 4096;

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  let input: Record<string, unknown> | null;
  try {
    input = await request.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }
  const { AuthToken, DeviceId, PushToken } = input ?? {};
  if (!isShortString(AuthToken) || !isShortString(DeviceId) || !isShortString(PushToken)) {
    return json({ error: 'invalid_fields' }, 400);
  }

  try {
    const upstream = await fetch(REGISTER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ AuthToken, DeviceId, PushKind: 3, PushToken }),
      signal: AbortSignal.timeout(5000),
    });
    // Wrapped in a 200 so the caller can tell Facepunch's status from ours.
    return json({
      upstreamStatus: upstream.status,
      upstreamBody: await upstream.text(),
      cfRay: upstream.headers.get('cf-ray'),
    });
  } catch (error) {
    return json({ error: 'upstream_unreachable', reason: (error as Error).name }, 502);
  }
}

export const config = { path: '/api/edge/rustplus-register' };
