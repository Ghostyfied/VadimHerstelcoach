import { createTranslator, errorCodes, languages } from '@herstelcoach/shared';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import styles from './error-notice.module.css';
import { ErrorNotice } from './error-notice.tsx';

const codes = [...errorCodes, 'unreachable'] as const;

describe('ErrorNotice', () => {
  it.each(languages.flatMap((language) => codes.map((code) => [language, code] as const)))(
    'shows, in %s, the translated text for %s',
    (language, code) => {
      const translator = createTranslator(language);
      render(
        <I18nextProvider i18n={translator}>
          <ErrorNotice code={code} />
        </I18nextProvider>,
      );

      const notice = screen.getByRole('alert');
      expect(notice.textContent).toBe(translator.t(`errors.${code}`));
      expect(notice).toHaveClass(styles.notice ?? '');
    },
  );
});
