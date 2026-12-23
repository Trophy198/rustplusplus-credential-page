import type { NextApiRequest, NextApiResponse } from 'next';
import { recordCredentialEvent } from '@/lib/credentialStats';
import { createPushIdentity } from '@/lib/credentials/pushIdentity';
import { CREDENTIALS_PAUSED } from '@/lib/site';

/**
 * Step 1 of 3: create the push identity. Step 2 is the registration with
 * Facepunch, sent by the extension from the user's browser because Facepunch
 * rejects it from servers. Step 3 is /api/credentials/complete.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ success: false, message: 'Method not allowed' });
    return;
  }

  if (CREDENTIALS_PAUSED) {
    res.status(503).json({ success: false, message: 'Creating new credentials is paused.' });
    return;
  }

  const startedAt = Date.now();
  try {
    res.status(200).json(await createPushIdentity());
  } catch (error) {
    console.error('Creating the push identity failed:', (error as Error)?.message);
    console.log(JSON.stringify({ event: 'credential_failed', step: 'prepare', durationMs: Date.now() - startedAt }));
    await recordCredentialEvent('failed');
    res.status(500).json({
      success: false,
      message: 'Google or Expo did not answer as expected. Please wait a few minutes and log in again.',
    });
  }
}
