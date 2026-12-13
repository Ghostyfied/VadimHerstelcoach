import { useTranslation } from 'react-i18next';
import { useMe } from '../../session/session-provider.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';

/** The page a signed-in person lands on, until each role has a start page of its own. */
export function HomePage() {
  const { t } = useTranslation();
  const me = useMe();

  return <PageHeading>{t('home.greeting', { name: me.name })}</PageHeading>;
}
