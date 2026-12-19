import {
  type ClientSummaryResponse,
  createTranslator,
  type Language,
  type MeResponse,
} from '@herstelcoach/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Answer,
  clientCreateAnswer,
  clientInvitationAnswer,
  clientListAnswer,
  clientSummaryAnswer,
  errorOf,
  fakeApi,
  meAnswer,
  noAnswer,
  quietClientPageAnswers,
  requestsTo,
  sessionAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';
import buttonStyles from '../../ui/button.module.css';

const practitionerId = '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e';
const newClientId = '9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a';

function practitionerIn(language: Language): MeResponse {
  return { id: practitionerId, name: 'Sam Proef', role: 'practitioner', isOwner: false, language };
}

const newClient: ClientSummaryResponse = {
  name: 'Noor Nieuw',
  state: 'invited',
  team: [{ id: practitionerId, name: 'Sam Proef', roleLabel: 'physio', active: true }],
};

/**
 * The client list of a practitioner whose account is in `language`, with no client yet, and its
 * form for a new client opened; `t` gives the texts in the account's language.
 */
async function openForm(language: Language, ...answers: Answer[]) {
  const user = userEvent.setup();
  const fake = fakeApi(
    sessionAnswer({ kind: 'full' }),
    meAnswer(practitionerIn(language)),
    clientListAnswer({ clients: [] }),
    ...answers,
  );
  const { router } = renderApp('/clients', { preferred: language === 'nl' ? 'en' : 'nl' });
  const main = await screen.findByRole('main');
  const { t } = createTranslator(language);
  await within(main).findByText(t('clients.empty'));
  await user.click(within(main).getByRole('button', { name: t('clients.create') }));
  const form = within(main).getByRole('form', { name: t('createClient.heading') });
  return { user, fake, router, main, form, t };
}

/** Fills in the form for Noor Nieuw, in English. */
async function fillIn(
  user: ReturnType<typeof userEvent.setup>,
  form: HTMLElement,
  t: (key: string) => string,
) {
  await user.type(within(form).getByLabelText(t('createClient.name')), 'Noor Nieuw');
  await user.type(within(form).getByLabelText(t('createClient.email')), 'noor@example.test');
  await user.click(within(form).getByRole('radio', { name: t('languages.en') }));
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('creating a client', () => {
  it('is offered on the client list as a primary button', async () => {
    fakeApi(
      sessionAnswer({ kind: 'full' }),
      meAnswer(practitionerIn('en')),
      clientListAnswer({ clients: [] }),
    );
    renderApp('/clients');
    const main = await screen.findByRole('main');
    const { t } = createTranslator('en');

    const create = await within(main).findByRole('button', { name: t('clients.create') });
    expect(create).toHaveClass(buttonStyles.primary ?? 'primary');
  });

  it.each(['nl', 'en'] as const)(
    'opens, in %s, a form for the name, the email address and the language, the practitioner’s own language chosen, and closes it on cancel',
    async (language) => {
      const { user, main, form, t } = await openForm(language);

      expect(within(form).getByRole('heading', { name: t('createClient.heading') })).toBeVisible();
      expect(within(form).getByText(t('createClient.help'))).toBeVisible();
      expect(within(form).getByLabelText(t('createClient.name'))).toHaveValue('');
      expect(within(form).getByLabelText(t('createClient.email'))).toHaveAttribute('type', 'email');
      const choice = within(form).getByRole('group', { name: t('createClient.language') });
      expect(within(choice).getByRole('radio', { name: t(`languages.${language}`) })).toBeChecked();
      expect(within(form).getByRole('button', { name: t('createClient.submit') })).toBeVisible();
      expect(within(main).queryByRole('button', { name: t('clients.create') })).toBeNull();

      await user.click(within(form).getByRole('button', { name: t('createClient.cancel') }));

      expect(within(main).queryByRole('form')).toBeNull();
      expect(within(main).getByRole('button', { name: t('clients.create') })).toBeVisible();
    },
  );

  it('creates the client as typed and shows their summary, saying that the invitation was sent', async () => {
    const { user, fake, router, form, t } = await openForm(
      'nl',
      clientCreateAnswer({ id: newClientId, emailSent: true }),
      clientSummaryAnswer(newClient),
      ...quietClientPageAnswers(),
    );
    await fillIn(user, form, t);

    await user.click(within(form).getByRole('button', { name: t('createClient.submit') }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/clients/${newClientId}`));
    const main = screen.getByRole('main');
    expect(
      await within(main).findByRole('heading', { level: 1, name: 'Noor Nieuw' }),
    ).toBeVisible();
    expect(within(main).getByRole('status')).toHaveTextContent(t('clientSummary.created'));
    expect(within(main).queryByRole('alert')).toBeNull();
    // Said once: what the form handed over is gone from the address's state once it was read.
    await waitFor(() => expect(router.state.location.state).toBeNull());
    expect(requestsTo(fake).slice(3)).toEqual([
      {
        method: 'POST',
        path: '/api/clients',
        body: { name: 'Noor Nieuw', email: 'noor@example.test', language: 'en' },
      },
      { method: 'GET', path: `/api/clients/${newClientId}`, body: undefined },
      { method: 'GET', path: `/api/clients/${newClientId}/overview`, body: undefined },
      { method: 'GET', path: `/api/clients/${newClientId}/feed?limit=30`, body: undefined },
    ]);
  });

  it('shows on the new client’s summary that the email was not sent, and sends it again from there', async () => {
    const { user, fake, form, t } = await openForm(
      'en',
      clientCreateAnswer({ id: newClientId, emailSent: false }),
      clientSummaryAnswer(newClient),
      ...quietClientPageAnswers(),
      clientInvitationAnswer({ emailSent: true }),
    );
    await fillIn(user, form, t);
    await user.click(within(form).getByRole('button', { name: t('createClient.submit') }));
    const main = screen.getByRole('main');
    expect(await within(main).findByRole('alert')).toHaveTextContent(t('emailNotSent.text'));
    expect(within(main).queryByText(t('clientSummary.created'))).toBeNull();

    await user.click(within(main).getByRole('button', { name: t('emailNotSent.resend') }));

    expect(await within(main).findByRole('status')).toHaveTextContent(
      t('clientSummary.invitationSent'),
    );
    expect(within(main).queryByRole('alert')).toBeNull();
    expect(requestsTo(fake).at(-1)).toEqual({
      method: 'POST',
      path: `/api/clients/${newClientId}/invitation`,
      body: {},
    });
  });

  it.each([
    ['email_unavailable', errorOf('email_unavailable')],
    ['invalid_input', errorOf('invalid_input')],
    ['unreachable', noAnswer],
  ] as const)(
    'shows the text for %s and keeps what was typed and chosen',
    async (code, failure) => {
      // A Dutch account starts on Dutch: the English chosen here is the person's own choice.
      const { user, router, form, t } = await openForm('nl', failure);
      expect(within(form).getByRole('radio', { name: t('languages.nl') })).toBeChecked();
      await fillIn(user, form, t);

      await user.click(within(form).getByRole('button', { name: t('createClient.submit') }));

      expect(await within(form).findByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(within(form).getByLabelText(t('createClient.name'))).toHaveValue('Noor Nieuw');
      expect(within(form).getByLabelText(t('createClient.email'))).toHaveValue('noor@example.test');
      expect(within(form).getByRole('radio', { name: t('languages.en') })).toBeChecked();
      expect(router.state.location.pathname).toBe('/clients');
    },
  );
});
