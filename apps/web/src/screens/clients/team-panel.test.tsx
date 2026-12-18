import {
  type ActivePractitionerListResponse,
  type ClientSummaryResponse,
  createTranslator,
  type Language,
  type MeResponse,
  type TeamMember,
} from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  activePractitionersAnswer,
  clientListAnswer,
  clientSummaryAnswer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  noContentAnswer,
  quietClientPageAnswers,
  requestsTo,
  sessionAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import buttonStyles from '../../ui/button.module.css';

const leakedMessage = 'A developer message that must never reach the screen';
const clientId = '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60';
const summaryPath = `/api/clients/${clientId}`;
const membersPath = `/api/clients/${clientId}/team-members`;

const sam: TeamMember = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Sam Proef',
  roleLabel: 'physio',
  active: true,
};
const kees: TeamMember = {
  id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
  name: 'Kees Kracht',
  roleLabel: 'strength_trainer',
  active: true,
};
const ilse: TeamMember = {
  id: '5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d',
  name: 'Ilse Inactief',
  roleLabel: 'technique_analyst',
  active: false,
};
const tara: TeamMember = {
  id: '1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9',
  name: 'Tara Techniek',
  roleLabel: 'technique_analyst',
  active: true,
};

/** Sam, signed in, whose account is in `language`. */
function samIn(language: Language): MeResponse {
  return { id: sam.id, name: sam.name, role: 'practitioner', isOwner: false, language };
}

const summaryWith = (...team: TeamMember[]): ClientSummaryResponse => ({
  name: 'Chris Cliënt',
  state: 'active',
  team,
});

/** Every active practitioner of the organisation: Sam, Kees and Tara. */
const activePractitioners: ActivePractitionerListResponse = {
  practitioners: [sam, kees, tara].map(({ id, name, roleLabel }) => ({ id, name, roleLabel })),
};

/**
 * The summary of the client for Sam, whose account is in `language`, once the team is shown; `t`
 * gives the texts in the account's language.
 */
async function teamOf(language: Language, team: TeamMember[], ...answers: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(samIn(language)),
    clientSummaryAnswer(summaryWith(...team)),
    ...quietClientPageAnswers(),
    ...answers,
  );
  const { router } = renderApp(`/clients/${clientId}`, {
    preferred: language === 'nl' ? 'en' : 'nl',
  });
  const main = await screen.findByRole('main');
  const { t } = createTranslator(language);
  await within(main).findByRole('heading', { level: 2, name: t('teamPanel.heading') });
  return { router, fake, main, t, user: userEvent.setup() };
}

/** The row of the team member called `name`. */
function rowOf(main: HTMLElement, name: string): HTMLElement {
  const row = within(main)
    .getAllByRole('listitem')
    .find((item) => within(item).queryByText(name) !== null);
  if (row === undefined) {
    throw new Error(`No row for ${name}.`);
  }
  return row;
}

function namesIn(main: HTMLElement): string[] {
  return within(main)
    .getAllByRole('listitem')
    .map((item) => item.querySelector('strong')?.textContent ?? '');
}

/** Opens the form to add a member, and waits for its choices. */
async function openAdding(
  main: HTMLElement,
  t: (key: string) => string,
  user: ReturnType<typeof userEvent.setup>,
) {
  await user.click(within(main).getByRole('button', { name: t('teamPanel.add') }));
  const form = within(main).getByRole('form', { name: t('addMember.heading') });
  await within(form).findByRole('group', { name: t('addMember.choose') });
  return form;
}

