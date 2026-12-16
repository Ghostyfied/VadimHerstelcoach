import { randomUUID } from 'node:crypto';
import { codeFor } from '@herstelcoach/api/test-support/codes.ts';
import { type Account, makeSession } from '@herstelcoach/api/test-support/factories.ts';
import type { Locator, Page } from '@playwright/test';
import {
  expect,
  expectNoTranslationKey,
  giveCode,
  makePractice,
  newestEmailTo,
  SECOND_STEP_SECRET,
  signIn,
  test,
  textIn,
} from './fixtures.ts';

const minute = 60_000;

/**
 * Puts in the browser a full session of `owner` whose last authenticator code was accepted 20
 * minutes ago — older than the 15 minutes an owner's change allows. The browser tests' server runs
 * on the real clock, so the factories make the session with that time and the test hands the
 * browser its cookie, as the server would have set it. No code of the owner's has been used since.
 */
async function signInWithStaleCode(page: Page, owner: Account, appOrigin: string): Promise<void> {
  const now = Date.now();
  const session = await makeSession(owner, {
    expiresAt: new Date(now + 24 * 60 * minute),
    secondStepAt: new Date(now - 20 * minute),
  });
  await page.context().addCookies([
    {
      name: '__Host-session',
      value: session.token,
      domain: new URL(appOrigin).hostname,
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}

/** The row of the practitioner called `name` on the practitioners page. */
function rowOf(page: Page, name: string): Locator {
  return page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.getByText(name, { exact: true }) });
}

const newAddress = () => `practitioner-${randomUUID()}@example.test`;

for (const language of ['nl', 'en'] as const) {
  test.describe(`in ${language === 'nl' ? 'Dutch' : 'English'}`, () => {
    test.use({ locale: language === 'nl' ? 'nl-NL' : 'en-GB' });

    test('the owner, whose last code is older than 15 minutes, is asked for a fresh one before deactivating a practitioner, and then invites one whose invitation reaches the email', async ({
      page,
      pageWatch,
      baseURL,
    }) => {
      const text = (key: string, values?: Record<string, string>) => textIn(language, key, values);
      const { practitioner: owner, colleagues } = await makePractice(language, {
        practitioner: 'Olga Eigenaar',
        owner: true,
        colleagues: ['Kees Kracht'],
      });
      const [kees] = colleagues;
      if (kees === undefined || baseURL === undefined) {
        throw new Error('The practice has no colleague, or the tests have no address.');
      }
      await signInWithStaleCode(page, owner, baseURL);
      const deactivating = `/api/practitioners/${kees.id}/deactivate`;
      // The first try is refused for want of a fresh code, before and after the dialog is closed.
      pageWatch.expectConsoleError(/the server responded with a status of 403/, deactivating);

      await page.goto('/practitioners');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        text('practitioners.heading'),
      );
      const main = page.getByRole('main');
      const row = rowOf(page, kees.name);
      await expect(row.getByText(text('accountStates.active'), { exact: true })).toBeVisible();
      await expect(
        rowOf(page, owner.name).getByText(text('practitioners.owner'), { exact: true }),
      ).toBeVisible();
      await expect(rowOf(page, owner.name).getByRole('button')).toHaveCount(0);
      await expectNoTranslationKey(page);

      await row.getByRole('button', { name: text('practitioners.deactivate') }).click();
      await expect(
        row.getByText(text('practitioners.question.deactivate', { name: kees.name })),
      ).toBeVisible();
      const confirm = row.getByRole('button', { name: text('practitioners.confirm.deactivate') });
      await confirm.click();

      const dialog = page.getByRole('dialog', { name: text('reconfirm.heading') });
      const code = dialog.getByLabel(text('reconfirm.code'), { exact: true });
      await expect(dialog).toBeVisible();
      // Opened as a modal dialog, with the focus in its field.
      expect(await dialog.evaluate((element) => element.matches(':modal'))).toBe(true);
      await expect(code).toBeFocused();
      await expectNoTranslationKey(page);

      // Escape closes it with nothing changed, and the focus goes back to the button pressed.
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(confirm).toBeFocused();
      await expect(main.getByRole('alert')).toHaveCount(0);
      await expect(row.getByText(text('accountStates.active'), { exact: true })).toBeVisible();

      await confirm.click();
      await expect(code).toBeFocused();
      await code.fill('12345');
      await dialog.getByRole('button', { name: text('reconfirm.submit') }).click();
      await expect(dialog.getByRole('alert')).toHaveText(text('reconfirm.notSixDigits'));
      // A code of the known secret that no sign-in has used.
      await code.fill(codeFor(SECOND_STEP_SECRET, new Date()));
      await dialog.getByRole('button', { name: text('reconfirm.submit') }).click();

      await expect(dialog).toHaveCount(0);
      await expect(main.getByRole('status')).toHaveText(
        text('practitioners.done.deactivate', { name: kees.name }),
      );
      await expect(row.getByText(text('accountStates.deactivated'), { exact: true })).toBeVisible();
      await page.reload();
      await expect(
        rowOf(page, kees.name).getByText(text('accountStates.deactivated'), { exact: true }),
      ).toBeVisible();

      // The code is fresh now: inviting asks for none. An address that has an account is refused,
      // and the form keeps what was typed.
      pageWatch.expectConsoleError(
        /the server responded with a status of 409/,
        '/api/practitioners',
      );
      await main.getByRole('button', { name: text('practitioners.invite') }).click();
      const form = main.getByRole('form', { name: text('invitePractitioner.heading') });
      const name = form.getByLabel(text('invitePractitioner.name'), { exact: true });
      const address = form.getByLabel(text('invitePractitioner.email'), { exact: true });
      const role = form.getByRole('radio', { name: text('roleLabels.technique_analyst') });
      await name.fill('Nina Nieuw');
      await address.fill(kees.email);
      await role.check();
      await expectNoTranslationKey(page);
      await form.getByRole('button', { name: text('invitePractitioner.submit') }).click();
      await expect(form.getByRole('alert')).toHaveText(text('errors.email_unavailable'));
      await expect(name).toHaveValue('Nina Nieuw');
      await expect(address).toHaveValue(kees.email);
      await expect(role).toBeChecked();

      const nina = newAddress();
      await address.fill(nina);
      await form.getByRole('button', { name: text('invitePractitioner.submit') }).click();

      await expect(main.getByRole('status')).toHaveText(
        text('practitioners.done.invite', { name: 'Nina Nieuw' }),
      );
      await expect(dialog).toHaveCount(0);
      const email = await newestEmailTo(nina);
      expect(email.template).toBe('invitation');
      await expect(
        rowOf(page, 'Nina Nieuw').getByText(text('accountStates.invited'), { exact: true }),
      ).toBeVisible();
      await expect(rowOf(page, 'Nina Nieuw').getByText(nina)).toBeVisible();
      await expectNoTranslationKey(page);
    });

    test('a practitioner who is not the owner, opening the practitioners page, ends on their client list, and the server refuses them the list', async ({
      page,
      pageWatch,
    }) => {
      const { practitioner } = await makePractice(language, { practitioner: 'Kees Kracht' });
      await page.goto('/sign-in');
      await signIn(page, practitioner, language);
      await giveCode(page, language);
      await expect(page).toHaveURL('/clients');

      await page.goto('/practitioners');

      await expect(page).toHaveURL('/clients');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        textIn(language, 'clients.heading'),
      );
      await expectNoTranslationKey(page);
      pageWatch.expectConsoleError(
        /the server responded with a status of 403/,
        '/api/practitioners',
      );
      const answer = await page.evaluate(async () => {
        const response = await fetch('/api/practitioners');
        return { status: response.status, body: (await response.json()) as unknown };
      });
      expect(answer.status).toBe(403);
      expect(answer.body).toMatchObject({ error: { code: 'not_allowed' } });
    });
  });
}
