import type { NextApiRequest, NextApiResponse } from 'next';
import { recordCredentialEvent } from '@/lib/credentialStats';
import { buildCredentialCookies, parseCompleteInput } from '@/lib/credentials/credentials';

/** Step 3 of 3: turn the results of the first two steps into the credential cookie. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ success: false, message: 'Method not allowed' });
    return;
  }

  const input = parseCompleteInput(req.body);
  if (!input) {
    res.status(400).json({ success: false, message: 'The registration data was incomplete. Please log in again.' });
    return;
  }

  try {
    const { cookies, expiresInDays, expSource } = buildCredentialCookies(input);
    res.setHeader('Set-Cookie', cookies);
    console.log(JSON.stringify({ event: 'credential_issued', via: 'extension', expiresInDays, expSource }));
    await recordCredentialEvent('issued');
    res.status(200).json({ success: true });
  } catch (error) {
    console.error('Building the credential failed:', (error as Error)?.name);
    console.log(JSON.stringify({ event: 'credential_failed', step: 'complete' }));
    await recordCredentialEvent('failed');
    res.status(500).json({ success: false, message: "Facepunch's answer could not be read. Please log in again." });
  }
}
