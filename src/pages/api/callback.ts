import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import { recordCredentialEvent } from '@/lib/credentialStats';
import { buildCredentialCookies } from '@/lib/credentials/credentials';
import { createPushIdentity } from '@/lib/credentials/pushIdentity';
import { CREDENTIALS_PAUSED } from '@/lib/site';

/**
 * Issues a credential entirely on the server, for extensions older than
 * MIN_REGISTER_EXTENSION_VERSION. Since December 2026 Facepunch rejects the
 * registration from our servers; newer extensions send it from the browser
 * (see /api/credentials/prepare).
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (CREDENTIALS_PAUSED) {
    res.status(503).json({ success: false, message: 'Creating new credentials is paused.' });
    return;
  }

  const startedAt = Date.now();

  const { token, steamId } = req.query;
  if (!token || typeof token !== 'string' || !steamId || typeof steamId !== 'string') {
    res.status(400).json({ success: false, message: 'Token or Steam ID missing from request!' });
    return;
  }

  let step = 'prepare';
  try {
    const { fcmCredentials, deviceId, pushToken } = await createPushIdentity();

    step = 'register';
    const registration = await axios.post('https://companion-rust.facepunch.com/api/push/register', {
      AuthToken: token,
      DeviceId: deviceId,
      PushKind: 3,
      PushToken: pushToken,
    });

    step = 'complete';
    const { cookies, expiresInDays, expSource } = buildCredentialCookies({
      steamId,
      registeredToken: registration.data.token,
      fcmCredentials,
    });
    res.setHeader('Set-Cookie', cookies);
    console.log(
      JSON.stringify({
        event: 'credential_issued',
        via: 'server',
        durationMs: Date.now() - startedAt,
        expiresInDays,
        expSource,
      }),
    );
    await recordCredentialEvent('issued');
    res.status(200).json({ success: true });
  } catch (error) {
    // Only the message: the error object can hold the user's auth token.
    console.error(`Error in processing request (${step}):`, (error as Error)?.message);
    console.log(JSON.stringify({ event: 'credential_failed', step, durationMs: Date.now() - startedAt }));
    await recordCredentialEvent('failed');
    res.status(500).json({ success: false, step, message: 'Creating your credentials failed. Please log in again.' });
  }
}
