import {
  expect,
  giveCode,
  makePerson,
  newestEmailTo,
  PASSWORD,
  signIn,
  test,
  textIn,
} from './fixtures.ts';

// Each test makes an organisation and an account of its own, in the language of the browser of
// its project unless it says otherwise, and leaves the rest of the database alone.

test.describe('signing in', () => {
  test('a practitioner gives their password and a code, reaches their client list, and signs out', async ({
    page,
    language,
    text,
  }) => {
    const practitioner = await makePerson('practitioner', language);
    await page.goto('/sign-in');

    await signIn(page, practitioner, language);
    await expect(page).toHaveURL('/sign-in/code');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('secondStep.heading'));

    await giveCode(page, language);
    await expect(page).toHaveURL('/clients');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('clients.heading'));
    // The practitioner is on no client's team.
    await expect(page.getByRole('main').getByText(text('clients.empty'))).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: text('rail.label') }).getByRole('link'),
    ).toHaveText([text('rail.clients'), text('rail.library')]);
    const banner = page.getByRole('banner');
    await expect(banner.getByText(practitioner.name)).toBeVisible();
    await expect(banner.getByRole('link', { name: text('signedIn.settings') })).toBeVisible();

    await banner.getByRole('button', { name: text('signedIn.signOut') }).click();
    await expect(page).toHaveURL('/sign-in');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('signIn.heading'));

    await page.goto('/');
    await expect(page).toHaveURL('/sign-in');
  });

  test('a client gives their password and reaches the client home screen', async ({
    page,
    language,
  }) => {
    const client = await makePerson('client', language);
    await page.goto('/sign-in');

    await signIn(page, client, language);

    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      textIn(language, 'home.greeting', { name: client.name }),
    );
    // The client home screen; nobody is on this client's team.
    await expect(page.getByRole('main').getByText(textIn(language, 'home.noTeam'))).toBeVisible();
  });

  test('a wrong password shows the shared text and keeps what was typed', async ({
    page,
    pageWatch,
    language,
    text,
  }) => {
    pageWatch.expectConsoleError(/the server responded with a status of 401/, '/api/auth/sign-in');
    const client = await makePerson('client', language);
    await page.goto('/sign-in');

    await signIn(page, client, language, `${PASSWORD} but wrong`);

    await expect(page.getByRole('alert')).toHaveText(text('errors.sign_in_failed'));
    await expect(page).toHaveURL('/sign-in');
    await expect(page.getByLabel(text('signIn.email'), { exact: true })).toHaveValue(client.email);
    await expect(page.getByLabel(text('signIn.password'), { exact: true })).toHaveValue(
      `${PASSWORD} but wrong`,
    );
  });

  test('a code that is not accepted on the second screen shows its text and keeps what was typed', async ({
    page,
    pageWatch,
    language,
    text,
  }) => {
    pageWatch.expectConsoleError(
      /the server responded with a status of 400/,
      '/api/auth/second-step',
    );
    const practitioner = await makePerson('practitioner', language);
    await page.goto('/sign-in');
    await signIn(page, practitioner, language);
    await expect(page).toHaveURL('/sign-in/code');
    const code = page.getByLabel(text('secondStep.code'), { exact: true });

    await code.fill('geen code');
    await page.getByRole('button', { name: text('secondStep.submit') }).click();

    await expect(page.getByRole('alert')).toHaveText(text('errors.code_not_accepted'));
    await expect(page).toHaveURL('/sign-in/code');
    await expect(code).toHaveValue('geen code');
  });

  test('a practitioner without a second step is told a setup link was sent, and the link is in the outbox', async ({
    page,
    language,
    text,
  }) => {
    const practitioner = await makePerson('practitioner without a second step', language);
    await page.goto('/sign-in');

    await signIn(page, practitioner, language);

    await expect(page.getByRole('status')).toHaveText(text('signIn.setupLinkSent'));
    await expect(page).toHaveURL('/sign-in');
    const email = await newestEmailTo(practitioner.email);
    expect(email.template).toBe('second-step-setup');
    expect(email.language).toBe(language);
  });
});

test.describe('after sign-in, for a browser that prefers English', () => {
  test.use({ locale: 'en-GB' });

  test('a Dutch account’s screens are in Dutch, and the sign-in screen is English again after sign-out', async ({
    page,
  }) => {
    const practitioner = await makePerson('practitioner', 'nl');
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      textIn('en', 'signIn.heading'),
    );

    await signIn(page, practitioner, 'en');
    // The second screen is a public one, before the account is known: the browser's language.
    await giveCode(page, 'en');

    await expect(page).toHaveURL('/clients');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      textIn('nl', 'clients.heading'),
    );
    await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
    await expect(
      page.getByRole('banner').getByRole('button', { name: textIn('nl', 'signedIn.signOut') }),
    ).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      textIn('nl', 'clients.heading'),
    );
    await expect(page.getByRole('main').getByText(textIn('nl', 'clients.empty'))).toBeVisible();

    await page.getByRole('button', { name: textIn('nl', 'signedIn.signOut') }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      textIn('en', 'signIn.heading'),
    );
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });
});

test.describe('the addresses', () => {
  test('the start address sends a person who is not signed in to the sign-in screen', async ({
    page,
    text,
  }) => {
    await page.goto('/');

    await expect(page).toHaveURL('/sign-in');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('signIn.heading'));
  });

  test('an unknown address shows the not-found page, whose link leads on to sign in', async ({
    page,
    text,
  }) => {
    await page.goto('/no-such-page');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('notFound.heading'));
    await page.getByRole('link', { name: text('notFound.toStart') }).click();
    await expect(page).toHaveURL('/sign-in');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('signIn.heading'));
  });
});
