import {
  createTranslator,
  languages,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '@herstelcoach/shared';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import noticeStyles from './error-notice.module.css';
import { NewPasswordField, useNewPassword } from './new-password-field.tsx';

const lengths = { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH };
const label = 'New password';
const judgeButton = 'judge';
const emptyButton = 'empty';

/** A form reduced to the field: a press judges the length and says whether it would be sent. */
function Form({ onJudged }: { onJudged: (right: boolean, value: string) => void }) {
  const password = useNewPassword();
  return (
    <>
      <NewPasswordField label={label} password={password} />
      <button type="button" onClick={() => onJudged(password.hasRightLength(), password.value)}>
        {judgeButton}
      </button>
      <button type="button" onClick={() => password.setValue('')}>
        {emptyButton}
      </button>
    </>
  );
}

function renderForm(language: 'nl' | 'en' = 'en') {
  const onJudged = vi.fn<(right: boolean, value: string) => void>();
  const translator = createTranslator(language);
  render(
    <I18nextProvider i18n={translator}>
      <Form onJudged={onJudged} />
    </I18nextProvider>,
  );
  return { onJudged, t: translator.t, field: screen.getByLabelText(label) };
}

async function judge(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: judgeButton }));
}

describe('NewPasswordField', () => {
  it.each(languages)('is a field for a new password with the rule under it, in %s', (language) => {
    const { field, t } = renderForm(language);

    expect(field).toHaveAttribute('type', 'password');
    expect(field).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.getByText(t('newPassword.rule', lengths))).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['one character short', 'a'.repeat(PASSWORD_MIN_LENGTH - 1)],
    ['one character long', 'a'.repeat(PASSWORD_MAX_LENGTH + 1)],
    // Six emoji are six characters as the server counts them, twelve as a text's length says.
    ['six emoji', '🙂'.repeat(6)],
    ['empty', ''],
  ])(
    'says the length is wrong for a password %s, in the look of an error notice, and keeps it',
    async (_what, typed) => {
      const { field, onJudged, t } = renderForm();
      if (typed !== '') {
        await userEvent.type(field, typed);
      }

      await judge();

      expect(onJudged).toHaveBeenLastCalledWith(false, typed);
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toBe(t('newPassword.wrongLength', lengths));
      expect(alert).toHaveClass(noticeStyles.notice ?? '');
      expect(field).toHaveValue(typed);
    },
  );

  it.each([
    ['of the least length', 'a'.repeat(PASSWORD_MIN_LENGTH)],
    ['of the greatest length', 'a'.repeat(PASSWORD_MAX_LENGTH)],
    ['of twelve emoji', '🙂'.repeat(12)],
  ])('lets a password %s through and says nothing', async (_what, typed) => {
    const { field, onJudged } = renderForm();
    await userEvent.type(field, typed);

    await judge();

    expect(onJudged).toHaveBeenLastCalledWith(true, typed);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('takes the length’s text away once a corrected password is judged', async () => {
    const { field, onJudged } = renderForm();
    await userEvent.type(field, 'too short');
    await judge();
    expect(screen.getByRole('alert')).toBeVisible();

    await userEvent.type(field, ' and now long enough');
    await judge();

    expect(onJudged).toHaveBeenLastCalledWith(true, 'too short and now long enough');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is emptied by the form that holds it', async () => {
    const { field } = renderForm();
    await userEvent.type(field, 'a password of some length');

    await userEvent.click(screen.getByRole('button', { name: emptyButton }));

    expect(field).toHaveValue('');
  });
});
