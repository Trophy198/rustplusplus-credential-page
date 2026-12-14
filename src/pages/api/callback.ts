import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { recordCredentialEvent } from '@/lib/credentialStats';
import { FacepunchRegisterError, registerWithRustPlus } from '@/lib/facepunch/register';
import { CONFIG_COOKIE, buildLoginFlagCookie } from '@/lib/authCookie';

const { AndroidFCM } = require('@liamcottle/push-receiver');

const apiKey = process.env.API_KEY;
const projectId = process.env.PROJECT_ID;
const gcmSenderId = process.env.GCM_SENDER_ID;
const gmsAppId = process.env.GMS_APP_ID;
const androidPackageName = process.env.ANDROID_PACKAGE_NAME;
const androidPackageCert = process.env.ANDROID_PACKAGE_CERT;

const TWO_WEEKS_SECONDS = 14 * 24 * 60 * 60;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  const startedAt = Date.now();

  try {
    const { token, steamId } = req.query;

    if (!token || typeof token !== 'string') {
      console.log('Token missing from request!');
      res.status(400).send('Token missing from request!');
      return;
    }

    const deviceId = uuidv4();
    const fcmCredentials = await AndroidFCM.register(
      apiKey,
      projectId,
      gcmSenderId,
      gmsAppId,
      androidPackageName,
      androidPackageCert,
    );
    const fcmToken = fcmCredentials.fcm.token;
    const expoPushToken = await getExpoPushToken(deviceId, fcmToken);

    const rustplusToken = await registerWithRustPlus(
      { authToken: token, deviceId, pushToken: expoPushToken },
      req.headers.host,
      (attempt) => console.warn(JSON.stringify({ event: 'facepunch_register_failed', ...attempt })),
    );
    const header = decodeJWTHeader(rustplusToken);

    // The cookie lifetime follows the token's `exp`. If the token carries no
    // usable expiry (missing, malformed, or already in the past) the browser
    // would drop the cookie immediately, so fall back to the documented 2-week
    // lifetime and record which source was used.
    const tokenExp = Number(header.exp);
    const tokenExpIsUsable = Number.isFinite(tokenExp) && tokenExp * 1000 > Date.now();
    const expireDateSeconds = tokenExpIsUsable ? tokenExp : Math.floor(Date.now() / 1000) + TWO_WEEKS_SECONDS;
    const expiryDate = new Date(expireDateSeconds * 1000);

    const config = {
      fcm_credentials: fcmCredentials,
      steamId: steamId,
      expire_date: expireDateSeconds,
      issued_date: header.iss,
      // Since the Nov 2026 Rust+ relay change the bot connects with this token instead of ip:port.
      rustplus_auth_token: token,
    };

    res.setHeader('Set-Cookie', [
      `${CONFIG_COOKIE}=${encodeURIComponent(JSON.stringify(config))}; Path=/; HttpOnly; SameSite=Lax; Secure; Expires=${expiryDate.toUTCString()}`,
      buildLoginFlagCookie(expiryDate),
    ]);

    console.log(
      JSON.stringify({
        event: 'credential_issued',
        durationMs: Date.now() - startedAt,
        expiresInDays: Math.round(((expireDateSeconds * 1000 - Date.now()) / 86_400_000) * 10) / 10,
        expSource: tokenExpIsUsable ? 'token' : 'fallback',
        tokenExpRaw: header.exp ?? null,
      }),
    );
    await recordCredentialEvent('issued');

    res.status(200).json({ success: true, message: 'Registration successsful' });
  } catch (error) {
    console.error('Error in processing request:', error);
    console.log(JSON.stringify({ event: 'credential_failed', durationMs: Date.now() - startedAt }));
    await recordCredentialEvent('failed');
    res.status(500).json({
      success: false,
      message:
        error instanceof FacepunchRegisterError
          ? "Facepunch's Rust+ service rejected the registration. Please wait a few minutes and log in again."
          : 'Creating your credentials failed. Please wait a few minutes and log in again.',
    });
  }
}

async function getExpoPushToken(deviceId: string, fcmToken: string): Promise<string> {
  const response = await axios.post('https://exp.host/--/api/v2/push/getExpoPushToken', {
    type: 'fcm',
    deviceId,
    development: false,
    appId: 'com.facepunch.rust.companion',
    deviceToken: fcmToken,
    projectId: '49451aca-a822-41e6-ad59-955718d0ff9c',
  });
  return response.data.data.expoPushToken;
}

function decodeJWTHeader(token: string) {
  const base64Url = token.split('.')[0];
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const jsonHeader = decodeURIComponent(
    atob(base64)
      .split('')
      .map(function (c) {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      })
      .join(''),
  );

  return JSON.parse(jsonHeader);
}
