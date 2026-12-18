import {
  type ClientOverview,
  type ClientSummaryResponse,
  createTranslator,
  type ErrorCode,
  type Language,
  type MeResponse,
} from '@herstelcoach/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientInvitationAnswer,
  clientOverviewAnswer,
  clientSummaryAnswer,
  errorOf,
  fakeApi,
  feedAnswer,
  meAnswer,
  noAnswer,
  pendingAnswer,
  quietClientPageAnswers,
  requestsTo,
  sessionAnswer,
  signedOutAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

const leakedMessage = 'A developer message that must never reach the screen';
const practitionerId = '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e';
const clientId = '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60';
const summaryPath = `/api/clients/${clientId}`;
const invitationPath = `/api/clients/${clientId}/invitation`;

function practitionerIn(language: Language): MeResponse {
  return { id: practitionerId, name: 'Sam Proef', role: 'practitioner', isOwner: false, language };
}

const invited: ClientSummaryResponse = {
  name: 'Chris Cliënt',
  state: 'invited',
  team: [
    { id: practitionerId, name: 'Sam Proef', roleLabel: 'physio', active: true },
    {
      id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
      name: 'Kees Kracht',
      roleLabel: 'strength_trainer',
      active: false,
    },
  ],
};

const active: ClientSummaryResponse = { ...invited, state: 'active' };

const overviewPath = `${summaryPath}/overview`;
const feedPath = `${summaryPath}/feed?limit=30`;

const nothingOpen: ClientOverview = {
  signals: [],
  openItems: [],
  handled: null,
  trajectory: null,
  next: null,
  days: { own: null, practice: 7 },
};

/**
 * The summary of the client `clientId` for a practitioner whose account is in `language`, for a
 * browser that prefers the other language; `t` gives the texts in the account's language.
 */
async function summaryOf(language: Language, ...answers: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(practitionerIn(language)),
    ...answers,
  );
  const { router } = renderApp(`/clients/${clientId}`, {
    preferred: language === 'nl' ? 'en' : 'nl',
  });
  const main = await screen.findByRole('main');
  return { router, fake, main, t: createTranslator(language).t, user: userEvent.setup() };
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

