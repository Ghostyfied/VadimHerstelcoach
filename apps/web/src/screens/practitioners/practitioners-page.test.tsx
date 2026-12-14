import {
  createTranslator,
  type Language,
  type MeResponse,
  type PractitionerListResponse,
} from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientListAnswer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  noContentAnswer,
  practitionerInvitationAnswer,
  practitionerInviteAnswer,
  practitionerListAnswer,
  requestsTo,
  sessionAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import buttonStyles from '../../ui/button.module.css';

type Practitioner = PractitionerListResponse['practitioners'][number];

const leakedMessage = 'A developer message that must never reach the screen';

const olga: Practitioner = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Olga Eigenaar',
  roleLabel: 'physio',
  email: 'olga@example.test',
  state: 'active',
  isOwner: true,
};
const kees: Practitioner = {
  id: '7e2a9c41-5b3d-4e6f-8a1b-2c3d4e5f6a7b',
  name: 'Kees Kracht',
  roleLabel: 'strength_trainer',
  email: 'kees@example.test',
  state: 'active',
  isOwner: false,
};
const ina: Practitioner = {
  id: '1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9',
  name: 'Ina Uitgenodigd',
  roleLabel: 'technique_analyst',
  email: 'ina@example.test',
  state: 'invited',
  isOwner: false,
};
const dirk: Practitioner = {
  id: '5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d',
  name: 'Dirk Gestopt',
  roleLabel: 'physio',
  email: 'dirk@example.test',
  state: 'deactivated',
  isOwner: false,
};
const wim: Practitioner = {
  id: '0b6f8f0e-4c1d-4a57-9a3e-1d2c3b4a5f60',
  name: 'Wim Ingetrokken',
  roleLabel: 'strength_trainer',
  email: 'wim@example.test',
  state: 'withdrawn',
  isOwner: false,
};

const everyone = (...changed: Practitioner[]): PractitionerListResponse => ({
  practitioners: [olga, kees, ina, dirk, wim].map(
    (practitioner) => changed.find(({ id }) => id === practitioner.id) ?? practitioner,
  ),
});

function ownerIn(language: Language): MeResponse {
  return { id: olga.id, name: olga.name, role: 'practitioner', isOwner: true, language };
}

/**
 * The practitioners page of the owner, whose account is in `language`, for a browser that prefers
 * the other language, once the list is shown; `t` gives the texts in the account's language.
 */
async function practitionersPage(language: Language, ...answers: Answer[]) {
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(ownerIn(language)),
    practitionerListAnswer(everyone()),
    ...answers,
  );
  const { router } = renderApp('/practitioners', { preferred: language === 'nl' ? 'en' : 'nl' });
  const main = await screen.findByRole('main');
  await within(main).findAllByRole('listitem');
  const { t } = createTranslator(language);
  return { router, fake, main, t, user: userEvent.setup() };
}

/** The row of the practitioner called `name`. */
function rowOf(main: HTMLElement, name: string): HTMLElement {
  const row = within(main)
    .getAllByRole('listitem')
    .find((item) => within(item).queryByText(name) !== null);
  if (row === undefined) {
    throw new Error(`No row for ${name}.`);
  }
  return row;
}

function buttonNamesIn(row: HTMLElement): string[] {
  return within(row)
    .queryAllByRole('button')
    .map((button) => button.textContent ?? '');
}

function listRequests(fake: ReturnType<typeof fakeApi>): number {
  return requestsTo(fake).filter(({ path }) => path === '/api/practitioners').length;
}

function changeRequests(fake: ReturnType<typeof fakeApi>) {
  return requestsTo(fake).filter(({ method }) => method === 'POST');
}

