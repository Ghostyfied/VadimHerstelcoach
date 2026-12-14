import {
  type ActivePractitionerListResponse,
  createTranslator,
  type Language,
  type MeResponse,
  type TeamMember,
  type TeamOverviewResponse,
} from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  activePractitionersAnswer,
  clientListAnswer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  noContentAnswer,
  requestsTo,
  sessionAnswer,
  teamOverviewAnswer,
} from '../../../test-support/fake-api.ts';
import { giveCode } from '../../../test-support/give-code.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import buttonStyles from '../../ui/button.module.css';

type Client = TeamOverviewResponse['clients'][number];

const leakedMessage = 'A developer message that must never reach the screen';

const olga: TeamMember = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Olga Eigenaar',
  roleLabel: 'physio',
  active: true,
};
const kees: TeamMember = {
  id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
  name: 'Kees Kracht',
  roleLabel: 'strength_trainer',
  active: true,
};
const dirk: TeamMember = {
  id: '5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d',
  name: 'Dirk Gestopt',
  roleLabel: 'physio',
  active: false,
};
const tara: TeamMember = {
  id: '1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9',
  name: 'Tara Techniek',
  roleLabel: 'technique_analyst',
  active: true,
};

/** A client with `team`, marked as the server marks it: no member of the team is active. */
function clientWith(id: string, name: string, ...team: TeamMember[]): Client {
  return { id, name, team, noActiveMember: !team.some((member) => member.active) };
}

/** Chris's one member is not active; Bea has two active members; Nora has nobody. */
const chris = clientWith('0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60', 'Chris Cliënt', dirk);
const bea = clientWith('9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', 'Bea Bezet', kees, tara);
const nora = clientWith('2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a', 'Nora Niemand');

const overviewOf = (...clients: Client[]): TeamOverviewResponse => ({ clients });

/** Every active practitioner of the organisation: the owner, Kees and Tara. */
const activePractitioners: ActivePractitionerListResponse = {
  practitioners: [olga, kees, tara].map(({ id, name, roleLabel }) => ({ id, name, roleLabel })),
};

function ownerIn(language: Language): MeResponse {
  return { id: olga.id, name: olga.name, role: 'practitioner', isOwner: true, language };
}

/**
 * The owner's team overview of Chris, Bea and Nora — or of `clients` — for the owner, whose account
 * is in `language`, in a browser that prefers the other language, once the clients are shown; `t`
 * gives the texts in the account's language.
 */
async function overviewPage(
  language: Language,
  answers: Answer[] = [],
  clients: Client[] = [chris, bea, nora],
) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(ownerIn(language)),
    teamOverviewAnswer(overviewOf(...clients)),
    ...answers,
  );
  const { router } = renderApp('/team-overview', { preferred: language === 'nl' ? 'en' : 'nl' });
  const main = await screen.findByRole('main');
  await within(main).findAllByRole('region');
  const { t } = createTranslator(language);
  return { router, fake, main, t, user: userEvent.setup() };
}

/** The block of the client called `name`. */
function blockOf(main: HTMLElement, name: string): HTMLElement {
  return within(main).getByRole('region', { name });
}

/** The row of the member called `name` in a client's block. */
function memberRow(block: HTMLElement, name: string): HTMLElement {
  const row = within(block)
    .queryAllByRole('listitem')
    .find((item) => within(item).queryByText(name) !== null);
  if (row === undefined) {
    throw new Error(`No row for ${name}.`);
  }
  return row;
}

function memberNamesIn(block: HTMLElement): string[] {
  return within(block)
    .queryAllByRole('listitem')
    .map((item) => item.querySelector('strong')?.textContent ?? '');
}

/** Opens the form to add a member in a client's block, and waits for its choices. */
async function openAdding(
  block: HTMLElement,
  t: (key: string) => string,
  user: ReturnType<typeof userEvent.setup>,
) {
  await user.click(within(block).getByRole('button', { name: t('teamOverview.add') }));
  const form = within(block).getByRole('form', { name: t('addMember.heading') });
  await within(form).findByRole('group', { name: t('addMember.choose') });
  return form;
}

