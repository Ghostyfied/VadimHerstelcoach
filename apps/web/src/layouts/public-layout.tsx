import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { LanguageSwitch } from '../language/language-switch.tsx';
import { TopBar } from '../ui/top-bar.tsx';
import styles from './public-layout.module.css';

export function PublicLayout() {
  const { t } = useTranslation();

  return (
    <>
      <TopBar title={t('app.title')}>
        <LanguageSwitch />
      </TopBar>
      <main className={styles.content}>
        <Outlet />
      </main>
    </>
  );
}
