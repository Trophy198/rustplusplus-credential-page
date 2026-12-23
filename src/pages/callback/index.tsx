import { NextPage } from 'next';
import { useRouter } from 'next/router';
import Link from 'next/link';
import React, { useEffect, useRef, useState } from 'react';
import Spinner from '@/components/loadingCollection/spinner/spinner';
import styles from './callback.module.css';
import axios from 'axios';
import { hasLoginFlagCookie } from '@/lib/authCookie';
import { trackEvent } from '@/lib/gtag';
import PausedNotice from '@/components/pausedNotice/pausedNotice';
import useExtensionDetection from '@/hooks/useExtensionDetection';
import { registerThroughExtension } from '@/lib/extensionRegister';
import {
  CHROME_STORE_URL,
  CREDENTIALS_PAUSED,
  FIREFOX_STORE_URL,
  MIN_REGISTER_EXTENSION_VERSION,
} from '@/lib/site';

type Phase = 'loading' | 'cookie-blocked' | 'login-failed' | 'update-extension' | 'failed';

/** How long to look for the extension on this page before treating it as missing. */
const EXTENSION_WAIT_MS = 3000;
const RELOAD_FLAG = 'rpp-callback-reloaded';

/**
 * Reloads the page, once per login. On the first load after Facepunch's
 * redirect the extension is sometimes not seen at all (reported on Firefox
 * with 1.2.0 installed), and the same page finds it after a reload. Returns
 * false when this load already is the reloaded one.
 */
const reloadOnce = (): boolean => {
  try {
    if (sessionStorage.getItem(RELOAD_FLAG)) return false;
    sessionStorage.setItem(RELOAD_FLAG, '1');
  } catch {
    return false;
  }
  window.location.reload();
  return true;
};

const clearReloadFlag = () => {
  try {
    sessionStorage.removeItem(RELOAD_FLAG);
  } catch {
    // Storage is blocked: there was no reload to remember.
  }
};

/** Facepunch refused the registration, or the extension got no answer. */
class RegisterError extends Error {}

/** Server prepares the push token, the extension registers it, the server sets the cookie. */
const issueThroughExtension = async (token: string, steamId: string) => {
  const { data: identity } = await axios.post('/api/credentials/prepare');
  const result = await registerThroughExtension({
    authToken: token,
    deviceId: identity.deviceId,
    pushToken: identity.pushToken,
  });
  if (!result.ok || !result.token) {
    trackEvent('credential_register_failed', { status: String(result.status ?? 'no-answer') });
    throw new RegisterError(
      result.status
        ? `Facepunch refused the registration (status ${result.status}).`
        : 'The extension got no answer from Facepunch. Check your connection, VPN and ad blocker.',
    );
  }
  await axios.post('/api/credentials/complete', {
    steamId,
    registeredToken: result.token,
    fcmCredentials: identity.fcmCredentials,
  });
};

