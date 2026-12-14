/** Asks the browser extension (1.2.0+) to register with Facepunch; see bridge.js in the extension. */
export interface RegisterRequest {
  authToken: string;
  deviceId: string;
  pushToken: string;
}

export interface RegisterResult {
  ok: boolean;
  /** Facepunch's HTTP status, or null when Facepunch or the extension did not answer. */
  status: number | null;
  token: string | null;
}

const TIMEOUT_MS = 20_000;

export function registerThroughExtension(request: RegisterRequest): Promise<RegisterResult> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const finish = (result: RegisterResult) => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      resolve(result);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.type !== 'rpp:register-result' || event.data.id !== id) return;
      finish(event.data.result);
    };
    const timer = setTimeout(() => finish({ ok: false, status: null, token: null }), TIMEOUT_MS);
    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'rpp:register', id, ...request }, window.location.origin);
  });
}