async function giveCode(
  t: (key: string) => string,
  user: ReturnType<typeof userEvent.setup>,
  code = '123456',
) {
  const dialog = await screen.findByRole('dialog', { name: t('reconfirm.heading') });
  await user.type(within(dialog).getByLabelText(t('reconfirm.code')), code);
  await user.click(within(dialog).getByRole('button', { name: t('reconfirm.submit') }));
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the practitioners page', () => {
  // In development React runs a mounting component's effects twice; the built app never does.
  it('asks for the list once as it opens, also where React runs an effect twice', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      sessionAnswer({ kind: 'full' }),
      meAnswer(ownerIn('en')),
      meAnswer(ownerIn('en')),
      practitionerListAnswer(everyone()),
      practitionerListAnswer({ practitioners: [olga] }),
    );

    renderApp('/practitioners', { strict: true });

    expect(await screen.findByText(kees.name)).toBeVisible();
    expect(listRequests(fake)).toBe(1);
  });

  it.each(['nl', 'en'] as const)(
    'lists, in the account’s language %s, every practitioner with name, role label, email address and state, and marks the owner',
    async (language) => {
      const { main, t } = await practitionersPage(language);

      expect(
        within(main).getByRole('heading', { level: 1, name: t('practitioners.heading') }),
      ).toBeVisible();
      expect(within(main).getAllByRole('listitem')).toHaveLength(5);
      for (const practitioner of [olga, kees, ina, dirk, wim]) {
        const row = rowOf(main, practitioner.name);
        expect(within(row).getByText(t(`roleLabels.${practitioner.roleLabel}`))).toBeVisible();
        expect(within(row).getByText(practitioner.email)).toBeVisible();
        expect(within(row).getByText(t(`accountStates.${practitioner.state}`))).toBeVisible();
        expect(within(row).queryByText(t('practitioners.owner')) !== null).toBe(
          practitioner.isOwner,
        );
      }
    },
  );

  it.each(['nl', 'en'] as const)(
    'offers, in %s, only the actions the state shown allows, and none on the owner’s own row',
    async (language) => {
      const { main, t } = await practitionersPage(language);

      expect(buttonNamesIn(rowOf(main, olga.name))).toEqual([]);
      expect(buttonNamesIn(rowOf(main, kees.name))).toEqual([
        t('practitioners.deactivate'),
        t('practitioners.resetSecondStep'),
      ]);
      expect(buttonNamesIn(rowOf(main, ina.name))).toEqual([
        t('practitioners.resend'),
        t('practitioners.correct'),
        t('practitioners.withdraw'),
      ]);
      expect(buttonNamesIn(rowOf(main, dirk.name))).toEqual([t('practitioners.reactivate')]);
      expect(buttonNamesIn(rowOf(main, wim.name))).toEqual([]);
      for (const button of within(main)
        .getAllByRole('listitem')
        .flatMap((row) => within(row).queryAllByRole('button'))) {
        expect(button).toHaveClass(buttonStyles.secondary as string);
      }
    },
  );

  it('offers no actions on the owner’s own row whatever its state', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(ownerIn('en')),
      practitionerListAnswer({ practitioners: [{ ...olga, state: 'deactivated' }] }),
    );
    renderApp('/practitioners', { preferred: 'en' });

    const row = await screen.findByRole('listitem');
    expect(buttonNamesIn(row)).toEqual([]);
    expect(requestsTo(fake)).toHaveLength(3);
  });

  it('sends a practitioner who is not the owner to the client list, and asks nothing of the practitioners', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer({ ...ownerIn('en'), id: kees.id, name: kees.name, isOwner: false }),
      clientListAnswer({ clients: [] }),
    );

    const { router } = renderApp('/practitioners', { preferred: 'en' });

    await waitFor(() => expect(router.state.location.pathname).toBe('/clients'));
    expect(requestsTo(fake).map(({ path }) => path)).not.toContain('/api/practitioners');
  });

  it('shows the text of a failed load, and loads the list again on "try again"', async () => {
    const user = userEvent.setup();
    fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(ownerIn('en')),
      errorOf('unexpected', leakedMessage),
      practitionerListAnswer(everyone()),
    );
    const { t } = renderApp('/practitioners', { preferred: 'en' });

    const main = await screen.findByRole('main');
    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unexpected'));
    expect(screen.queryByText(leakedMessage)).toBeNull();
    await user.click(within(main).getByRole('button', { name: t('practitioners.retry') }));

    expect(await within(main).findByText(kees.name)).toBeVisible();
  });
});

