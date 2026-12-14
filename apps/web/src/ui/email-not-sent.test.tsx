import { createTranslator, languages } from '@herstelcoach/shared';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { EmailNotSent } from './email-not-sent.tsx';

function renderIn(language: (typeof languages)[number], onResend: () => void) {
  const translator = createTranslator(language);
  render(
    <I18nextProvider i18n={translator}>
      <EmailNotSent onResend={onResend} />
    </I18nextProvider>,
  );
  return translator.t;
}

describe('EmailNotSent', () => {
  it.each(languages)(
    'says, in %s, that the invitation is saved and its email was not sent, announced as it appears',
    (language) => {
      const t = renderIn(language, () => {});

      expect(screen.getByRole('alert')).toHaveTextContent(t('emailNotSent.text'));
      expect(screen.getByRole('button', { name: t('emailNotSent.resend') })).toBeVisible();
    },
  );

  it('sends the email again on its button, once per press', async () => {
    const user = userEvent.setup();
    const onResend = vi.fn();
    const t = renderIn('en', onResend);

    await user.click(screen.getByRole('button', { name: t('emailNotSent.resend') }));

    expect(onResend).toHaveBeenCalledTimes(1);
  });
});