const CallbackPage: NextPage = () => {
  const router = useRouter();
  const { token, steamId, error } = router.query;
  const { canRegister, browserType, isExtensionInstalled, isLoading } = useExtensionDetection(EXTENSION_WAIT_MS);
  const [phase, setPhase] = useState<Phase>('loading');
  const [failure, setFailure] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (CREDENTIALS_PAUSED) return;
    // The extension forwards Facepunch's rust-plus:// result here; on failure
    // Facepunch sends ?error=… instead of a token.
    if (typeof error === 'string') {
      trackEvent('credential_login_failed', { reason: error });
      setPhase('login-failed');
      return;
    }
    // Wait until the extension version is known: it decides who registers.
    if (isLoading || started.current) return;
    if (typeof token !== 'string' || typeof steamId !== 'string') return;
    started.current = true;
    // The login got here through the extension, so it is installed. Not
    // seeing it means this load missed it: try the same page once more.
    if (!isExtensionInstalled && reloadOnce()) {
      trackEvent('credential_callback_reloaded');
      return;
    }
    clearReloadFlag();

    const issue = async () => {
      try {
        if (canRegister) {
          await issueThroughExtension(token, steamId);
        } else {
          await axios.get('/api/callback', { params: { token, steamId } });
        }
      } catch (error) {
        console.error('Failed to process the callback:', (error as Error).message);
        const data = axios.isAxiosError(error) ? error.response?.data : undefined;
        if (!canRegister && data?.step === 'register') {
          trackEvent('credential_update_required');
          setPhase('update-extension');
          return;
        }
        setFailure(error instanceof RegisterError ? error.message : data?.message || (error as Error).message);
        setPhase('failed');
        return;
      }
      // The server answered 200 with Set-Cookie. If the browser refused to
      // store it, /display would only show an empty error, so check here
      // and explain instead of redirecting.
      if (!hasLoginFlagCookie()) {
        trackEvent('credential_cookie_blocked');
        setPhase('cookie-blocked');
        return;
      }
      window.location.href = '/display';
    };
    issue();
  }, [token, steamId, error, isLoading, canRegister, isExtensionInstalled]);

  if (CREDENTIALS_PAUSED) {
    return (
      <div className={styles.center}>
        <h1 className={styles.title}>Creating new credentials is paused.</h1>
        <p className={styles.description}>No credentials were created from this login.</p>
        <div className={styles.pausedNotice}>
          <PausedNotice />
        </div>
        <Link className={styles.homeLink} href="/">
          Back to home
        </Link>
      </div>
    );
  }

  if (phase === 'update-extension') {
    return (
      <div className={styles.center}>
        <h1 className={styles.title}>Please update the rustplusplus extension.</h1>
        <p className={styles.description}>
          Your Steam login worked, but Facepunch no longer accepts registrations from this site&apos;s server. Version{' '}
          {MIN_REGISTER_EXTENSION_VERSION} or newer of the extension registers from your own browser instead.
        </p>
        <ul className={styles.steps}>
          <li>Update the extension from the store page, then come back and click Log In again.</li>
          <li>If the store still shows an older version, the update is waiting for store review. Try again later.</li>
        </ul>
        <a
          className={styles.homeLink}
          href={browserType === 'Firefox' ? FIREFOX_STORE_URL : CHROME_STORE_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open the store page
        </a>
        <Link className={styles.homeLink} href="/">
          Back to home
        </Link>
      </div>
    );
  }

  if (phase === 'failed') {
    return (
      <div className={styles.center}>
        <h1 className={styles.title}>Your credentials could not be created.</h1>
        <p className={styles.description}>{failure}</p>
        <ul className={styles.steps}>
          <li>Go back and click Log In again to start with a fresh login.</li>
          <li>If it keeps failing, wait a while: Facepunch&apos;s Rust+ service may be having problems.</li>
        </ul>
        <Link className={styles.homeLink} href="/">
          Back to home
        </Link>
      </div>
    );
  }

  if (phase === 'login-failed') {
    return (
      <div className={styles.center}>
        <h1 className={styles.title}>The Rust+ login did not complete.</h1>
        <p className={styles.description}>
          Facepunch returned an error instead of a login token. This usually means the Steam sign-in was cancelled,
          timed out, or Steam Guard approval was not confirmed.
        </p>
        <ul className={styles.steps}>
          <li>Go back and click Log In again, then finish the Steam sign-in and Steam Guard approval.</li>
          <li>
            Make sure the rustplusplus extension is version 1.1.0 or newer (Facepunch changed the login in October
            2026).
          </li>
          <li>If it keeps failing, sign out of Steam in this browser and start over.</li>
        </ul>
        <Link className={styles.homeLink} href="/">
          Back to home
        </Link>
      </div>
    );
  }

  if (phase === 'cookie-blocked') {
    return (
      <div className={styles.center}>
        <h1 className={styles.title}>Your credentials were created, but your browser did not save them.</h1>
        <p className={styles.description}>
          This page stores the credentials in a cookie for two weeks. The cookie was rejected, which usually means
          cookies are blocked for this site, you are in a private/incognito window, or a privacy extension removed it.
        </p>
        <ul className={styles.steps}>
          <li>Allow cookies for rustplusplus-credentials.netlify.app (first-party cookies are enough).</li>
          <li>Leave private/incognito mode and disable cookie-blocking extensions for this site.</li>
          <li>Then click Log In again to generate a new credential.</li>
        </ul>
        <Link className={styles.homeLink} href="/">
          Back to home
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.center}>
      <h1 className={styles.title}>Creating your credentials, please wait...</h1>
      <Spinner />
    </div>
  );
};

export default CallbackPage;