function summaryRequests(fake: ReturnType<typeof fakeApi>): number {
  return requestsTo(fake).filter(({ path }) => path === summaryPath).length;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('removing a member from the team', () => {
  it.each(['nl', 'en'] as const)(
    'offers, in %s, to remove each member, the practitioner themself as leaving the team',
    async (language) => {
      const { main, t } = await teamOf(language, [sam, kees, ilse]);

      expect(
        within(rowOf(main, 'Sam Proef')).getByRole('button', { name: t('teamPanel.leave') }),
      ).toBeVisible();
      expect(
        within(rowOf(main, 'Kees Kracht')).getByRole('button', { name: t('teamPanel.remove') }),
      ).toBeVisible();
      expect(
        within(rowOf(main, 'Ilse Inactief')).getByRole('button', { name: t('teamPanel.remove') }),
      ).toBeVisible();
    },
  );

  it('does not offer to remove the last active member, and does offer to remove one who is not active', async () => {
    const { main, t } = await teamOf('en', [sam, ilse]);

    expect(within(rowOf(main, 'Sam Proef')).queryByRole('button')).toBeNull();
    expect(
      within(rowOf(main, 'Ilse Inactief')).getByRole('button', { name: t('teamPanel.remove') }),
    ).toBeVisible();
  });

  it('removes a colleague with a request that has no body, and shows the team as it then is', async () => {
    const { main, fake, t, user } = await teamOf(
      'en',
      [sam, kees],
      noContentAnswer(204),
      clientSummaryAnswer(summaryWith(sam)),
    );

    await user.click(
      within(rowOf(main, 'Kees Kracht')).getByRole('button', { name: t('teamPanel.remove') }),
    );

    await waitFor(() => expect(namesIn(main)).toEqual(['Sam Proef']));
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(requestsTo(fake).slice(5)).toEqual([
      { method: 'DELETE', path: `${membersPath}/${kees.id}`, body: undefined },
      { method: 'GET', path: summaryPath, body: undefined },
    ]);
  });

  it.each(['nl', 'en'] as const)(
    'asks first, in %s, when the practitioner leaves the team themself, sends nothing until they confirm, and offers to leave again after "stay"',
    async (language) => {
      const { fake, t, user, main } = await teamOf(language, [sam, kees]);
      const own = () => rowOf(main, 'Sam Proef');

      await user.click(within(own()).getByRole('button', { name: t('teamPanel.leave') }));

      expect(within(own()).getByText(t('teamPanel.leaveQuestion'))).toBeVisible();
      expect(within(own()).queryByRole('button', { name: t('teamPanel.leave') })).toBeNull();
      const confirm = within(own()).getByRole('button', { name: t('teamPanel.leaveConfirm') });
      expect(confirm).toHaveClass(buttonStyles.secondary ?? 'secondary');
      expect(requestsTo(fake)).toHaveLength(5);

      await user.click(within(own()).getByRole('button', { name: t('teamPanel.leaveCancel') }));

      expect(within(own()).queryByText(t('teamPanel.leaveQuestion'))).toBeNull();
      expect(within(own()).getByRole('button', { name: t('teamPanel.leave') })).toBeVisible();
      expect(requestsTo(fake)).toHaveLength(5);
    },
  );

  it('takes a practitioner who confirms leaving the team to their client list, which they no longer reach the client from', async () => {
    const { router, fake, t, user, main } = await teamOf(
      'en',
      [sam, kees],
      noContentAnswer(204),
      clientListAnswer({ clients: [] }),
    );

    await user.click(
      within(rowOf(main, 'Sam Proef')).getByRole('button', { name: t('teamPanel.leave') }),
    );
    await user.click(
      within(rowOf(main, 'Sam Proef')).getByRole('button', { name: t('teamPanel.leaveConfirm') }),
    );

    await waitFor(() => expect(router.state.location.pathname).toBe('/clients'));
    expect(await screen.findByText(t('clients.empty'))).toBeVisible();
    expect(requestsTo(fake).slice(5)).toEqual([
      { method: 'DELETE', path: `${membersPath}/${sam.id}`, body: undefined },
      { method: 'GET', path: '/api/clients', body: undefined },
    ]);
  });

  it('shows the removal’s own text for a conflict, and loads the summary again', async () => {
    const { main, fake, t, user } = await teamOf(
      'en',
      [sam, kees],
      errorOf('conflict', leakedMessage),
      clientSummaryAnswer(summaryWith(sam, { ...kees, active: false })),
    );

    await user.click(
      within(rowOf(main, 'Sam Proef')).getByRole('button', { name: t('teamPanel.leave') }),
    );
    await user.click(
      within(rowOf(main, 'Sam Proef')).getByRole('button', { name: t('teamPanel.leaveConfirm') }),
    );

    expect(await within(main).findByRole('alert')).toHaveTextContent(
      t('teamPanel.conflict.remove'),
    );
    await waitFor(() =>
      expect(within(rowOf(main, 'Kees Kracht')).getByText(t('teamMember.inactive'))).toBeVisible(),
    );
    expect(within(main).getByRole('alert')).toHaveTextContent(t('teamPanel.conflict.remove'));
    expect(summaryRequests(fake)).toBe(2);
  });

  it('loads the summary again, with no notice, when the member to remove was not found, and shows the team as it now is', async () => {
    const { main, fake, t, user } = await teamOf(
      'en',
      [sam, kees],
      errorOf('not_found', leakedMessage),
      clientSummaryAnswer(summaryWith(sam)),
    );

    await user.click(
      within(rowOf(main, 'Kees Kracht')).getByRole('button', { name: t('teamPanel.remove') }),
    );

    await waitFor(() => expect(namesIn(main)).toEqual(['Sam Proef']));
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(summaryRequests(fake)).toBe(2);
  });

  it('loads the summary again when the practitioner no longer reaches the client, which then shows the not-found text and no summary', async () => {
    const { main, t, user } = await teamOf(
      'en',
      [sam, kees],
      errorOf('not_found'),
      errorOf('not_found'),
    );

    await user.click(
      within(rowOf(main, 'Kees Kracht')).getByRole('button', { name: t('teamPanel.remove') }),
    );

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.not_found'));
    expect(within(main).queryByRole('list')).toBeNull();
    expect(within(main).queryByText(t('teamPanel.heading'))).toBeNull();
  });

  it.each([
    ['unexpected', errorOf('unexpected', leakedMessage)],
    ['unreachable', noAnswer],
  ] as const)('shows the text for %s and leaves the team as shown', async (code, failure) => {
    const { main, fake, t, user } = await teamOf('en', [sam, kees], failure);

    await user.click(
      within(rowOf(main, 'Kees Kracht')).getByRole('button', { name: t('teamPanel.remove') }),
    );

    expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    expect(namesIn(main)).toEqual(['Sam Proef', 'Kees Kracht']);
    expect(summaryRequests(fake)).toBe(1);
  });
});

describe('adding a member to the team', () => {
  it.each(['nl', 'en'] as const)(
    'offers, in %s, each active practitioner who is not on the team yet, with their role label, and nothing chosen',
    async (language) => {
      const { main, fake, t, user } = await teamOf(
        language,
        [sam, ilse],
        activePractitionersAnswer(activePractitioners),
      );

      const form = await openAdding(main, t, user);

      const choices = within(form).getAllByRole('radio');
      expect(choices).toHaveLength(2);
      expect(
        within(form).getByRole('radio', {
          name: `Kees Kracht ${t('roleLabels.strength_trainer')}`,
        }),
      ).not.toBeChecked();
      expect(
        within(form).getByRole('radio', {
          name: `Tara Techniek ${t('roleLabels.technique_analyst')}`,
        }),
      ).not.toBeChecked();
      expect(within(form).queryByRole('radio', { name: /Sam Proef/ })).toBeNull();
      // The form's own action is its primary button.
      expect(within(form).getByRole('button', { name: t('addMember.submit') })).toHaveClass(
        buttonStyles.primary ?? 'primary',
      );
      expect(within(form).getByRole('button', { name: t('addMember.cancel') })).toHaveClass(
        buttonStyles.secondary ?? 'secondary',
      );
      expect(requestsTo(fake).slice(5)).toEqual([
        { method: 'GET', path: '/api/active-practitioners', body: undefined },
      ]);
    },
  );

  it('adds the chosen practitioner, closes the form and shows the team as it then is', async () => {
    const { main, fake, t, user } = await teamOf(
      'en',
      [sam],
      activePractitionersAnswer(activePractitioners),
      noContentAnswer(204),
      clientSummaryAnswer(summaryWith(sam, tara)),
    );
    const form = await openAdding(main, t, user);

    await user.click(within(form).getByRole('radio', { name: /Tara Techniek/ }));
    await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

    await waitFor(() => expect(namesIn(main)).toEqual(['Sam Proef', 'Tara Techniek']));
    expect(within(main).queryByRole('form')).toBeNull();
    expect(within(main).getByRole('button', { name: t('teamPanel.add') })).toBeVisible();
    expect(requestsTo(fake).slice(6)).toEqual([
      { method: 'POST', path: membersPath, body: { practitionerId: tara.id } },
      { method: 'GET', path: summaryPath, body: undefined },
    ]);
  });

  it('asks to choose someone first, and sends nothing, when nobody is chosen', async () => {
    const { main, fake, t, user } = await teamOf(
      'en',
      [sam],
      activePractitionersAnswer(activePractitioners),
    );
    const form = await openAdding(main, t, user);

    await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

    expect(await within(form).findByRole('alert')).toHaveTextContent(t('addMember.chooseFirst'));
    expect(requestsTo(fake)).toHaveLength(6);
  });

  it('says so when every active practitioner is on the team already, and closes on cancel', async () => {
    const { main, t, user } = await teamOf(
      'en',
      [sam, kees, tara],
      activePractitionersAnswer(activePractitioners),
    );
    await user.click(within(main).getByRole('button', { name: t('teamPanel.add') }));
    const form = within(main).getByRole('form', { name: t('addMember.heading') });

    expect(await within(form).findByText(t('addMember.noneToAdd'))).toBeVisible();
    expect(within(form).queryByRole('radio')).toBeNull();

    await user.click(within(form).getByRole('button', { name: t('addMember.cancel') }));
    expect(within(main).queryByRole('form')).toBeNull();
  });

  it('shows the adding’s own text for a conflict, loads the summary again, and keeps the form with what was chosen', async () => {
    const { main, fake, t, user } = await teamOf(
      'en',
      [sam],
      activePractitionersAnswer(activePractitioners),
      errorOf('conflict', leakedMessage),
      clientSummaryAnswer(summaryWith(sam)),
    );
    const form = await openAdding(main, t, user);
    await user.click(within(form).getByRole('radio', { name: /Kees Kracht/ }));

    await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('addMember.conflict'));
    await waitFor(() => expect(summaryRequests(fake)).toBe(2));
    expect(within(form).getByRole('radio', { name: /Kees Kracht/ })).toBeChecked();
    expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
  });

  it('loads the summary again, with no notice, when the practitioner to add was not found, and shows the team as it now is', async () => {
    const { main, fake, t, user } = await teamOf(
      'en',
      [sam],
      activePractitionersAnswer(activePractitioners),
      errorOf('not_found'),
      clientSummaryAnswer(summaryWith(sam, { ...kees, active: false })),
    );
    const form = await openAdding(main, t, user);
    await user.click(within(form).getByRole('radio', { name: /Tara Techniek/ }));

    await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

    await waitFor(() => expect(namesIn(main)).toEqual(['Sam Proef', 'Kees Kracht']));
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(summaryRequests(fake)).toBe(2);
  });

  it('loads the summary again when the practitioner no longer reaches the client, which then shows the not-found text and no summary', async () => {
    const { main, t, user } = await teamOf(
      'en',
      [sam],
      activePractitionersAnswer(activePractitioners),
      errorOf('not_found'),
      errorOf('not_found'),
    );
    const form = await openAdding(main, t, user);
    await user.click(within(form).getByRole('radio', { name: /Tara Techniek/ }));

    await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.not_found'));
    expect(within(main).queryByRole('form')).toBeNull();
    expect(within(main).queryByText(t('teamPanel.heading'))).toBeNull();
  });

  it.each([
    ['unexpected', errorOf('unexpected', leakedMessage)],
    ['unreachable', noAnswer],
  ] as const)('shows the text for %s and keeps what was chosen', async (code, failure) => {
    const { main, fake, t, user } = await teamOf(
      'en',
      [sam],
      activePractitionersAnswer(activePractitioners),
      failure,
    );
    const form = await openAdding(main, t, user);
    await user.click(within(form).getByRole('radio', { name: /Tara Techniek/ }));

    await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

    expect(await within(form).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
    expect(within(form).getByRole('radio', { name: /Tara Techniek/ })).toBeChecked();
    expect(summaryRequests(fake)).toBe(1);
  });

  it('shows the text of a failed load of the practitioners, and loads them again on "try again"', async () => {
    const { main, t, user } = await teamOf(
      'en',
      [sam],
      errorOf('unexpected', leakedMessage),
      activePractitionersAnswer(activePractitioners),
    );
    await user.click(within(main).getByRole('button', { name: t('teamPanel.add') }));
    const form = within(main).getByRole('form', { name: t('addMember.heading') });

    expect(await within(form).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
    expect(within(main).queryByText(leakedMessage, { exact: false })).toBeNull();
    await user.click(within(form).getByRole('button', { name: t('addMember.retry') }));

    expect(await within(form).findAllByRole('radio')).toHaveLength(2);
  });
});