describe('the client summary', () => {
  it.each(['nl', 'en'] as const)(
    'shows, in %s, the client’s name and state and the team: each member’s name and role label, the practitioner themself marked, a member who is not active in the practitioner’s own words',
    async (language) => {
      const { main, fake, t } = await summaryOf(
        language,
        clientSummaryAnswer(active),
        ...quietClientPageAnswers(),
      );

      expect(
        await within(main).findByRole('heading', { level: 1, name: 'Chris Cliënt' }),
      ).toBeVisible();
      expect(
        within(main).getByText(t('clientSummary.state', { state: t('accountStates.active') })),
      ).toBeVisible();
      expect(
        within(main).getByRole('heading', { level: 2, name: t('teamPanel.heading') }),
      ).toBeVisible();
      const members = within(main).getAllByRole('listitem');
      expect(members).toHaveLength(2);
      const [sam, kees] = members as [HTMLElement, HTMLElement];
      expect(within(sam).getByText('Sam Proef')).toBeVisible();
      expect(within(sam).getByText(t('teamMember.you'))).toBeVisible();
      expect(within(sam).getByText(t('roleLabels.physio'))).toBeVisible();
      expect(within(sam).queryByText(t('teamMember.inactive'))).toBeNull();
      expect(within(kees).getByText('Kees Kracht')).toBeVisible();
      expect(within(kees).queryByText(t('teamMember.you'))).toBeNull();
      expect(within(kees).getByText(t('roleLabels.strength_trainer'))).toBeVisible();
      expect(within(kees).getByText(t('teamMember.inactive'))).toBeVisible();
      expect(within(main).queryByText(t('home.inactive'))).toBeNull();
      // An active client has no open invitation to act on.
      expect(within(main).queryByRole('button', { name: t('clientSummary.resend') })).toBeNull();
      await waitFor(() =>
        expect(requestsTo(fake).slice(2)).toEqual([
          { method: 'GET', path: summaryPath, body: undefined },
          { method: 'GET', path: overviewPath, body: undefined },
          { method: 'GET', path: feedPath, body: undefined },
        ]),
      );
    },
  );

  it('shows the client’s open items and activity below their status and above the treatment team', async () => {
    const { main, t } = await summaryOf(
      'en',
      clientSummaryAnswer(active),
      clientOverviewAnswer({
        ...nothingOpen,
        openItems: [
          {
            kind: 'training',
            id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
            workoutName: 'Training A',
            loggedAt: '2026-12-18T08:05:00.000Z',
            editedAt: null,
            itemTime: '2026-12-18T08:05:00.000Z',
            morePain: false,
          },
        ],
      }),
      feedAnswer({ items: [], hasMore: false }),
    );

    const handled = await within(main).findByRole('button', { name: t('overview.handle') });
    const activity = await within(main).findByRole('region', { name: t('feed.heading') });
    const status = within(main).getByText(
      t('clientSummary.state', { state: t('accountStates.active') }),
    );
    const team = within(main).getByRole('heading', { level: 2, name: t('teamPanel.heading') });
    const follows = (first: Node, second: Node) =>
      (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(status, handled)).toBe(true);
    expect(follows(handled, activity)).toBe(true);
    expect(follows(activity, team)).toBe(true);
  });

  it('shows the trajectory and the inactivity days, read from the one overview the page loaded, between the open items and the activity', async () => {
    const { main, fake, t } = await summaryOf(
      'en',
      clientSummaryAnswer(active),
      clientOverviewAnswer({
        ...nothingOpen,
        openItems: [
          {
            kind: 'training',
            id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
            workoutName: 'Training A',
            loggedAt: '2026-12-18T08:05:00.000Z',
            editedAt: null,
            itemTime: '2026-12-18T08:05:00.000Z',
            morePain: false,
          },
        ],
        days: { own: 12, practice: 7 },
      }),
      feedAnswer({ items: [], hasMore: false }),
    );

    const handled = await within(main).findByRole('button', { name: t('overview.handle') });
    const trajectory = within(main).getByRole('region', { name: t('trajectory.heading') });
    const days = within(main).getByRole('region', { name: t('clientDays.heading') });
    const activity = within(main).getByRole('region', { name: t('feed.heading') });
    const follows = (first: Node, second: Node) =>
      (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(handled, trajectory)).toBe(true);
    expect(follows(trajectory, days)).toBe(true);
    expect(follows(days, activity)).toBe(true);
    expect(within(trajectory).getByText(t('trajectory.none'))).toBeVisible();
    expect(within(days).getByText(t('clientDays.own', { count: 12 }))).toBeVisible();
    expect(requestsTo(fake).filter(({ path }) => path === overviewPath)).toHaveLength(1);
  });

  it.each([
    ['while the overview is loading', pendingAnswer, 'overview.loading'],
    ['once its load failed', errorOf('unexpected', leakedMessage), 'errors.unexpected'],
  ] as const)(
    'shows neither the trajectory nor the inactivity days %s, only what the open items’ panel says, and asks for no overview of their own',
    async (_when, overview, said) => {
      const { main, fake, t } = await summaryOf(
        'en',
        clientSummaryAnswer(active),
        overview,
        feedAnswer({ items: [], hasMore: false }),
      );

      expect(await within(main).findByText(t(said))).toBeVisible();
      await within(main).findByRole('region', { name: t('feed.heading') });
      await waitFor(() => expect(requestsTo(fake)).toHaveLength(5));
      expect(within(main).queryByRole('region', { name: t('trajectory.heading') })).toBeNull();
      expect(within(main).queryByRole('region', { name: t('clientDays.heading') })).toBeNull();
      expect(within(main).queryByText(t('trajectory.start'))).toBeNull();
      expect(within(main).queryByLabelText(t('clientDays.label'))).toBeNull();
      expect(requestsTo(fake).filter(({ path }) => path === overviewPath)).toHaveLength(1);
    },
  );

  it('puts the client’s id in the address as one part of it, whatever it holds', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(practitionerIn('en')),
      clientSummaryAnswer(active),
      ...quietClientPageAnswers(),
    );
    renderApp(`/clients/${encodeURIComponent('a/b?c#d')}`);

    await waitFor(() =>
      expect(requestsTo(fake).slice(2)).toEqual([
        { method: 'GET', path: '/api/clients/a%2Fb%3Fc%23d', body: undefined },
        { method: 'GET', path: '/api/clients/a%2Fb%3Fc%23d/overview', body: undefined },
        { method: 'GET', path: '/api/clients/a%2Fb%3Fc%23d/feed?limit=30', body: undefined },
      ]),
    );
  });

  it('shows another client’s summary as a page of its own: it asks for that client and holds nothing of the first', async () => {
    const otherId = '9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a';
    const other: ClientSummaryResponse = {
      name: 'Dana Ander',
      state: 'active',
      team: [{ id: practitionerId, name: 'Sam Proef', roleLabel: 'physio', active: true }],
    };
    const { main, router, fake } = await summaryOf(
      'en',
      clientSummaryAnswer(invited),
      ...quietClientPageAnswers(),
      clientSummaryAnswer(other),
      ...quietClientPageAnswers(),
    );
    await within(main).findByRole('heading', { level: 1, name: 'Chris Cliënt' });

    await act(async () => {
      await router.navigate(`/clients/${otherId}`);
    });

    expect(
      await within(main).findByRole('heading', { level: 1, name: 'Dana Ander' }),
    ).toBeVisible();
    expect(within(main).queryByText('Chris Cliënt')).toBeNull();
    expect(within(main).queryByText('Kees Kracht')).toBeNull();
    expect(within(main).getAllByRole('listitem')).toHaveLength(1);
    await waitFor(() =>
      expect(requestsTo(fake).slice(2)).toEqual([
        { method: 'GET', path: summaryPath, body: undefined },
        { method: 'GET', path: overviewPath, body: undefined },
        { method: 'GET', path: feedPath, body: undefined },
        { method: 'GET', path: `/api/clients/${otherId}`, body: undefined },
        { method: 'GET', path: `/api/clients/${otherId}/overview`, body: undefined },
        { method: 'GET', path: `/api/clients/${otherId}/feed?limit=30`, body: undefined },
      ]),
    );
  });

  it.each(['nl', 'en'] as const)(
    'shows, in %s, the not-found text and no summary to a practitioner who does not reach the client, with the way back to the client list',
    async (language) => {
      const { main, router, t, user } = await summaryOf(
        language,
        errorOf('not_found', leakedMessage),
      );

      expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.not_found'));
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(
        within(main).getByRole('heading', { level: 1, name: t('clientSummary.heading') }),
      ).toBeVisible();
      expect(within(main).queryByRole('list')).toBeNull();
      expect(within(main).queryByText(t('teamPanel.heading'))).toBeNull();
      expect(within(main).queryByRole('button')).toBeNull();

      await user.click(within(main).getByRole('link', { name: t('clientSummary.toClients') }));

      expect(router.state.location.pathname).toBe('/clients');
    },
  );

  it('shows that the client is being loaded, and no summary, while the answer is awaited', async () => {
    const { main, t } = await summaryOf('nl', pendingAnswer);

    expect(await within(main).findByText(t('clientSummary.loading'))).toBeVisible();
    expect(within(main).queryByRole('list')).toBeNull();
  });

  it.each(['unexpected', 'not_allowed'] satisfies ErrorCode[])(
    'shows the text for %s, never the envelope’s message, and loads again on "try again"',
    async (code) => {
      const { main, fake, t, user } = await summaryOf(
        'en',
        errorOf(code, leakedMessage),
        clientSummaryAnswer(active),
        ...quietClientPageAnswers(),
      );

      expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();

      await user.click(within(main).getByRole('button', { name: t('clientSummary.retry') }));

      expect(await within(main).findAllByRole('listitem')).toHaveLength(2);
      expect(within(main).queryByRole('alert')).toBeNull();
      expect(summaryRequests(fake)).toBe(2);
    },
  );

  it('shows the text for unreachable when no answer came', async () => {
    const { main, t } = await summaryOf('en', noAnswer);

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));
  });

  it('asks for the session again when it is over (not_signed_in), and the guard sends the person to sign in', async () => {
    const { router, fake } = await summaryOf('en', errorOf('not_signed_in'), signedOutAnswer);

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      requestsTo(fake)
        .slice(2)
        .map(({ path }) => path),
    ).toEqual([summaryPath, '/api/auth/session']);
  });

  // In development React runs a mounting component's effects twice; the built app never does.
  it('asks for the summary once where React runs effects twice, and shows what was answered', async () => {
    const me = practitionerIn('en');
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      sessionAnswer({ kind: 'full' }),
      meAnswer(me),
      meAnswer(me),
      clientSummaryAnswer(active),
      ...quietClientPageAnswers(),
      clientSummaryAnswer({ ...active, team: [] }),
    );
    renderApp(`/clients/${clientId}`, { strict: true });
    const main = await screen.findByRole('main');

    expect(await within(main).findAllByRole('listitem')).toHaveLength(2);
    await waitFor(() => expect(requestsTo(fake)).toHaveLength(7));
    expect(summaryRequests(fake)).toBe(1);
    expect(requestsTo(fake).filter(({ path }) => path === overviewPath)).toHaveLength(1);
    expect(requestsTo(fake).filter(({ path }) => path === feedPath)).toHaveLength(1);
  });
});