function overviewRequests(fake: ReturnType<typeof fakeApi>): number {
  return requestsTo(fake).filter(({ path }) => path === '/api/team-overview').length;
}

function changeRequests(fake: ReturnType<typeof fakeApi>) {
  return requestsTo(fake).filter(({ method }) => method !== 'GET');
}

const membersOf = (client: Client) => `/api/team-overview/${client.id}/members`;

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the team overview', () => {
  // In development React runs a mounting component's effects twice; the built app never does.
  it('asks for the overview once as it opens, also where React runs an effect twice', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      sessionAnswer({ kind: 'full' }),
      meAnswer(ownerIn('en')),
      meAnswer(ownerIn('en')),
      teamOverviewAnswer(overviewOf(chris, bea, nora)),
      teamOverviewAnswer(overviewOf(chris)),
    );

    renderApp('/team-overview', { strict: true });

    expect(await screen.findByText(bea.name)).toBeVisible();
    expect(overviewRequests(fake)).toBe(1);
  });

  it.each(['nl', 'en'] as const)(
    'lists, in the account’s language %s, every client with their team — name, role label, and whether active — under a heading of its own',
    async (language) => {
      const { main, t } = await overviewPage(language);

      expect(
        within(main).getByRole('heading', { level: 1, name: t('teamOverview.heading') }),
      ).toBeVisible();
      expect(
        within(main)
          .getAllByRole('region')
          .map((block) => within(block).getByRole('heading', { level: 2 }).textContent),
      ).toEqual([chris.name, bea.name, nora.name]);

      const chrisBlock = blockOf(main, chris.name);
      expect(memberNamesIn(chrisBlock)).toEqual([dirk.name]);
      expect(
        within(memberRow(chrisBlock, dirk.name)).getByText(t('roleLabels.physio')),
      ).toBeVisible();
      expect(
        within(memberRow(chrisBlock, dirk.name)).getByText(t('teamMember.inactive')),
      ).toBeVisible();

      const beaBlock = blockOf(main, bea.name);
      expect(memberNamesIn(beaBlock)).toEqual([kees.name, tara.name]);
      expect(
        within(memberRow(beaBlock, kees.name)).getByText(t('roleLabels.strength_trainer')),
      ).toBeVisible();
      expect(
        within(memberRow(beaBlock, tara.name)).getByText(t('roleLabels.technique_analyst')),
      ).toBeVisible();
      expect(within(beaBlock).queryByText(t('teamMember.inactive'))).toBeNull();

      const noraBlock = blockOf(main, nora.name);
      expect(within(noraBlock).queryAllByRole('listitem')).toEqual([]);
      expect(within(noraBlock).getByText(t('teamOverview.emptyTeam'))).toBeVisible();
    },
  );

  it.each(['nl', 'en'] as const)(
    'marks, in %s, each client with no active member — one whose members are not active, and one with nobody — and says at the top how many there are',
    async (language) => {
      const { main, t } = await overviewPage(language);
      const mark = t('teamOverview.noActiveMember');

      expect(within(blockOf(main, chris.name)).getByText(mark)).toBeVisible();
      expect(within(blockOf(main, nora.name)).getByText(mark)).toBeVisible();
      expect(within(blockOf(main, bea.name)).queryByText(mark)).toBeNull();
      expect(within(main).getAllByText(mark)).toHaveLength(2);
      expect(within(main).getByText(t('teamOverview.unattended', { number: '2' }))).toBeVisible();
    },
  );

  it('says that every client has an active member when none is marked', async () => {
    const { main, t } = await overviewPage('en', [], [bea]);

    expect(within(main).getByText(t('teamOverview.allAttended'))).toBeVisible();
    expect(within(main).queryByText(t('teamOverview.noActiveMember'))).toBeNull();
  });

  it('says so when the organisation has no clients', async () => {
    fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(ownerIn('en')),
      teamOverviewAnswer(overviewOf()),
    );
    const { t } = renderApp('/team-overview', { preferred: 'en' });

    const main = await screen.findByRole('main');
    expect(await within(main).findByText(t('teamOverview.empty'))).toBeVisible();
    expect(within(main).queryByRole('region')).toBeNull();
  });

  it('marks the owner’s own row in a team', async () => {
    const { main, t } = await overviewPage('en', [], [clientWith(bea.id, bea.name, kees, olga)]);

    expect(
      within(memberRow(blockOf(main, bea.name), olga.name)).getByText(t('teamMember.you')),
    ).toBeVisible();
    expect(within(main).getAllByText(t('teamMember.you'))).toHaveLength(1);
  });

  it('sends a practitioner who is not the owner to the client list, and asks nothing of the overview', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer({ ...ownerIn('en'), id: kees.id, name: kees.name, isOwner: false }),
      clientListAnswer({ clients: [] }),
    );

    const { router } = renderApp('/team-overview', { preferred: 'en' });

    await waitFor(() => expect(router.state.location.pathname).toBe('/clients'));
    expect(requestsTo(fake).map(({ path }) => path)).not.toContain('/api/team-overview');
  });

  it('shows the text of a failed load, and loads the overview again on "try again"', async () => {
    const user = userEvent.setup();
    fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(ownerIn('en')),
      errorOf('unexpected', leakedMessage),
      teamOverviewAnswer(overviewOf(chris, bea, nora)),
    );
    const { t } = renderApp('/team-overview', { preferred: 'en' });

    const main = await screen.findByRole('main');
    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
    expect(screen.queryByText(leakedMessage)).toBeNull();
    await user.click(within(main).getByRole('button', { name: t('teamOverview.retry') }));

    expect(await within(main).findByText(bea.name)).toBeVisible();
  });
});

