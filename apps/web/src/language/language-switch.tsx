import { useTranslation } from 'react-i18next';
import { Button } from '../ui/button.tsx';
import { useLanguage } from './language-provider.tsx';

export function LanguageSwitch() {
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();
  const other = language === 'nl' ? 'en' : 'nl';

  return (
    <Button variant="secondary" onClick={() => setLanguage(other)}>
      {t('language.switch')}
    </Button>
  );
}