describe('the actions on a practitioner', () => {
  it.each(['nl', 'en'] as const)(
    'sends an open invitation again with an empty body, and says so in %s at the top of the list',
    async (language) => {
      const { main, fake, t, user } = await practitionersPage(
        language,
        practitionerInvitationAnswer({ emailSent: true }),
        practitionerListAnswer(everyone()),
      );

      await user.click(
        within(rowOf(main, ina.name)).getByRole('button', { name: t('practitioners.resend') }),
      );

      expect(await within(main).findByRole('status')).toHaveTextContent(
        t('practitioners.done.resend', { name: ina.name }),
      );
      expect(changeRequests(fake)).toEqual([
        { method: 'POST', path: `/api/practitioners/${ina.id}/invitation`, body: {} },
      ]);
    },
  );

  it('says that an email was not sent, and sends it again from there', async () => {
    const { main, fake, t, user } = await practitionersPage(
      'en',
      practitionerInvitationAnswer({ emailSent: false }),
      practitionerListAnswer(everyone()),
      practitionerInvitationAnswer({ emailSent: true }),
      practitionerListAnswer(everyone()),
    );

    await user.click(
      within(rowOf(main, ina.name)).getByRole('button', { name: t('practitioners.resend') }),
    );
    expect(await within(main).findByRole('alert')).toHaveTextContent(t('emailNotSent.text'));
    await user.click(within(main).getByRole('button', { name: t('emailNotSent.resend') }));

    expect(await within(main).findByRole('status')).toHaveTextContent(
      t('practitioners.done.resend', { name: ina.name }),
    );
    expect(changeRequests(fake).map(({ path, body }) => ({ path, body }))).toEqual([
      { path: `/api/practitioners/${ina.id}/invitation`, body: {} },
      { path: `/api/practitioners/${ina.id}/invitation`, body: {} },
    ]);
  });

  it('corrects an invitation’s address, keeping what was typed when the address cannot be used', async () => {
    const { main, fake, t, user } = await practitionersPage(
      'nl',
      errorOf('email_unavailable', leakedMessage),
      practitionerInvitationAnswer({ emailSent: true }),
      practitionerListAnswer(everyone({ ...ina, email: 'ina.nieuw@example.test' })),
    );
    await user.click(
      within(rowOf(main, ina.name)).getByRole('button', { name: t('practitioners.correct') }),
    );
    const form = within(rowOf(main, ina.name)).getByRole('form', {
      name: t('practitioners.correct'),
    });
    const field = within(form).getByLabelText(t('practitioners.correctedEmail'));

    await user.type(field, 'kees@example.test');
    await user.click(within(form).getByRole('button', { name: t('practitioners.correctSubmit') }));

    expect(await within(form).findByRole('alert')).toHaveTextContent(t('errors.email_unavailable'));
    expect(screen.queryByText(leakedMessage)).toBeNull();
    expect(field).toHaveValue('kees@example.test');

    await user.clear(field);
    await user.type(field, 'ina.nieuw@example.test');
    await user.click(within(form).getByRole('button', { name: t('practitioners.correctSubmit') }));

    expect(await within(main).findByRole('status')).toHaveTextContent(
      t('practitioners.done.correct', { name: ina.name }),
    );
    expect(await within(main).findByText('ina.nieuw@example.test')).toBeVisible();
    expect(within(main).queryByRole('form', { name: t('practitioners.correct') })).toBeNull();
    expect(changeRequests(fake).map(({ body }) => body)).toEqual([
      { correctedEmail: 'kees@example.test' },
      { correctedEmail: 'ina.nieuw@example.test' },
    ]);
  });

  it('closes the form to correct an address on its cancel button, sending nothing', async () => {
    const { main, fake, t, user } = await practitionersPage('en');
    const row = rowOf(main, ina.name);
    await user.click(within(row).getByRole('button', { name: t('practitioners.correct') }));

    await user.click(within(row).getByRole('button', { name: t('practitioners.cancel') }));

    expect(within(row).queryByRole('form')).toBeNull();
    expect(changeRequests(fake)).toEqual([]);
  });

  // Asked first: what signs the practitioner out, or makes them set up again.
  it.each([
    ['deactivate', 'deactivate', kees, 'deactivated', 'nl'],
    ['deactivate', 'deactivate', kees, 'deactivated', 'en'],
    ['resetSecondStep', 'second-step/reset', kees, 'active', 'nl'],
    ['resetSecondStep', 'second-step/reset', kees, 'active', 'en'],
  ] as const)(
    'asks first before %s, saying what it does, sends nothing when the owner stays, and then makes the change (%s, %s, %s, in %s)',
    async (action, path, practitioner, to, language) => {
      const { main, fake, t, user } = await practitionersPage(
        language,
        noContentAnswer(204),
        practitionerListAnswer(everyone({ ...practitioner, state: to })),
      );
      const row = rowOf(main, practitioner.name);
      const question = t(`practitioners.question.${action}`, { name: practitioner.name });

      await user.click(within(row).getByRole('button', { name: t(`practitioners.${action}`) }));
      expect(within(row).getByText(question)).toBeVisible();
      await user.click(within(row).getByRole('button', { name: t('practitioners.cancel') }));
      expect(within(row).queryByText(question)).toBeNull();
      expect(changeRequests(fake)).toEqual([]);

      await user.click(within(row).getByRole('button', { name: t(`practitioners.${action}`) }));
      await user.click(
        within(row).getByRole('button', { name: t(`practitioners.confirm.${action}`) }),
      );

      expect(await within(main).findByRole('status')).toHaveTextContent(
        t(`practitioners.done.${action}`, { name: practitioner.name }),
      );
      expect(changeRequests(fake)).toEqual([
        { method: 'POST', path: `/api/practitioners/${practitioner.id}/${path}`, body: undefined },
      ]);
      await waitFor(() => expect(listRequests(fake)).toBe(2));
      // A reset leaves the state as it was: only a state that changes is read back.
      if (to !== practitioner.state) {
        expect(
          within(rowOf(main, practitioner.name)).getByText(t(`accountStates.${to}`)),
        ).toBeVisible();
      }
      expect(within(main).queryByText(question)).toBeNull();
    },
  );

  it.each(['nl', 'en'] as const)(
    'withdraws an open invitation with one press, asking nothing, in %s: the address can be invited again',
    async (language) => {
      const { main, fake, t, user } = await practitionersPage(
        language,
        noContentAnswer(204),
        practitionerListAnswer(everyone({ ...ina, state: 'withdrawn' })),
      );

      await user.click(
        within(rowOf(main, ina.name)).getByRole('button', { name: t('practitioners.withdraw') }),
      );

      expect(await within(main).findByRole('status')).toHaveTextContent(
        t('practitioners.done.withdraw', { name: ina.name }),
      );
      expect(changeRequests(fake)).toEqual([
        { method: 'POST', path: `/api/practitioners/${ina.id}/withdraw`, body: undefined },
      ]);
      await waitFor(() => expect(listRequests(fake)).toBe(2));
      expect(within(rowOf(main, ina.name)).getByText(t('accountStates.withdrawn'))).toBeVisible();
      expect(buttonNamesIn(rowOf(main, ina.name))).toEqual([]);
    },
  );

  it.each(['nl', 'en'] as const)(
    'says, in %s, under a withdrawn practitioner that inviting the address again brings them back, and under nobody else',
    async (language) => {
      const { main, t } = await practitionersPage(language);

      expect(
        within(rowOf(main, wim.name)).getByText(t('practitioners.withdrawnHint')),
      ).toBeVisible();
      expect(within(main).getAllByText(t('practitioners.withdrawnHint'))).toHaveLength(1);
    },
  );

  it('says in the question before a reset that a link made in the five minutes before sends no new email', () => {
    for (const language of ['nl', 'en'] as const) {
      const question = createTranslator(language).t('practitioners.question.resetSecondStep', {
        name: kees.name,
      });
      expect(question).toMatch(language === 'nl' ? /vijf minuten/ : /five minutes/);
    }
  });

  it('reactivates with one press, asking nothing', async () => {
    const { main, fake, t, user } = await practitionersPage(
      'en',
      noContentAnswer(204),
      practitionerListAnswer(everyone({ ...dirk, state: 'active' })),
    );

    await user.click(
      within(rowOf(main, dirk.name)).getByRole('button', { name: t('practitioners.reactivate') }),
    );

    expect(await within(main).findByRole('status')).toHaveTextContent(
      t('practitioners.done.reactivate', { name: dirk.name }),
    );
    expect(changeRequests(fake)).toEqual([
      { method: 'POST', path: `/api/practitioners/${dirk.id}/reactivate`, body: undefined },
    ]);
    expect(
      await within(rowOf(main, dirk.name)).findByRole('button', {
        name: t('practitioners.deactivate'),
      }),
    ).toBeVisible();
  });

  it.each(['nl', 'en'] as const)(
    'shows, in %s, the action’s own text for a conflict and loads the list again',
    async (language) => {
      const { main, fake, t, user } = await practitionersPage(
        language,
        errorOf('conflict', leakedMessage),
        practitionerListAnswer(everyone({ ...dirk, state: 'active' })),
      );

      await user.click(
        within(rowOf(main, dirk.name)).getByRole('button', { name: t('practitioners.reactivate') }),
      );

      expect(await within(main).findByRole('alert')).toHaveTextContent(
        t('practitioners.conflict.reactivate', { name: dirk.name }),
      );
      expect(screen.queryByText(leakedMessage)).toBeNull();
      await waitFor(() => expect(listRequests(fake)).toBe(2));
      expect(within(rowOf(main, dirk.name)).getByText(t('accountStates.active'))).toBeVisible();
    },
  );

  it('loads the list again with no notice when the practitioner is not found', async () => {
    const { main, fake, t, user } = await practitionersPage(
      'en',
      errorOf('not_found'),
      practitionerListAnswer({ practitioners: [olga, kees, ina, wim] }),
    );

    await user.click(
      within(rowOf(main, dirk.name)).getByRole('button', { name: t('practitioners.reactivate') }),
    );

    await waitFor(() => expect(within(main).queryByText(dirk.name)).toBeNull());
    expect(listRequests(fake)).toBe(2);
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(within(main).queryByRole('status')).toBeNull();
  });

  it('shows the text of any other failure', async () => {
    const { main, t, user } = await practitionersPage('en', noAnswer);

    await user.click(
      within(rowOf(main, dirk.name)).getByRole('button', { name: t('practitioners.reactivate') }),
    );

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));
  });

  it('asks for a code when the server wants a fresh one, and makes the change once it is given', async () => {
    const { main, fake, t, user } = await practitionersPage(
      'en',
      errorOf('second_step_required'),
      noContentAnswer(204),
      noContentAnswer(204),
      practitionerListAnswer(everyone({ ...kees, state: 'deactivated' })),
    );
    const row = rowOf(main, kees.name);
    await user.click(within(row).getByRole('button', { name: t('practitioners.deactivate') }));
    await user.click(
      within(row).getByRole('button', { name: t('practitioners.confirm.deactivate') }),
    );

    await giveCode(t, user, '987654');

    expect(await within(main).findByRole('status')).toHaveTextContent(
      t('practitioners.done.deactivate', { name: kees.name }),
    );
    expect(changeRequests(fake).map(({ path, body }) => ({ path, body }))).toEqual([
      { path: `/api/practitioners/${kees.id}/deactivate`, body: undefined },
      { path: '/api/me/reconfirm', body: { code: '987654' } },
      { path: `/api/practitioners/${kees.id}/deactivate`, body: undefined },
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the action’s own text and loads again when the change sent after the code is a conflict', async () => {
    const { main, fake, t, user } = await practitionersPage(
      'en',
      errorOf('second_step_required'),
      noContentAnswer(204),
      errorOf('conflict'),
      practitionerListAnswer(everyone({ ...kees, state: 'deactivated' })),
    );
    const row = rowOf(main, kees.name);
    await user.click(within(row).getByRole('button', { name: t('practitioners.resetSecondStep') }));
    await user.click(
      within(row).getByRole('button', { name: t('practitioners.confirm.resetSecondStep') }),
    );

    await giveCode(t, user);

    expect(await within(main).findByRole('alert')).toHaveTextContent(
      t('practitioners.conflict.resetSecondStep', { name: kees.name }),
    );
    await waitFor(() => expect(listRequests(fake)).toBe(2));
    // The state shown no longer allows a reset: its question is gone with its button.
    expect(
      within(main).queryByText(t('practitioners.question.resetSecondStep', { name: kees.name })),
    ).toBeNull();
    expect(
      within(rowOf(main, kees.name)).getByRole('button', { name: t('practitioners.reactivate') }),
    ).toBeVisible();
  });

  it('keeps the question asked when the dialog is closed without a code, so the owner may try again or stay', async () => {
    const { main, fake, t, user } = await practitionersPage(
      'en',
      errorOf('second_step_required'),
      errorOf('second_step_required'),
    );
    const row = rowOf(main, kees.name);
    await user.click(within(row).getByRole('button', { name: t('practitioners.deactivate') }));
    const confirm = within(row).getByRole('button', {
      name: t('practitioners.confirm.deactivate'),
    });
    await user.click(confirm);

    const dialog = await screen.findByRole('dialog', { name: t('reconfirm.heading') });
    await user.click(within(dialog).getByRole('button', { name: t('reconfirm.cancel') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      within(row).getByText(t('practitioners.question.deactivate', { name: kees.name })),
    ).toBeVisible();
    expect(confirm).toHaveFocus();
    expect(changeRequests(fake)).toHaveLength(1);
    expect(within(main).queryByRole('alert')).toBeNull();

    // Trying again sends the change again, and the server asks for a code again.
    await user.click(confirm);

    expect(await screen.findByRole('dialog', { name: t('reconfirm.heading') })).toBeVisible();
    expect(changeRequests(fake)).toHaveLength(2);
  });

  it('leaves what the last change did on the page when the dialog is closed without a code, and takes it away when the next change fails', async () => {
    const { main, t, user } = await practitionersPage(
      'en',
      practitionerInvitationAnswer({ emailSent: true }),
      practitionerListAnswer(everyone()),
      errorOf('second_step_required'),
      noAnswer,
    );
    await user.click(
      within(rowOf(main, ina.name)).getByRole('button', { name: t('practitioners.resend') }),
    );
    const done = t('practitioners.done.resend', { name: ina.name });
    expect(await within(main).findByRole('status')).toHaveTextContent(done);

    await user.click(
      within(rowOf(main, dirk.name)).getByRole('button', { name: t('practitioners.reactivate') }),
    );
    const dialog = await screen.findByRole('dialog', { name: t('reconfirm.heading') });
    // While the code is asked for, and after the dialog is closed without one, nothing has changed.
    expect(within(main).getByRole('status')).toHaveTextContent(done);
    await user.click(within(dialog).getByRole('button', { name: t('reconfirm.cancel') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(main).getByRole('status')).toHaveTextContent(done);

    await user.click(
      within(rowOf(main, dirk.name)).getByRole('button', { name: t('practitioners.reactivate') }),
    );

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('errors.unreachable'));
    expect(within(main).queryByRole('status')).toBeNull();
  });

  it('changes nothing and shows no error when the owner closes the dialog without a code', async () => {
    const { main, fake, t, user } = await practitionersPage('en', errorOf('second_step_required'));

    await user.click(
      within(rowOf(main, dirk.name)).getByRole('button', { name: t('practitioners.reactivate') }),
    );
    const dialog = await screen.findByRole('dialog', { name: t('reconfirm.heading') });
    await user.click(within(dialog).getByRole('button', { name: t('reconfirm.cancel') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changeRequests(fake)).toHaveLength(1);
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(within(main).queryByRole('status')).toBeNull();
    expect(listRequests(fake)).toBe(1);
  });
});

describe('inviting a practitioner', () => {
  async function openForm(
    main: HTMLElement,
    t: (key: string) => string,
    user: ReturnType<typeof userEvent.setup>,
  ) {
    const invite = within(main).getByRole('button', { name: t('practitioners.invite') });
    expect(invite).toHaveClass(buttonStyles.primary as string);
    await user.click(invite);
    return within(main).getByRole('form', { name: t('invitePractitioner.heading') });
  }

  async function fillIn(
    form: HTMLElement,
    t: (key: string) => string,
    user: ReturnType<typeof userEvent.setup>,
    { email = 'nina@example.test', role = true } = {},
  ) {
    await user.type(within(form).getByLabelText(t('invitePractitioner.name')), 'Nina Nieuw');
    await user.type(within(form).getByLabelText(t('invitePractitioner.email')), email);
    if (role) {
      await user.click(within(form).getByRole('radio', { name: t('roleLabels.strength_trainer') }));
    }
  }

  it.each(['nl', 'en'] as const)(
    'asks, in %s, for a name, an email address, a role and a language, the owner’s own language chosen to start with',
    async (language) => {
      const { main, t, user } = await practitionersPage(language);

      const form = await openForm(main, t, user);

      expect(within(form).getByLabelText(t('invitePractitioner.name'))).toHaveValue('');
      expect(within(form).getByLabelText(t('invitePractitioner.email'))).toHaveValue('');
      const roles = within(form).getByRole('group', { name: t('invitePractitioner.roleLabel') });
      expect(
        within(roles)
          .getAllByRole('radio')
          .map((radio) => radio.closest('label')?.textContent),
      ).toEqual([
        t('roleLabels.physio'),
        t('roleLabels.strength_trainer'),
        t('roleLabels.technique_analyst'),
      ]);
      for (const radio of within(roles).getAllByRole('radio')) {
        expect(radio).not.toBeChecked();
      }
      const languagesGroup = within(form).getByRole('group', {
        name: t('invitePractitioner.language'),
      });
      expect(
        within(languagesGroup).getByRole('radio', { name: t(`languages.${language}`) }),
      ).toBeChecked();
      expect(within(form).getByText(t('invitePractitioner.help'))).toBeVisible();
      expect(
        within(form).getByRole('button', { name: t('invitePractitioner.submit') }),
      ).toHaveClass(buttonStyles.primary as string);
    },
  );

  it('sends nothing until a role is chosen, and says so', async () => {
    const { main, fake, t, user } = await practitionersPage('en');
    const form = await openForm(main, t, user);
    await fillIn(form, t, user, { role: false });

    await user.click(within(form).getByRole('button', { name: t('invitePractitioner.submit') }));

    expect(within(form).getByRole('alert')).toHaveTextContent(t('invitePractitioner.chooseRole'));
    expect(changeRequests(fake)).toEqual([]);
  });

  it('invites, closes the form, says the invitation was sent and loads the list again', async () => {
    const nina: Practitioner = {
      id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
      name: 'Nina Nieuw',
      roleLabel: 'strength_trainer',
      email: 'nina@example.test',
      state: 'invited',
      isOwner: false,
    };
    const { main, fake, t, user } = await practitionersPage(
      'nl',
      practitionerInviteAnswer({ id: nina.id, emailSent: true }),
      practitionerListAnswer({ practitioners: [...everyone().practitioners, nina] }),
    );
    const form = await openForm(main, t, user);
    await fillIn(form, t, user);
    await user.click(within(form).getByRole('radio', { name: t('languages.en') }));

    await user.click(within(form).getByRole('button', { name: t('invitePractitioner.submit') }));

    expect(await within(main).findByRole('status')).toHaveTextContent(
      t('practitioners.done.invite', { name: 'Nina Nieuw' }),
    );
    expect(changeRequests(fake)).toEqual([
      {
        method: 'POST',
        path: '/api/practitioners',
        body: {
          name: 'Nina Nieuw',
          email: 'nina@example.test',
          roleLabel: 'strength_trainer',
          language: 'en',
        },
      },
    ]);
    expect(within(main).queryByRole('form', { name: t('invitePractitioner.heading') })).toBeNull();
    expect(await within(main).findByText(nina.email)).toBeVisible();
    expect(within(main).getByRole('button', { name: t('practitioners.invite') })).toBeVisible();
  });

  it('says when the invitation’s email was not sent, and sends it again to the new practitioner', async () => {
    const id = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
    const { main, fake, t, user } = await practitionersPage(
      'en',
      practitionerInviteAnswer({ id, emailSent: false }),
      practitionerListAnswer(everyone()),
      practitionerInvitationAnswer({ emailSent: true }),
      practitionerListAnswer(everyone()),
    );
    const form = await openForm(main, t, user);
    await fillIn(form, t, user);
    await user.click(within(form).getByRole('button', { name: t('invitePractitioner.submit') }));

    expect(await within(main).findByRole('alert')).toHaveTextContent(t('emailNotSent.text'));
    await user.click(within(main).getByRole('button', { name: t('emailNotSent.resend') }));

    expect(await within(main).findByRole('status')).toHaveTextContent(
      t('practitioners.done.resend', { name: 'Nina Nieuw' }),
    );
    expect(changeRequests(fake).at(-1)).toEqual({
      method: 'POST',
      path: `/api/practitioners/${id}/invitation`,
      body: {},
    });
  });

  it.each(['nl', 'en'] as const)(
    'shows, in %s, that an address cannot be used and keeps everything typed and chosen',
    async (language) => {
      const { main, t, user } = await practitionersPage(
        language,
        errorOf('email_unavailable', leakedMessage),
      );
      const form = await openForm(main, t, user);
      await fillIn(form, t, user, { email: 'kees@example.test' });
      const other = language === 'nl' ? 'en' : 'nl';
      await user.click(within(form).getByRole('radio', { name: t(`languages.${other}`) }));

      await user.click(within(form).getByRole('button', { name: t('invitePractitioner.submit') }));

      expect(await within(form).findByRole('alert')).toHaveTextContent(
        t('errors.email_unavailable'),
      );
      expect(screen.queryByText(leakedMessage)).toBeNull();
      expect(within(form).getByLabelText(t('invitePractitioner.name'))).toHaveValue('Nina Nieuw');
      expect(within(form).getByLabelText(t('invitePractitioner.email'))).toHaveValue(
        'kees@example.test',
      );
      expect(
        within(form).getByRole('radio', { name: t('roleLabels.strength_trainer') }),
      ).toBeChecked();
      expect(within(form).getByRole('radio', { name: t(`languages.${other}`) })).toBeChecked();
    },
  );

  it('asks for a code when the server wants a fresh one, and invites once it is given', async () => {
    const { main, fake, t, user } = await practitionersPage(
      'en',
      errorOf('second_step_required'),
      noContentAnswer(204),
      practitionerInviteAnswer({ id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', emailSent: true }),
      practitionerListAnswer(everyone()),
    );
    const form = await openForm(main, t, user);
    await fillIn(form, t, user);
    await user.click(within(form).getByRole('button', { name: t('invitePractitioner.submit') }));

    await giveCode(t, user);

    expect(await within(main).findByRole('status')).toHaveTextContent(
      t('practitioners.done.invite', { name: 'Nina Nieuw' }),
    );
    expect(changeRequests(fake).map(({ path }) => path)).toEqual([
      '/api/practitioners',
      '/api/me/reconfirm',
      '/api/practitioners',
    ]);
  });

  it('closes the form on its cancel button, sending nothing', async () => {
    const { main, fake, t, user } = await practitionersPage('en');
    const form = await openForm(main, t, user);

    await user.click(within(form).getByRole('button', { name: t('invitePractitioner.cancel') }));

    expect(within(main).queryByRole('form')).toBeNull();
    expect(changeRequests(fake)).toEqual([]);
  });
});
