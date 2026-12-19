import {
  type ClientOverview,
  type InactivityDaysInput,
  MAX_INACTIVITY_DAYS,
} from '@herstelcoach/shared';
import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../../api/api-client.ts';
import { useChange } from '../../session/use-change.ts';
import { Button } from '../../ui/button.tsx';
import { ErrorNotice, Notice } from '../../ui/error-notice.tsx';
import formStyles from '../../ui/form.module.css';
import { Panel } from '../../ui/panel.tsx';
import headingStyles from '../../ui/section-heading.module.css';
import { daysIn, WholeNumberField } from '../../ui/whole-number-field.tsx';
import styles from './inactivity-days-panel.module.css';

type Days = ClientOverview['days'];

interface InactivityDaysPanelProps {
  clientId: string;
  days: Days;
  /** Loads the overview again, with everything else on the page that a change shows in. */
  reload: () => Promise<void>;
}

/**
 * A client's inactivity days on their page, for their team: the number that applies and whose it
 * is, the client's own or the practice's; a number of the client's own, 1 to 90, and "Use the
 * practice setting" while they have one.
 */
export function InactivityDaysPanel({ clientId, days, reload }: InactivityDaysPanelProps) {
  const { t } = useTranslation();
  const heading = useId();

  return (
    <Panel>
      <section aria-labelledby={heading} className={styles.panel}>
        <h2 id={heading} className={headingStyles.heading}>
          {t('clientDays.heading')}
        </h2>
        <p className={styles.text}>
          {days.own === null
            ? t('clientDays.practice', { count: days.practice })
            : t('clientDays.own', { count: days.own })}
        </p>
        {/* A change of what applies starts the field again from what applies now. */}
        <DaysForm key={String(days.own)} clientId={clientId} days={days} reload={reload} />
      </section>
    </Panel>
  );
}

/**
 * The client's own number, starting from the number that applies. A number outside 1 to 90 is
 * marked and not sent; what was typed stays after a failed save.
 */
function DaysForm({ clientId, days, reload }: InactivityDaysPanelProps) {
  const { t } = useTranslation();
  const applies = days.own ?? days.practice;
  const [text, setText] = useState(String(applies));
  const [wrong, setWrong] = useState(false);
  const { failure, run } = useChange<'save' | 'clear'>(reload);

  function send(action: 'save' | 'clear', body: InactivityDaysInput) {
    void run(action, async () => {
      await apiRequest(null, `/clients/${encodeURIComponent(clientId)}/inactivity-days`, {
        method: 'PUT',
        body,
      });
      await reload();
    });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const own = daysIn(text);
    setWrong(own === null);
    if (own !== null) {
      send('save', { days: own });
    }
  }

  function followPractice() {
    setWrong(false);
    send('clear', { days: null });
  }

  // No accessible name of its own: the panel's heading names the region that holds it.
  return (
    <form className={formStyles.form} noValidate onSubmit={save}>
      <WholeNumberField
        label={t('clientDays.label')}
        unitOf={(count) => t('clientDays.unit', { count })}
        text={text}
        onChange={setText}
        wrong={wrong}
        fallback={applies}
      />
      {wrong && <Notice>{t('clientDays.wrong', { max: MAX_INACTIVITY_DAYS })}</Notice>}
      {!wrong && failure !== null && <ErrorNotice code={failure} />}
      <div className={formStyles.actions}>
        <Button variant="secondary" type="submit">
          {t('clientDays.save')}
        </Button>
        {days.own !== null && (
          <Button variant="secondary" onClick={followPractice}>
            {t('clientDays.usePractice')}
          </Button>
        )}
      </div>
    </form>
  );
}
