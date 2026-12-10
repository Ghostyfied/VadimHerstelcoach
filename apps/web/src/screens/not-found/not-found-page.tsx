import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { PageHeading } from '../../ui/page-heading.tsx';

export function NotFoundPage() {
  const { t } = useTranslation();

  return (
    <>
      <PageHeading>{t('notFound.heading')}</PageHeading>
      <p>
        <Link to="/">{t('notFound.toStart')}</Link>
      </p>
    </>
  );
}
