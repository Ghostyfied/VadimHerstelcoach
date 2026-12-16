import { type CodeRequest, secondStepResponseSchema } from '@herstelcoach/shared';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../../api/api-client.ts';
import { useSession } from '../../session/session-provider.tsx';
import { useSubmit } from '../../session/use-submit.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice } from '../../ui/error-notice.tsx';
import { PageHeading } from '../../ui/page-heading.tsx';
import { Panel } from '../../ui/panel.tsx';
import { TextField } from '../../ui/text-field.tsx';
import styles from './second-step-page.module.css';

/**
 * One field for a code from the authenticator app or a recovery code; the server tells the two
 * apart. `not_signed_in` means the second-step session is over, so the session is asked for again
 * and the guards send the person to sign in. "Cancel" signs out, so that nobody is held here.
 */
export function SecondStepPage() {
  const { t } = useTranslation();
  const { refresh } = useSession();
  const [code, setCode] = useState('');
  const { failure, submit } = useSubmit();

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body: CodeRequest = { code };
    void submit(async () => {
      await apiRequest(secondStepResponseSchema, '/auth/second-step', { method: 'POST', body });
      await refresh();
    });
  }

  function cancel() {
    void submit(async () => {
      await apiRequest(null, '/auth/sign-out', { method: 'POST' });
      await refresh();
    });
  }

  return (
    <div className={styles.page}>
      <PageHeading>{t('secondStep.heading')}</PageHeading>
      <Panel>
        <form className={styles.form} noValidate onSubmit={confirm}>
          <p className={styles.help}>{t('secondStep.help')}</p>
          <TextField
            label={t('secondStep.code')}
            type="text"
            autoComplete="one-time-code"
            value={code}
            onChange={setCode}
          />
          {failure !== null && <ErrorNotice code={failure} />}
          <div className={styles.actions}>
            <Button variant="primary" type="submit">
              {t('secondStep.submit')}
            </Button>
            <Button variant="secondary" onClick={cancel}>
              {t('secondStep.cancel')}
            </Button>
          </div>
        </form>
      </Panel>
    </div>
  );
}
