/**
 * Registers a push token with Facepunch's Rust+ companion API.
 *
 * Tries the Netlify edge function first (see
 * netlify/edge-functions/rustplus-register.ts for why), then a direct request
 * from this function. Every failed attempt is reported with Facepunch's status
 * and response body, with secrets removed.
 */
const REGISTER_URL = 'https://companion-rust.facepunch.com/api/push/register';
const EDGE_PATH = '/api/edge/rustplus-register';
const PRODUCTION_HOST = 'rustplusplus-credentials.netlify.app';

export interface Registration {
  authToken: string;
  deviceId: string;
  pushToken: string;
}

export interface FailedAttempt {
  via: 'edge' | 'direct';
  /** Facepunch's HTTP status, or null when no answer from Facepunch arrived. */
  status: number | null;
  detail: string;
  cfRay: string | null;
}

export class FacepunchRegisterError extends Error {
  attempts: FailedAttempt[];

  constructor(attempts: FailedAttempt[]) {
    super(`Facepunch registration failed (${attempts.map((a) => `${a.via}: ${a.status ?? 'no answer'}`).join(', ')})`);
    this.name = 'FacepunchRegisterError';
    this.attempts = attempts;
  }
}

/**
 * Edge function URL for the deploy that received the request, or null outside
 * Netlify. The Host header is checked because the auth token is sent there.
 */
export function edgeRegisterUrl(host: string | undefined): string | null {
  if (!host) return null;
  const isOurs = host === PRODUCTION_HOST || /^[a-z0-9-]+--rustplusplus-credentials\.netlify\.app$/.test(host);
  return isOurs ? `https://${host}${EDGE_PATH}` : null;
}

/** Remove tokens and Steam IDs: the privacy policy says logs contain neither. */
function redact(text: string, { authToken, pushToken }: Registration): string {
  return text
    .split(authToken)
    .join('[auth-token]')
    .split(pushToken)
    .join('[push-token]')
    .replace(/\b7656\d{13}\b/g, '[steam-id]')
    .slice(0, 500);
}

function parseToken(body: string): string | null {
  try {
    const token = JSON.parse(body)?.token;
    return typeof token === 'string' && token ? token : null;
  } catch {
    return null;
  }
}

/** Returns the refreshed Rust+ token. Throws FacepunchRegisterError when every route failed. */
export async function registerWithRustPlus(
  registration: Registration,
  host: string | undefined,
  onFailedAttempt: (attempt: FailedAttempt) => void = () => {},
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const edgeUrl = edgeRegisterUrl(host);
  const routes: { via: FailedAttempt['via']; url: string }[] = [
    ...(edgeUrl ? [{ via: 'edge' as const, url: edgeUrl }] : []),
    { via: 'direct', url: REGISTER_URL },
  ];
  const body = JSON.stringify({
    AuthToken: registration.authToken,
    DeviceId: registration.deviceId,
    PushKind: 3,
    PushToken: registration.pushToken,
  });
  const attempts: FailedAttempt[] = [];

  for (const { via, url } of routes) {
    let status: number | null = null;
    let text = '';
    let cfRay: string | null = null;
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body,
        signal: AbortSignal.timeout(6000),
      });
      text = await response.text();
      if (via === 'direct') {
        status = response.status;
        cfRay = response.headers.get('cf-ray');
      } else if (response.ok) {
        const envelope = JSON.parse(text);
        status = envelope.upstreamStatus ?? null;
        cfRay = envelope.cfRay ?? null;
        text = String(envelope.upstreamBody ?? '');
      } else {
        text = `edge function answered ${response.status}: ${text}`;
      }
    } catch (error) {
      text = `${(error as Error).name}: ${(error as Error).message}`;
    }

    const succeeded = status !== null && status >= 200 && status < 300;
    const token = succeeded ? parseToken(text) : null;
    if (token) return token;

    const attempt: FailedAttempt = {
      via,
      status,
      // A 2xx body may hold a fresh token under another name, so never log it.
      detail: succeeded ? 'success status without a usable token' : redact(text, registration),
      cfRay,
    };
    attempts.push(attempt);
    onFailedAttempt(attempt);
  }

  throw new FacepunchRegisterError(attempts);
}
