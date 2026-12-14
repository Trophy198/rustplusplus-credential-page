import useExtensionDetection from '@/hooks/useExtensionDetection';
import { CHROME_STORE_URL, FIREFOX_STORE_URL, MIN_REGISTER_EXTENSION_VERSION } from '@/lib/site';
import styles from '../mobileNotice/mobileNotice.module.css';

/**
 * Since December 2026 Facepunch rejects the registration from our servers, so
 * extensions older than MIN_REGISTER_EXTENSION_VERSION cannot get credentials.
 * Tell those users to update.
 */
const ExtensionNotice = () => {
  const { isExtensionInstalled, canRegister, extensionVersion, browserType, isLoading } = useExtensionDetection();
  if (isLoading || !isExtensionInstalled || canRegister) return null;

  const store = browserType === 'Firefox' ? FIREFOX_STORE_URL : CHROME_STORE_URL;
  return (
    <aside className={styles.notice} role="note">
      <strong>Update the rustplusplus extension.</strong> Facepunch no longer accepts registrations from this
      site&apos;s server, so logging in with your version{extensionVersion ? ` (${extensionVersion})` : ''} will most
      likely fail. Version {MIN_REGISTER_EXTENSION_VERSION} or newer registers from your own browser instead:{' '}
      <a href={store} target="_blank" rel="noopener noreferrer">
        open the store page
      </a>
      . If the store still shows an older version, the update is waiting for store review. Browsers update extensions
      automatically within a day; in Chrome you can force it from <code>chrome://extensions</code> with Developer mode
      on and the Update button.
    </aside>
  );
};

export default ExtensionNotice;
