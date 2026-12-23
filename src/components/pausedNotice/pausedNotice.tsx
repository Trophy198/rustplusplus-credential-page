import styles from './pausedNotice.module.css';
import { PAUSED_NOTICE_ID } from '@/lib/site';

/** Shown on every page while CREDENTIALS_PAUSED is on. */
const PausedNotice = () => (
  <aside id={PAUSED_NOTICE_ID} className={styles.notice} role="note">
    <p>
      <strong>Creating new credentials is paused.</strong> Since December 2026 Facepunch blocks third-party Rust+
      tools, including rustplusplus. Connecting a bot can lock Rust+ on your Steam account for about a day, and the
      official Rust+ app can stop working too.
    </p>
    <ul>
      <li>If your bot is still running, stop it. Users report that the lock ends about a day after that.</li>
      <li>Do not keep logging in or creating new credentials. It does not remove the lock.</li>
      <li>
        A{' '}
        <a
          href="https://github.com/KarlisKocins/homeassistant-addon-rustplusplus/issues/158"
          target="_blank"
          rel="noopener noreferrer"
        >
          Facepunch support reply shared by a user
        </a>{' '}
        says unauthorized third-party tools may violate its terms and could lead to account bans.
      </li>
    </ul>
    <p>The guides, tools and docs stay available. Logins will reopen here if Facepunch allows these tools again.</p>
  </aside>
);

export default PausedNotice;
