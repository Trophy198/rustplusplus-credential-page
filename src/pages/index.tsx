import type { NextPage } from 'next';
import styles from './mainpage.module.css';
import HeroSection from '@/components/homepage/heroSection';
import FeatureSection from '@/components/homepage/featureSection';
import ExtensionSection from '@/components/homepage/extensionSection';
import { CREDENTIALS_PAUSED } from '@/lib/site';

const Home: NextPage = () => {
  return (
    <div className={styles.wrapper}>
      <HeroSection />
      <FeatureSection />
      {!CREDENTIALS_PAUSED && <ExtensionSection />}
    </div>
  );
};

export default Home;