describe('the invitation of an invited client, on the summary', () => {
  it.each(['nl', 'en'] as const)(
    'offers, in %s, to send the invitation again and to correct the address',
    async (language) => {
      const { main, t } = await summaryOf(
        language,
        clientSummaryAnswer(invited),
        ...quietClientPageAnswers(),
      );

      expect(
        await within(main).findByRole('heading', { level: 2, name: t('clientSummary.invitation') }),
      ).toBeVisible();
      expect(within(main).getByText(t('clientSummary.invitationOpen'))).toBeVisible();
      expect(within(main).getByRole('button', { name: t('clientSummary.resend') })).toBeVisible();
      const correction = within(main).getByRole('form', { name: t('clientSummary.invitation') });
      expect(within(correction).getByLabelText(t('clientSummary.correctedEmail'))).toHaveAttribute(
        'type',
        'email',
      );
      expect(
        within(correction).getByRole('button', { name: t('clientSummary.correct') }),
      ).toBeVisible();
    },
  );

  it('sends the invitation again with an empty body, and says it was sent', async () => {
    const { main, fake, t, user } = await summaryOf(
      'en',
      clientSummaryAnswer(invited),
      ...quietClientPageAnswers(),
      clientInvitationAnswer({ emailSent: true }),
    );

    await user.click(await within(main).findByRole('button', { name: t('clientSummary.resend') }));

    const said = await within(main).findByRole('status');
    expect(said).toHaveTextContent(t('clientSummary.invitationSent'));
    // Said at the top of the panel, above the button that was pressed, where it is seen.
    const resend = within(main).getByRole('button', { name: t('clientSummary.resend') });
    expect(said.compareDocumentPosition(resend) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(requestsTo(fake).slice(5)).toEqual([{ method: 'POST', path: invitationPath, body: {} }]);
  });

  it('shows that the email was not sent, and its button sends it again', async () => {
    const { main, fake, t, user } = await summaryOf(
      'en',
      clientSummaryAnswer(invited),
      ...quietClientPageAnswers(),
      clientInvitationAnswer({ emailSent: false }),
      clientInvitationAnswer({ emailSent: false }),
      clientInvitationAnswer({ emailSent: true }),
    );

    await user.click(await within(main).findByRole('button', { name: t('clientSummary.resend') }));
    const notSent = await within(main).findByRole('alert');
    expect(notSent).toHaveTextContent(t('emailNotSent.text'));
    // Said at the top of the panel too.
    const resend = within(main).getByRole('button', { name: t('clientSummary.resend') });
    expect(notSent.compareDocumentPosition(resend) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    await user.click(within(main).getByRole('button', { name: t('emailNotSent.resend') }));
    // Not sent a second time: still said so.
    await waitFor(() => expect(requestsTo(fake)).toHaveLength(7));
    expect(within(main).getByRole('alert')).toHaveTextContent(t('emailNotSent.text'));
    await user.click(within(main).getByRole('button', { name: t('emailNotSent.resend') }));

    expect(await within(main).findByRole('status')).toHaveTextContent(
      t('clientSummary.invitationSent'),
    );
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(requestsTo(fake).slice(5)).toEqual([
      { method: 'POST', path: invitationPath, body: {} },
      { method: 'POST', path: invitationPath, body: {} },
      { method: 'POST', path: invitationPath, body: {} },
    ]);
  });

  it('sends the invitation to a corrected address, empties the field and says it was sent', async () => {
    const { main, fake, t, user } = await summaryOf(
      'en',
      clientSummaryAnswer(invited),
      ...quietClientPageAnswers(),
      clientInvitationAnswer({ emailSent: true }),
    );
    const correction = await within(main).findByRole('form', {
      name: t('clientSummary.invitation'),
    });
    const field = within(correction).getByLabelText(t('clientSummary.correctedEmail'));

    await user.type(field, 'chris@example.test');
    await user.click(within(correction).getByRole('button', { name: t('clientSummary.correct') }));

    expect(await within(main).findByRole('status')).toHaveTextContent(
      t('clientSummary.invitationSent'),
    );
    expect(field).toHaveValue('');
    expect(requestsTo(fake).slice(5)).toEqual([
      { method: 'POST', path: invitationPath, body: { correctedEmail: 'chris@example.test' } },
    ]);
  });

  it.each([
    ['email_unavailable', errorOf('email_unavailable')],
    ['unreachable', noAnswer],
  ] as const)(
    'shows the text for %s when correcting the address, and keeps what was typed',
    async (code, failure) => {
      const { main, fake, t, user } = await summaryOf(
        'en',
        clientSummaryAnswer(invited),
        ...quietClientPageAnswers(),
        failure,
      );
      const correction = await within(main).findByRole('form', {
        name: t('clientSummary.invitation'),
      });
      const field = within(correction).getByLabelText(t('clientSummary.correctedEmail'));

      await user.type(field, 'taken@example.test');
      await user.click(
        within(correction).getByRole('button', { name: t('clientSummary.correct') }),
      );

      expect(await within(main).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(field).toHaveValue('taken@example.test');
      expect(within(main).queryByRole('status')).toBeNull();
      expect(summaryRequests(fake)).toBe(1);
    },
  );

  it.each([
    ['resend', 'clientSummary.resend'],
    ['correct', 'clientSummary.correct'],
  ] as const)(
    'loads the summary again when the %s action is answered not_found, which shows the not-found text and nothing of the client to a practitioner who no longer reaches them',
    async (_action, button) => {
      const { main, fake, t, user } = await summaryOf(
        'en',
        clientSummaryAnswer(invited),
        ...quietClientPageAnswers(),
        errorOf('not_found', leakedMessage),
        errorOf('not_found', leakedMessage),
      );
      const correction = await within(main).findByRole('form', {
        name: t('clientSummary.invitation'),
      });
      await user.type(
        within(correction).getByLabelText(t('clientSummary.correctedEmail')),
        'chris@example.test',
      );

      await user.click(within(main).getByRole('button', { name: t(button) }));

      expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.not_found'));
      expect(within(main).getAllByRole('alert')).toHaveLength(1);
      expect(within(main).queryByText('Chris Cliënt')).toBeNull();
      expect(within(main).queryByRole('list')).toBeNull();
      expect(within(main).queryByRole('form')).toBeNull();
      expect(within(main).queryByRole('button')).toBeNull();
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(summaryRequests(fake)).toBe(2);
    },
  );

  it.each([
    ['resend', 'clientSummary.resend'],
    ['correct', 'clientSummary.correct'],
  ] as const)(
    'shows the %s action’s own text for a conflict and loads the summary again, which shows the client as they are now',
    async (action, button) => {
      const { main, fake, t, user } = await summaryOf(
        'en',
        clientSummaryAnswer(invited),
        ...quietClientPageAnswers(),
        errorOf('conflict', leakedMessage),
        clientSummaryAnswer(active),
      );
      const correction = await within(main).findByRole('form', {
        name: t('clientSummary.invitation'),
      });
      await user.type(
        within(correction).getByLabelText(t('clientSummary.correctedEmail')),
        'chris@example.test',
      );

      await user.click(within(main).getByRole('button', { name: t(button) }));

      expect(await within(main).findByRole('alert')).toHaveTextContent(
        t(`clientSummary.conflict.${action}`),
      );
      await waitFor(() =>
        expect(
          within(main).getByText(t('clientSummary.state', { state: t('accountStates.active') })),
        ).toBeVisible(),
      );
      expect(within(main).getByRole('alert')).toHaveTextContent(
        t(`clientSummary.conflict.${action}`),
      );
      expect(within(main).queryByRole('button', { name: t('clientSummary.resend') })).toBeNull();
      expect(within(main).queryByText(t('errors.conflict'))).toBeNull();
      expect(summaryRequests(fake)).toBe(2);
    },
  );
});
