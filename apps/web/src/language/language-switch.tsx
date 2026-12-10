import { useTranslation } from 'react-i18next';
import { useLanguage } from './language-provider.tsx';

export function LanguageSwitch() {
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();
  const other = language === 'nl' ? 'en' : 'nl';

  return (
    <button type="button" onClick={() => setLanguage(other)}>
      {t('language.switch')}
    </button>
  );
}
