import { makeAccount, makeMembership } from '@herstelcoach/api/test-support/factories.ts';
import type { Language } from '@herstelcoach/shared';
import type { Locator, Page } from '@playwright/test';
import {
  expect,
  expectNoTranslationKey,
  giveCode,
  makePractice,
  signIn,
  test,
  textIn,
} from './fixtures.ts';

/** The block of the client called `name` on the team overview. */
function blockOf(page: Page, name: string): Locator {
  return page.getByRole('main').getByRole('region', { name, exact: true });
}

/** The row of the member called `name` in a client's block. */
function memberRow(block: Locator, page: Page, name: string): Locator {
  return block.getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) });
}

/** The names of the members in a client's block, in order. */
function memberNames(block: Locator): Locator {
  return block.getByRole('listitem').locator('strong');
}

/** Signs `practitioner` in through both steps, in `language`, and waits for their client list. */
async function signInToClientList(
  page: Page,
  practitioner: { email: string },
  language: Language,
): Promise<void> {
  await page.goto('/sign-in');
  await signIn(page, practitioner, language);
  await giveCode(page, language);
  await expect(page).toHaveURL('/clients');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    textIn(language, 'clients.heading'),
  );
}

for (const language of ['nl', 'en'] as const) {
  test.describe(`in ${language === 'nl' ? 'Dutch' : 'English'}`, () => {
    test.use({ locale: language === 'nl' ? 'nl-NL' : 'en-GB' });

    test('the owner sees the client with no active member marked, adds themself to that client’s team, opens the client from their own list, and removes a member', async ({
      page,
    }) => {
      const text = (key: string, values?: Record<string, string>) => textIn(language, key, values);
      const { practitioner: owner, colleagues } = await makePractice(language, {
        practitioner: 'Olga Eigenaar',
        owner: true,
        colleagues: ['Kees Kracht'],
      });
      const [kees] = colleagues;
      if (kees === undefined) {
        throw new Error('The practice has no colleague.');
      }
      const organisation = { id: owner.organisationId };
      const dirk = await makeAccount(organisation, {
        role: 'practitioner',
        name: 'Dirk Gestopt',
        language,
        state: 'deactivated',
      });
      const chris = await makeAccount(organisation, {
        role: 'client',
        name: 'Chris Cliënt',
        language,
      });
      const bea = await makeAccount(organisation, { role: 'client', name: 'Bea Bezet', language });
      await makeMembership(chris, dirk);
      await makeMembership(bea, kees);
      const mark = text('teamOverview.noActiveMember');

      await signInToClientList(page, owner, language);
      // The owner is on no client's team: their own list holds nobody.
      await expect(page.getByRole('main').getByText(text('clients.empty'))).toBeVisible();
      await page
        .getByRole('navigation', { name: text('rail.label') })
        .getByRole('link', { name: text('rail.teamOverview') })
        .click();

      await expect(page).toHaveURL('/team-overview');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        text('teamOverview.heading'),
      );
      const forChris = blockOf(page, chris.name);
      const forBea = blockOf(page, bea.name);
      await expect(memberNames(forChris)).toHaveText([dirk.name]);
      await expect(
        memberRow(forChris, page, dirk.name).getByText(text('teamMember.inactive'), {
          exact: true,
        }),
      ).toBeVisible();
      await expect(forChris.getByText(mark, { exact: true })).toBeVisible();
      await expect(memberNames(forBea)).toHaveText([kees.name]);
      await expect(forBea.getByText(mark, { exact: true })).toHaveCount(0);
      await expect(
        page.getByRole('main').getByText(text('teamOverview.unattended', { number: '1' })),
      ).toBeVisible();
      // Nothing beyond each client's name and team: no address, no state.
      await expect(page.getByRole('main').getByText(chris.email)).toHaveCount(0);
      await expect(
        page.getByRole('main').getByText(text('accountStates.active'), { exact: true }),
      ).toHaveCount(0);
      await expectNoTranslationKey(page);

      await forChris.getByRole('button', { name: text('teamOverview.add') }).click();
      const adding = forChris.getByRole('form', { name: text('addMember.heading') });
      await adding.getByRole('radio', { name: new RegExp(`^${owner.name} `) }).check();
      await expectNoTranslationKey(page);
      await adding.getByRole('button', { name: text('addMember.submit') }).click();

      await expect(forChris.getByRole('status')).toHaveText(
        text('teamOverview.done.add', { name: owner.name }),
      );
      // The server lists a team by name.
      await expect(memberNames(forChris)).toHaveText([dirk.name, owner.name]);
      await expect(forChris.getByText(mark, { exact: true })).toHaveCount(0);
      await expect(
        memberRow(forChris, page, owner.name).getByText(text('teamMember.you'), { exact: true }),
      ).toBeVisible();
      await expect(adding).toHaveCount(0);
      await expect(
        page.getByRole('main').getByText(text('teamOverview.allAttended')),
      ).toBeVisible();

      // Removing asks nothing, the last member included; the client is then marked.
      await memberRow(forBea, page, kees.name)
        .getByRole('button', { name: text('teamOverview.remove') })
        .click();
      await expect(forBea.getByRole('status')).toHaveText(
        text('teamOverview.done.remove', { name: kees.name }),
      );
      await expect(forBea.getByText(text('teamOverview.emptyTeam'))).toBeVisible();
      await expect(forBea.getByText(mark, { exact: true })).toBeVisible();
      await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
      await expectNoTranslationKey(page);

      // What the server holds now.
      await page.reload();
      await expect(memberNames(forChris)).toHaveText([dirk.name, owner.name]);
      await expect(memberNames(forBea)).toHaveCount(0);
      await expect(forBea.getByText(mark, { exact: true })).toBeVisible();

      await page
        .getByRole('navigation', { name: text('rail.label') })
        .getByRole('link', { name: text('rail.clients') })
        .click();
      await expect(page).toHaveURL('/clients');
      await page.getByRole('main').getByRole('link', { name: chris.name }).click();
      await expect(page).toHaveURL(`/clients/${chris.id}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(chris.name);
      await expect(page.getByRole('main').getByRole('listitem').locator('strong')).toHaveText([
        dirk.name,
        owner.name,
      ]);
      await expectNoTranslationKey(page);
    });

    test('a practitioner who is not the owner, opening the team overview, ends on their client list, and the server refuses them the overview', async ({
      page,
      pageWatch,
    }) => {
      const { practitioner } = await makePractice(language, {
        practitioner: 'Kees Kracht',
        client: 'Chris Cliënt',
      });
      await signInToClientList(page, practitioner, language);

      await page.goto('/team-overview');

      await expect(page).toHaveURL('/clients');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        textIn(language, 'clients.heading'),
      );
      await expect(
        page
          .getByRole('navigation', { name: textIn(language, 'rail.label') })
          .getByRole('link', { name: textIn(language, 'rail.teamOverview') }),
      ).toHaveCount(0);
      await expectNoTranslationKey(page);
      pageWatch.expectConsoleError(
        /the server responded with a status of 403/,
        '/api/team-overview',
      );
      const answer = await page.evaluate(async () => {
        const response = await fetch('/api/team-overview');
        return { status: response.status, body: (await response.json()) as unknown };
      });
      expect(answer.status).toBe(403);
      expect(answer.body).toMatchObject({ error: { code: 'not_allowed' } });
    });
  });
}