describe('adding a member from the overview', () => {
  it.each(['nl', 'en'] as const)(
    'offers, in %s, every active practitioner who is not on that client’s team yet, the owner included, with nothing chosen',
    async (language) => {
      const { main, fake, t, user } = await overviewPage(language, [
        activePractitionersAnswer(activePractitioners),
        activePractitionersAnswer(activePractitioners),
      ]);

      const forChris = await openAdding(blockOf(main, chris.name), t, user);
      expect(
        within(forChris)
          .getAllByRole('radio')
          .map((radio) => radio.closest('label')?.textContent),
      ).toEqual([
        `${olga.name} ${t('roleLabels.physio')}`,
        `${kees.name} ${t('roleLabels.strength_trainer')}`,
        `${tara.name} ${t('roleLabels.technique_analyst')}`,
      ]);
      for (const radio of within(forChris).getAllByRole('radio')) {
        expect(radio).not.toBeChecked();
      }
      expect(within(forChris).getByRole('button', { name: t('addMember.submit') })).toHaveClass(
        buttonStyles.primary as string,
      );

      const forBea = await openAdding(blockOf(main, bea.name), t, user);
      expect(
        within(forBea)
          .getAllByRole('radio')
          .map((radio) => radio.closest('label')?.textContent),
      ).toEqual([`${olga.name} ${t('roleLabels.physio')}`]);
      expect(requestsTo(fake).slice(3)).toEqual([
        { method: 'GET', path: '/api/active-practitioners', body: undefined },
        { method: 'GET', path: '/api/active-practitioners', body: undefined },
      ]);
    },
  );

  it.each(['nl', 'en'] as const)(
    'adds the owner themself, in %s: the mark goes, the owner is on the team, and what was done is said at the top of the client’s block',
    async (language) => {
      const { main, fake, t, user } = await overviewPage(language, [
        activePractitionersAnswer(activePractitioners),
        noContentAnswer(204),
        teamOverviewAnswer(overviewOf(clientWith(chris.id, chris.name, dirk, olga), bea, nora)),
      ]);
      const form = await openAdding(blockOf(main, chris.name), t, user);

      await user.click(within(form).getByRole('radio', { name: new RegExp(`^${olga.name} `) }));
      await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

      const block = blockOf(main, chris.name);
      expect(await within(block).findByRole('status')).toHaveTextContent(
        t('teamOverview.done.add', { name: olga.name }),
      );
      await waitFor(() => expect(memberNamesIn(block)).toEqual([dirk.name, olga.name]));
      expect(within(memberRow(block, olga.name)).getByText(t('teamMember.you'))).toBeVisible();
      expect(within(block).queryByText(t('teamOverview.noActiveMember'))).toBeNull();
      expect(within(main).getByText(t('teamOverview.unattended', { number: '1' }))).toBeVisible();
      expect(within(block).queryByRole('form')).toBeNull();
      expect(changeRequests(fake)).toEqual([
        { method: 'POST', path: membersOf(chris), body: { practitionerId: olga.id } },
      ]);
      expect(overviewRequests(fake)).toBe(2);
    },
  );

  it('keeps what is chosen in one client’s form while another client’s form is used', async () => {
    const { main, fake, t, user } = await overviewPage('en', [
      activePractitionersAnswer(activePractitioners),
      activePractitionersAnswer(activePractitioners),
      noContentAnswer(204),
      teamOverviewAnswer(overviewOf(chris, bea, clientWith(nora.id, nora.name, tara))),
    ]);
    const forChris = await openAdding(blockOf(main, chris.name), t, user);
    await user.click(within(forChris).getByRole('radio', { name: new RegExp(`^${kees.name} `) }));
    const forNora = await openAdding(blockOf(main, nora.name), t, user);
    await user.click(within(forNora).getByRole('radio', { name: new RegExp(`^${tara.name} `) }));

    expect(
      within(forChris).getByRole('radio', { name: new RegExp(`^${kees.name} `) }),
    ).toBeChecked();
    await user.click(within(forNora).getByRole('button', { name: t('addMember.submit') }));

    await waitFor(() => expect(memberNamesIn(blockOf(main, nora.name))).toEqual([tara.name]));
    expect(within(blockOf(main, nora.name)).queryByRole('form')).toBeNull();
    expect(
      within(forChris).getByRole('radio', { name: new RegExp(`^${kees.name} `) }),
    ).toBeChecked();
    expect(within(blockOf(main, chris.name)).queryByRole('status')).toBeNull();
    expect(changeRequests(fake)).toEqual([
      { method: 'POST', path: membersOf(nora), body: { practitionerId: tara.id } },
    ]);
  });

  it('asks to choose someone first, and sends nothing, when nobody is chosen', async () => {
    const { main, fake, t, user } = await overviewPage('en', [
      activePractitionersAnswer(activePractitioners),
    ]);
    const form = await openAdding(blockOf(main, chris.name), t, user);

    await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

    expect(await within(form).findByRole('alert')).toHaveTextContent(t('addMember.chooseFirst'));
    expect(changeRequests(fake)).toEqual([]);
  });

  it.each(['nl', 'en'] as const)(
    'shows, in %s, the adding’s own text for a conflict, loads the overview again, and keeps the form with what was chosen',
    async (language) => {
      const { main, fake, t, user } = await overviewPage(language, [
        activePractitionersAnswer(activePractitioners),
        errorOf('conflict', leakedMessage),
        teamOverviewAnswer(overviewOf(chris, bea, nora)),
      ]);
      const form = await openAdding(blockOf(main, chris.name), t, user);
      await user.click(within(form).getByRole('radio', { name: new RegExp(`^${kees.name} `) }));

      await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

      expect(await within(form).findByRole('alert')).toHaveTextContent(t('addMember.conflict'));
      await waitFor(() => expect(overviewRequests(fake)).toBe(2));
      expect(within(form).getByRole('radio', { name: new RegExp(`^${kees.name} `) })).toBeChecked();
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
    },
  );

  it('loads the overview again, with no notice, when the practitioner to add was not found, and shows the team as it now is', async () => {
    const { main, fake, t, user } = await overviewPage('en', [
      activePractitionersAnswer(activePractitioners),
      errorOf('not_found', leakedMessage),
      teamOverviewAnswer(overviewOf(clientWith(chris.id, chris.name, dirk, kees), bea, nora)),
    ]);
    const form = await openAdding(blockOf(main, chris.name), t, user);
    await user.click(within(form).getByRole('radio', { name: new RegExp(`^${tara.name} `) }));

    await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

    await waitFor(() =>
      expect(memberNamesIn(blockOf(main, chris.name))).toEqual([dirk.name, kees.name]),
    );
    expect(overviewRequests(fake)).toBe(2);
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(within(main).queryByRole('status')).toBeNull();
  });

  it.each([
    ['unexpected', errorOf('unexpected', leakedMessage)],
    ['unreachable', noAnswer],
  ] as const)(
    'shows the text for %s in the form and keeps what was chosen',
    async (code, failure) => {
      const { main, fake, t, user } = await overviewPage('en', [
        activePractitionersAnswer(activePractitioners),
        failure,
      ]);
      const form = await openAdding(blockOf(main, chris.name), t, user);
      await user.click(within(form).getByRole('radio', { name: new RegExp(`^${tara.name} `) }));

      await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

      expect(await within(form).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(within(form).getByRole('radio', { name: new RegExp(`^${tara.name} `) })).toBeChecked();
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(overviewRequests(fake)).toBe(1);
    },
  );

  it.each([
    ['a conflict', errorOf('conflict', leakedMessage), 'addMember.conflict', 2],
    ['a failure', noAnswer, 'errors.unreachable', 1],
  ] as const)(
    'says %s on an addition in the form of the client it was for, and not in another client’s open form',
    async (_what, refusal, text, loads) => {
      const { main, fake, t, user } = await overviewPage('en', [
        activePractitionersAnswer(activePractitioners),
        activePractitionersAnswer(activePractitioners),
        refusal,
        teamOverviewAnswer(overviewOf(chris, bea, nora)),
      ]);
      const forChris = await openAdding(blockOf(main, chris.name), t, user);
      const forNora = await openAdding(blockOf(main, nora.name), t, user);
      await user.click(within(forChris).getByRole('radio', { name: new RegExp(`^${kees.name} `) }));

      await user.click(within(forChris).getByRole('button', { name: t('addMember.submit') }));

      expect(await within(forChris).findByRole('alert')).toHaveTextContent(t(text));
      await waitFor(() => expect(overviewRequests(fake)).toBe(loads));
      expect(within(forNora).queryByRole('alert')).toBeNull();
      expect(within(main).getAllByRole('alert')).toHaveLength(1);
    },
  );

  it.each([
    ['a conflict', errorOf('conflict', leakedMessage), 'addMember.conflict', true],
    ['a failure', noAnswer, 'errors.unreachable', false],
  ] as const)(
    'says nothing of %s on an earlier addition in a form that is opened again',
    async (_what, refusal, text, reloads) => {
      const { main, fake, t, user } = await overviewPage('en', [
        activePractitionersAnswer(activePractitioners),
        refusal,
        ...(reloads ? [teamOverviewAnswer(overviewOf(chris, bea, nora))] : []),
        activePractitionersAnswer(activePractitioners),
      ]);
      const block = blockOf(main, chris.name);
      const form = await openAdding(block, t, user);
      await user.click(within(form).getByRole('radio', { name: new RegExp(`^${kees.name} `) }));
      await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));
      expect(await within(form).findByRole('alert')).toHaveTextContent(t(text));
      await waitFor(() => expect(overviewRequests(fake)).toBe(reloads ? 2 : 1));

      await user.click(within(form).getByRole('button', { name: t('addMember.cancel') }));
      const fresh = await openAdding(block, t, user);

      expect(within(fresh).queryByRole('alert')).toBeNull();
      expect(within(main).queryByRole('alert')).toBeNull();
      for (const radio of within(fresh).getAllByRole('radio')) {
        expect(radio).not.toBeChecked();
      }
    },
  );

  it('asks for a code when the server wants a fresh one, and adds once it is given', async () => {
    const { main, fake, t, user } = await overviewPage('en', [
      activePractitionersAnswer(activePractitioners),
      errorOf('second_step_required'),
      noContentAnswer(204),
      noContentAnswer(204),
      teamOverviewAnswer(overviewOf(clientWith(chris.id, chris.name, dirk, olga), bea, nora)),
    ]);
    const form = await openAdding(blockOf(main, chris.name), t, user);
    await user.click(within(form).getByRole('radio', { name: new RegExp(`^${olga.name} `) }));
    await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

    await giveCode(t, user, { code: '987654' });

    expect(await within(blockOf(main, chris.name)).findByRole('status')).toHaveTextContent(
      t('teamOverview.done.add', { name: olga.name }),
    );
    expect(changeRequests(fake)).toEqual([
      { method: 'POST', path: membersOf(chris), body: { practitionerId: olga.id } },
      { method: 'POST', path: '/api/me/reconfirm', body: { code: '987654' } },
      { method: 'POST', path: membersOf(chris), body: { practitionerId: olga.id } },
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(overviewRequests(fake)).toBe(2));
  });

  it('changes nothing and shows no error when the owner closes the dialog without a code, and keeps what was chosen', async () => {
    const { main, fake, t, user } = await overviewPage('en', [
      activePractitionersAnswer(activePractitioners),
      errorOf('second_step_required'),
    ]);
    const form = await openAdding(blockOf(main, chris.name), t, user);
    await user.click(within(form).getByRole('radio', { name: new RegExp(`^${olga.name} `) }));
    await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

    const dialog = await screen.findByRole('dialog', { name: t('reconfirm.heading') });
    await user.click(within(dialog).getByRole('button', { name: t('reconfirm.cancel') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changeRequests(fake)).toHaveLength(1);
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(within(main).queryByRole('status')).toBeNull();
    expect(within(form).getByRole('radio', { name: new RegExp(`^${olga.name} `) })).toBeChecked();
    expect(overviewRequests(fake)).toBe(1);
  });
});

describe('removing a member from the overview', () => {
  it.each(['nl', 'en'] as const)(
    'offers, in %s, to remove every member — the last active one and one who is not active included — as a secondary button',
    async (language) => {
      const { main, t } = await overviewPage(
        language,
        [],
        [chris, clientWith(bea.id, bea.name, kees)],
      );

      for (const [client, member] of [
        [chris, dirk],
        [bea, kees],
      ] as const) {
        const remove = within(memberRow(blockOf(main, client.name), member.name)).getByRole(
          'button',
          { name: t('teamOverview.remove') },
        );
        expect(remove).toHaveClass(buttonStyles.secondary as string);
      }
    },
  );

  it.each(['nl', 'en'] as const)(
    'removes a member with one press, asking nothing, in %s, with a request that has no body, and shows the team as it then is',
    async (language) => {
      const { main, fake, t, user } = await overviewPage(language, [
        noContentAnswer(204),
        teamOverviewAnswer(overviewOf(chris, clientWith(bea.id, bea.name, tara), nora)),
      ]);

      await user.click(
        within(memberRow(blockOf(main, bea.name), kees.name)).getByRole('button', {
          name: t('teamOverview.remove'),
        }),
      );

      const block = blockOf(main, bea.name);
      expect(await within(block).findByRole('status')).toHaveTextContent(
        t('teamOverview.done.remove', { name: kees.name }),
      );
      await waitFor(() => expect(memberNamesIn(block)).toEqual([tara.name]));
      expect(changeRequests(fake)).toEqual([
        { method: 'DELETE', path: `${membersOf(bea)}/${kees.id}`, body: undefined },
      ]);
      expect(overviewRequests(fake)).toBe(2);
      expect(within(main).queryByRole('alert')).toBeNull();
    },
  );

  it('removes the last active member, and the client is then marked', async () => {
    const lone = clientWith(bea.id, bea.name, kees);
    const { main, fake, t, user } = await overviewPage(
      'en',
      [noContentAnswer(204), teamOverviewAnswer(overviewOf(clientWith(bea.id, bea.name)))],
      [lone],
    );

    await user.click(
      within(memberRow(blockOf(main, bea.name), kees.name)).getByRole('button', {
        name: t('teamOverview.remove'),
      }),
    );

    const block = blockOf(main, bea.name);
    expect(await within(block).findByText(t('teamOverview.noActiveMember'))).toBeVisible();
    expect(within(block).getByText(t('teamOverview.emptyTeam'))).toBeVisible();
    expect(changeRequests(fake)).toEqual([
      { method: 'DELETE', path: `${membersOf(bea)}/${kees.id}`, body: undefined },
    ]);
  });

  it('loads the overview again, with no notice, when the member was removed a moment before', async () => {
    const { main, fake, t, user } = await overviewPage('en', [
      errorOf('not_found', leakedMessage),
      teamOverviewAnswer(overviewOf(chris, clientWith(bea.id, bea.name, tara), nora)),
    ]);

    await user.click(
      within(memberRow(blockOf(main, bea.name), kees.name)).getByRole('button', {
        name: t('teamOverview.remove'),
      }),
    );

    await waitFor(() => expect(memberNamesIn(blockOf(main, bea.name))).toEqual([tara.name]));
    expect(overviewRequests(fake)).toBe(2);
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(within(main).queryByRole('status')).toBeNull();
  });

  it('shows the text of any other failure in the client’s block, and leaves the team as shown', async () => {
    const { main, fake, t, user } = await overviewPage('en', [noAnswer]);

    await user.click(
      within(memberRow(blockOf(main, bea.name), kees.name)).getByRole('button', {
        name: t('teamOverview.remove'),
      }),
    );

    const block = blockOf(main, bea.name);
    expect(await within(block).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));
    expect(within(main).getAllByRole('alert')).toHaveLength(1);
    expect(memberNamesIn(block)).toEqual([kees.name, tara.name]);
    expect(overviewRequests(fake)).toBe(1);
  });

  it('asks for a code when the server wants a fresh one, and removes once it is given', async () => {
    const { main, fake, t, user } = await overviewPage('en', [
      errorOf('second_step_required'),
      noContentAnswer(204),
      noContentAnswer(204),
      teamOverviewAnswer(overviewOf(chris, clientWith(bea.id, bea.name, tara), nora)),
    ]);

    await user.click(
      within(memberRow(blockOf(main, bea.name), kees.name)).getByRole('button', {
        name: t('teamOverview.remove'),
      }),
    );
    await giveCode(t, user);

    expect(await within(blockOf(main, bea.name)).findByRole('status')).toHaveTextContent(
      t('teamOverview.done.remove', { name: kees.name }),
    );
    expect(changeRequests(fake).map(({ method, path }) => ({ method, path }))).toEqual([
      { method: 'DELETE', path: `${membersOf(bea)}/${kees.id}` },
      { method: 'POST', path: '/api/me/reconfirm' },
      { method: 'DELETE', path: `${membersOf(bea)}/${kees.id}` },
    ]);
    await waitFor(() => expect(overviewRequests(fake)).toBe(2));
  });

  it('says only what the last change did: an earlier outcome goes when the next change is made', async () => {
    const { main, t, user } = await overviewPage('en', [
      noContentAnswer(204),
      teamOverviewAnswer(overviewOf(chris, clientWith(bea.id, bea.name, tara), nora)),
      noContentAnswer(204),
      teamOverviewAnswer(
        overviewOf(clientWith(chris.id, chris.name), clientWith(bea.id, bea.name, tara), nora),
      ),
    ]);
    await user.click(
      within(memberRow(blockOf(main, bea.name), kees.name)).getByRole('button', {
        name: t('teamOverview.remove'),
      }),
    );
    expect(await within(blockOf(main, bea.name)).findByRole('status')).toBeVisible();

    await user.click(
      within(memberRow(blockOf(main, chris.name), dirk.name)).getByRole('button', {
        name: t('teamOverview.remove'),
      }),
    );

    expect(await within(blockOf(main, chris.name)).findByRole('status')).toHaveTextContent(
      t('teamOverview.done.remove', { name: dirk.name }),
    );
    expect(within(main).getAllByRole('status')).toHaveLength(1);
  });

  it.each([
    ['fails', noAnswer, 'errors.unreachable', 2],
    ['is refused as a conflict', errorOf('conflict', leakedMessage), 'addMember.conflict', 3],
  ] as const)(
    'takes what the last change did away when the next change %s',
    async (_how, refusal, text, loads) => {
      const afterRemoval = overviewOf(chris, clientWith(bea.id, bea.name, tara), nora);
      const { main, fake, t, user } = await overviewPage('en', [
        noContentAnswer(204),
        teamOverviewAnswer(afterRemoval),
        activePractitionersAnswer(activePractitioners),
        refusal,
        teamOverviewAnswer(afterRemoval),
      ]);
      await user.click(
        within(memberRow(blockOf(main, bea.name), kees.name)).getByRole('button', {
          name: t('teamOverview.remove'),
        }),
      );
      expect(await within(blockOf(main, bea.name)).findByRole('status')).toBeVisible();
      await waitFor(() => expect(memberNamesIn(blockOf(main, bea.name))).toEqual([tara.name]));

      const form = await openAdding(blockOf(main, nora.name), t, user);
      await user.click(within(form).getByRole('radio', { name: new RegExp(`^${kees.name} `) }));
      await user.click(within(form).getByRole('button', { name: t('addMember.submit') }));

      expect(await within(form).findByRole('alert')).toHaveTextContent(t(text));
      await waitFor(() => expect(overviewRequests(fake)).toBe(loads));
      expect(within(main).queryByRole('status')).toBeNull();
    },
  );

  it('leaves what the last change did standing while a code is asked for the next one, and after the dialog is closed without one', async () => {
    const { main, fake, t, user } = await overviewPage('en', [
      noContentAnswer(204),
      teamOverviewAnswer(overviewOf(chris, clientWith(bea.id, bea.name, tara), nora)),
      errorOf('second_step_required'),
    ]);
    await user.click(
      within(memberRow(blockOf(main, bea.name), kees.name)).getByRole('button', {
        name: t('teamOverview.remove'),
      }),
    );
    const removed = t('teamOverview.done.remove', { name: kees.name });
    expect(await within(blockOf(main, bea.name)).findByRole('status')).toHaveTextContent(removed);
    await waitFor(() => expect(memberNamesIn(blockOf(main, bea.name))).toEqual([tara.name]));

    await user.click(
      within(memberRow(blockOf(main, chris.name), dirk.name)).getByRole('button', {
        name: t('teamOverview.remove'),
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: t('reconfirm.heading') });

    expect(within(blockOf(main, bea.name)).getByRole('status')).toHaveTextContent(removed);
    await user.click(within(dialog).getByRole('button', { name: t('reconfirm.cancel') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(blockOf(main, bea.name)).getByRole('status')).toHaveTextContent(removed);
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(changeRequests(fake)).toHaveLength(2);
  });
});
