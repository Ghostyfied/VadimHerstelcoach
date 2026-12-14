import { createTranslator, languages } from '@herstelcoach/shared';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import buttonStyles from './button.module.css';
import { LoadFailed } from './load-failed.tsx';

const retryLabel = 'Once more';

function renderIn(language: (typeof languages)[number], onRetry: () => void) {
  const translator = createTranslator(language);
  render(
    <I18nextProvider i18n={translator}>
      <LoadFailed code="unexpected" retryLabel={retryLabel} onRetry={onRetry} />
    </I18nextProvider>,
  );
  return translator.t;
}

describe('LoadFailed', () => {
  it.each(languages)(
    'says, in %s, what the load failed with, announced as it appears, and offers to try again in the page’s own words',
    (language) => {
      const t = renderIn(language, () => {});

      expect(screen.getByRole('alert')).toHaveTextContent(t('errors.unexpected'));
      const retry = screen.getByRole('button', { name: retryLabel });
      expect(retry).toBeVisible();
      expect(retry).toHaveClass(buttonStyles.secondary ?? 'secondary');
    },
  );

  it('tries again on its button, once per press', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    renderIn('en', onRetry);

    await user.click(screen.getByRole('button', { name: retryLabel }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
