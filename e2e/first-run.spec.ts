import {
  expect,
  expectTenRecoveryCodes,
  newestEmailTo,
  PASSWORD,
  setUpSecondStep,
  test,
  textIn,
} from './fixtures.ts';
import { runSetupCommand } from './run-cli.ts';

// The one browser test that needs a database without any organisation: the setup command makes
// the first. Its project runs it alone, before every other test, at the desktop's width and in
// its language; the same screens at both widths and in both languages are `invitation.spec.ts`'s.

test('the owner the setup command makes follows the invitation from the email, sets a password and the second step, sees ten recovery codes once and reaches the client list', async ({
  page,
  language,
  text,
}) => {
  const owner = { name: 'Olga Eigenaar', email: 'owner-first-run@example.test' };

  const run = await runSetupCommand([
    '--org',
    'Praktijk Eerste Run',
    '--name',
    owner.name,
    '--email',
    owner.email,
    '--role',
    'physio',
    '--language',
    language,
  ]);
  // The command's lines are fixed texts, never a link or a token.
  expect(run.status, run.stderr).toBe(0);

  const email = await newestEmailTo(owner.email);
  expect(email.template).toBe('invitation');
  await page.goto(email.link);
  await expect(page).toHaveURL('/invitation');
  await expect(
    page.getByText(textIn(language, 'invitation.greeting', { name: owner.name })),
  ).toBeVisible();

  await page.getByLabel(text('invitation.password'), { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: text('invitation.submit') }).click();
  await expect(page).toHaveURL('/setup');

  const codes = await setUpSecondStep(page, language);
  expectTenRecoveryCodes(codes);

  await page.getByRole('button', { name: text('setup.saved') }).click();
  await expect(page).toHaveURL('/clients');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('clients.heading'));
  await expect(page.getByRole('banner').getByText(owner.name)).toBeVisible();
  // The owner is on no client's team yet, and has the owner's entries in the rail.
  await expect(page.getByRole('main').getByText(text('clients.empty'))).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: text('rail.label') }).getByRole('link'),
  ).toHaveText([
    text('rail.clients'),
    text('rail.library'),
    text('rail.practitioners'),
    text('rail.teamOverview'),
    text('rail.practiceSettings'),
  ]);

  // Shown once: the setup is over, and its address sends the owner to their start page.
  await page.goto('/setup');
  await expect(page).toHaveURL('/clients');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('clients.heading'));
  await expect(page.getByText(codes[0] ?? '')).toHaveCount(0);
});
