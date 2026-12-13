import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordLengthOf } from '@herstelcoach/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Notice } from './error-notice.tsx';
import styles from './new-password-field.module.css';
import { TextField } from './text-field.tsx';

const lengths = { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH };

/** A new password as a form holds it: what is typed, and whether its length was found wrong. */
export interface NewPassword {
  value: string;
  setValue: (value: string) => void;
  /** Whether the length was wrong when it was last judged; the field then says so. */
  wrongLength: boolean;
  /**
   * Judges the length now, counted as the server counts it, and says whether it is right. A form
   * asks this before it sends anything; every other refusal of a password is the server's.
   */
  hasRightLength: () => boolean;
}

export function useNewPassword(): NewPassword {
  const [value, setValue] = useState('');
  const [wrongLength, setWrongLength] = useState(false);

  function hasRightLength(): boolean {
    const right = passwordLengthOf(value) === 'ok';
    setWrongLength(!right);
    return right;
  }

  return { value, setValue, wrongLength, hasRightLength };
}

/** The field for a new password, the rule for one under it, and the rule's refusal when judged. */
export function NewPasswordField({ label, password }: { label: string; password: NewPassword }) {
  const { t } = useTranslation();

  return (
    <>
      <TextField
        label={label}
        type="password"
        autoComplete="new-password"
        value={password.value}
        onChange={password.setValue}
      />
      <p className={styles.rule}>{t('newPassword.rule', lengths)}</p>
      {password.wrongLength && <Notice>{t('newPassword.wrongLength', lengths)}</Notice>}
    </>
  );
}
