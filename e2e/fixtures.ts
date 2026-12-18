import { codeFor } from '@herstelcoach/api/test-support/codes.ts';
import {
  closeWorkerConnections,
  useBrowserTestDatabase,
} from '@herstelcoach/api/test-support/databases.ts';
import {
  type Account,
  makeAccount,
  makeMembership,
  makeOrganisation,
  type Organisation,
} from '@herstelcoach/api/test-support/factories.ts';
import { E2E_OUTBOX } from '@herstelcoach/api/test-support/local-settings.ts';
import { readOutbox } from '@herstelcoach/api/test-support/outbox.ts';
import { createTranslator, type Language } from '@herstelcoach/shared';
import { test as base, expect, type Page, type Request } from '@playwright/test';

export { expect };

/** What the shared fixture watches on the page, for the whole of a test. */
export type PageWatch = {
  /**
   * Names a console error the test expects: a line matching `line` then passes, and the test
   * fails when no such line appeared. Every other console error fails the test. With `path`, only
   * a line about a request to that address of the app is the expected one.
   */
  expectConsoleError(line: RegExp, path?: string): void;
  /**
   * Answers `address` on the watched page with an empty page, as the function `answerWithEmptyPage`
   * does, and names the address's origin as a host the test answers itself: a request to it then
   * passes, and the test fails when none came. A request to any host the test did not name still
   * fails it. Returns the requests for `address`, which grows as they come.
   */
  answerWithEmptyPage(address: string): Promise<Request[]>;
  /** What fails the test, as far as it has been seen. */
  problems(): string[];
};

type Fixtures = {
  pageWatch: PageWatch;
  /** The language the browser of this project prefers. */
  language: Language;
  /** The text for `key` in the language the browser of this project prefers. */
  text: (key: string) => string;
};

type WorkerFixtures = {
  /** The browser-test database, into which the factories insert for this worker. */
  browserTestDatabase: undefined;
};

// The browser's own line for a request that got no answer.
export const FAILED_REQUEST_LINE = /^Failed to load resource: net::ERR_FAILED$/;

// The browser's own line for a 401 answer. The web app asks for the session on every load and
// after sign-out, and a person who is not signed in is answered 401 there; that line, at that
// address alone, is expected.
const UNAUTHORISED_LINE = /^Failed to load resource: the server responded with a status of 401\b/;
const SESSION_PATH = '/api/auth/session';

const projectLanguages: Readonly<Record<string, Language>> = { 'nl-NL': 'nl', 'en-GB': 'en' };

/** The text for `key` in `language`, from the app's own translation files. */
export function textIn(
  language: Language,
  key: string,
  values: Record<string, string> = {},
): string {
  return createTranslator(language).t(key, values);
}

/** Every key of the translation files, as the app looks texts up. */
export function translationKeys(): string[] {
  const keys: string[] = [];
  const collect = (prefix: string, value: unknown): void => {
    if (typeof value === 'object' && value !== null) {
      for (const [name, inner] of Object.entries(value)) {
        collect(prefix === '' ? name : `${prefix}.${name}`, inner);
      }
    } else {
      keys.push(prefix);
    }
  };
  collect('', createTranslator('nl').getResourceBundle('nl', 'translation'));
  return keys;
}

/** Every line of visible text on the page, the buttons' and the title included. */
async function visibleTexts(page: Page): Promise<string[]> {
  // biome-ignore lint/performance/useDomNodeTextContent: the rendered, visible text is what is checked.
  const lines = await page.locator('body').innerText();
  return [await page.title(), ...lines.split('\n')].map((line) => line.trim());
}

/** Fails when a line of visible text on the page is a translation key: a text that is missing. */
export async function expectNoTranslationKey(page: Page): Promise<void> {
  const texts = await visibleTexts(page);
  expect(texts.filter((line) => line !== '').length).toBeGreaterThan(2);
  const keys = new Set(translationKeys());
  expect(texts.filter((line) => keys.has(line))).toEqual([]);
}

/** A password of an allowed length that is on the server's list of common passwords. */
export const COMMON_PASSWORD = 'passwordpassword';

/** The password of every account the browser tests make. */
export const PASSWORD = 'een wachtwoord alleen voor de browsertests';

/**
 * The second-step secret of every practitioner the browser tests make with a confirmed second
 * step: 20 bytes in base32, as the code generator needs at least 16.
 */
export const SECOND_STEP_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

/** The authenticator code an app holding `SECOND_STEP_SECRET` shows now. */
export function currentCode(): string {
  return codeFor(SECOND_STEP_SECRET, new Date());
}

/** Who a browser test signs in as; each is made in an organisation of its own. */
export type Person = 'client' | 'practitioner' | 'practitioner without a second step';

/** A new active account with `PASSWORD`, in a new organisation of its own. */
export async function makePerson(person: Person, language: Language): Promise<Account> {
  const organisation = await makeOrganisation({ name: 'Praktijk Browsertest' });
  if (person === 'client') {
    return makeAccount(organisation, { role: 'client', language, password: PASSWORD });
  }
  return makeAccount(organisation, {
    role: 'practitioner',
    language,
    password: PASSWORD,
    ...(person === 'practitioner'
      ? { secondStep: { secret: SECOND_STEP_SECRET, confirmedAt: new Date() } }
      : {}),
  });
}

/** One organisation and its people: a practitioner, their colleagues, and a client on their team. */
export type Practice = {
  organisation: Organisation;
  practitioner: Account;
  colleagues: Account[];
  client: Account | undefined;
};

/**
 * A new organisation of its own, its people in `language`, each with `PASSWORD`: a practitioner,
 * the owner when `owner` is set, and a practitioner per name in `colleagues`, each with a confirmed
 * second step; and, when `client` names one, an active client whose treatment team is the
 * practitioner.
 */
export async function makePractice(
  language: Language,
  {
    practitioner = 'Sam Proef',
    owner = false,
    colleagues = [],
    client,
  }: { practitioner?: string; owner?: boolean; colleagues?: string[]; client?: string } = {},
): Promise<Practice> {
  const organisation = await makeOrganisation({ name: 'Praktijk Browsertest' });
  const aPractitioner = (name: string, isOwner: boolean) =>
    makeAccount(organisation, {
      role: 'practitioner',
      isOwner,
      name,
      language,
      password: PASSWORD,
      secondStep: { secret: SECOND_STEP_SECRET, confirmedAt: new Date() },
    });
  const signingIn = await aPractitioner(practitioner, owner);
  const others: Account[] = [];
  for (const name of colleagues) {
    others.push(await aPractitioner(name, false));
  }
  if (client === undefined) {
    return { organisation, practitioner: signingIn, colleagues: others, client: undefined };
  }
  const theClient = await makeAccount(organisation, {
    role: 'client',
    name: client,
    language,
    password: PASSWORD,
  });
  await makeMembership(theClient, signingIn);
  return { organisation, practitioner: signingIn, colleagues: others, client: theClient };
}

/** Fills in the sign-in screen, which the page shows in `language`, and presses "sign in". */
export async function signIn(
  page: Page,
  account: { email: string },
  language: Language,
  password = PASSWORD,
): Promise<void> {
  await page.getByLabel(textIn(language, 'signIn.email'), { exact: true }).fill(account.email);
  await page.getByLabel(textIn(language, 'signIn.password'), { exact: true }).fill(password);
  await page.getByRole('button', { name: textIn(language, 'signIn.submit') }).click();
}

/**
 * On the client list, which the page shows in `language`: creates `client` through the form for a
 * new client, and waits for the new client's summary, which says the invitation was sent. Returns
 * the summary's address.
 */
export async function createClient(
  page: Page,
  client: { name: string; email: string; language: Language },
  language: Language,
): Promise<string> {
  const main = page.getByRole('main');
  await main.getByRole('button', { name: textIn(language, 'clients.create') }).click();
  const form = main.getByRole('form', { name: textIn(language, 'createClient.heading') });
  await form.getByLabel(textIn(language, 'createClient.name'), { exact: true }).fill(client.name);
  await form.getByLabel(textIn(language, 'createClient.email'), { exact: true }).fill(client.email);
  await form.getByRole('radio', { name: textIn(language, `languages.${client.language}`) }).check();
  await form.getByRole('button', { name: textIn(language, 'createClient.submit') }).click();
  await expect(page).toHaveURL(/^[^#?]*\/clients\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(client.name);
  await expect(main.getByRole('status')).toHaveText(textIn(language, 'clientSummary.created'));
  return new URL(page.url()).pathname;
}

/** Gives the current code on the second screen, which the page shows in `language`. */
export async function giveCode(page: Page, language: Language): Promise<void> {
  await page.getByLabel(textIn(language, 'secondStep.code'), { exact: true }).fill(currentCode());
  await page.getByRole('button', { name: textIn(language, 'secondStep.submit') }).click();
}

/**
 * The code to scan on the setup screen is really drawn: its canvas holds dark and light points,
 * where a canvas nothing drew on holds only transparent ones.
 */
export async function expectScanCodeDrawn(page: Page, language: Language): Promise<void> {
  const canvas = page.getByRole('img', { name: textIn(language, 'setup.scanLabel') });
  await expect(canvas).toBeVisible();
  await expect
    .poll(() =>
      canvas.evaluate((element) => {
        const drawing = element as HTMLCanvasElement;
        const points = drawing
          .getContext('2d')
          ?.getImageData(0, 0, drawing.width, drawing.height).data;
        let dark = 0;
        let light = 0;
        for (let at = 0; points !== undefined && at < points.length; at += 4) {
          if (points[at + 3] === 255) {
            if ((points[at] ?? 0) < 128) {
              dark += 1;
            } else {
              light += 1;
            }
          }
        }
        return dark > 0 && light > 0;
      }),
    )
    .toBe(true);
}

/**
 * On the setup screen, which the page shows in `language`: sees that the code to scan is drawn,
 * reads the key the screen shows, gives the code an authenticator app holding it shows now, and
 * returns the recovery codes the screen then shows, as shown.
 */
export async function setUpSecondStep(page: Page, language: Language): Promise<string[]> {
  await expectScanCodeDrawn(page, language);
  const key = page.getByRole('figure', { name: textIn(language, 'setup.key') }).locator('code');
  const secret = ((await key.textContent()) ?? '').replaceAll(' ', '');
  await page
    .getByLabel(textIn(language, 'setup.code'), { exact: true })
    .fill(codeFor(secret, new Date()));
  await page.getByRole('button', { name: textIn(language, 'setup.submit') }).click();
  const codes = page
    .getByRole('list', { name: textIn(language, 'setup.codesHeading') })
    .getByRole('listitem');
  await expect(codes).toHaveCount(10);
  return codes.allInnerTexts();
}

/** Ten recovery codes, each of 16 characters of base32 shown in groups of four, all different. */
export function expectTenRecoveryCodes(codes: readonly string[]): void {
  expect(codes).toHaveLength(10);
  expect(new Set(codes).size).toBe(10);
  for (const code of codes) {
    expect(code).toMatch(/^[A-Z2-7]{4} [A-Z2-7]{4} [A-Z2-7]{4} [A-Z2-7]{4}$/);
  }
}

/** One email the server wrote to its outbox: the request, and the subject and text built from it. */
export type OutboxEmail = Awaited<ReturnType<typeof readOutbox>>[number];

/** The newest email in the server's outbox for `address`, if one is there yet. */
async function newestInOutbox(address: string): Promise<OutboxEmail | undefined> {
  let emails: OutboxEmail[];
  try {
    emails = await readOutbox(E2E_OUTBOX);
  } catch (error) {
    // A line the server is writing at this moment does not parse yet: it is read on the next try.
    if (error instanceof SyntaxError) {
      return undefined;
    }
    throw error;
  }
  return emails.filter((email) => email.to === address).at(-1);
}

/**
 * The newest email the server wrote for `address`, read again until one is there; the test fails,
 * naming the address, when none came within 10 seconds.
 */
export async function newestEmailTo(address: string): Promise<OutboxEmail> {
  let newest: OutboxEmail | undefined;
  await expect
    .poll(
      async () => {
        newest = await newestInOutbox(address);
        return newest !== undefined;
      },
      { message: `an email to ${address} in the outbox`, timeout: 10_000 },
    )
    .toBe(true);
  if (newest === undefined) {
    throw new Error(`No email to ${address} reached the outbox.`);
  }
  return newest;
}

// One YouTube video, and the address of its privacy-enhanced player, in the form
// `https://www.youtube-nocookie.com/embed/<id>` that `docs/references/video-embeds.md` gives.
export const VIDEO_ID = 'aqz-KE-bpKQ';
const PLAYER_HOST = 'https://www.youtube-nocookie.com';
export const PLAYER_ADDRESS = `${PLAYER_HOST}/embed/${VIDEO_ID}`;

/**
 * Answers a request for `address` on `page` with an empty page, so that nothing reaches its host.
 * The route covers the address's whole origin: a request for any other address there is refused,
 * and a second call for an address on the same origin shadows the first, whose address is then
 * refused too. Returns the requests for `address`, which grows as they come.
 *
 * The tests answer the player's address this way; its form, `https://www.youtube-nocookie.com/
 * embed/<id>`, is from `docs/references/video-embeds.md`. The answer itself — status 200,
 * `text/html`, an empty body — has none: no source — implementation-derived. It gives the frame a
 * document to load, and imitates nothing of YouTube's own answer.
 */
export async function answerWithEmptyPage(page: Page, address: string): Promise<Request[]> {
  const answered: Request[] = [];
  await page.route(`${new URL(address).origin}/**`, async (route) => {
    if (route.request().url() !== address) {
      await route.abort();
      return;
    }
    answered.push(route.request());
    await route.fulfill({ status: 200, contentType: 'text/html', body: '' });
  });
  return answered;
}

type ViolationReport = (directive: string, blocked: string) => void;

/** A console error: its text, and the address the browser gives as where it arose. */
type ConsoleError = { line: string; address: string };

/** A console error a test named: the text's pattern, and the request's address when it gave one. */
type ExpectedError = { line: RegExp; address: string | undefined };

export const test = base.extend<Fixtures, WorkerFixtures>({
  browserTestDatabase: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's needs from this pattern.
    async ({}, use) => {
      useBrowserTestDatabase();
      try {
        await use(undefined);
      } finally {
        await closeWorkerConnections();
      }
    },
    { scope: 'worker', auto: true },
  ],

  pageWatch: [
    async ({ page, baseURL }, use) => {
      if (baseURL === undefined) {
        throw new Error('The browser tests need a baseURL: the address of the app.');
      }
      const appHost = new URL(baseURL).host;
      const sessionAddress = new URL(SESSION_PATH, baseURL).href;
      const otherHosts: string[] = [];
      const answeredHosts = new Set<string>();
      const consoleErrors: ConsoleError[] = [];
      const pageErrors: string[] = [];
      const violations: string[] = [];
      const expected: ExpectedError[] = [];
      const isExpected = (found: ConsoleError, { line, address }: ExpectedError): boolean =>
        line.test(found.line) && (address === undefined || found.address === address);

      page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.protocol !== 'data:' && url.host !== appHost) {
          otherHosts.push(url.origin);
        }
      });
      page.on('console', (message) => {
        if (message.type() !== 'error') {
          return;
        }
        const line = message.text();
        // The browser gives the address of the request a network line is about as its location.
        if (message.location().url === sessionAddress && UNAUTHORISED_LINE.test(line)) {
          return;
        }
        consoleErrors.push({ line, address: message.location().url });
      });
      page.on('pageerror', (error) => {
        pageErrors.push(error.name);
      });
      await page.exposeFunction('reportViolation', (directive: string, blocked: string) => {
        violations.push(`${directive} (${blocked})`);
      });
      await page.addInitScript(() => {
        const report = (window as unknown as { reportViolation: ViolationReport }).reportViolation;
        document.addEventListener('securitypolicyviolation', (event) => {
          void report(event.violatedDirective, event.blockedURI);
        });
      });

      const problems = (): string[] => [
        ...otherHosts
          .filter((host) => !answeredHosts.has(host))
          .map((host) => `a request to another host than the app's own: ${host}`),
        ...consoleErrors
          .filter((found) => !expected.some((named) => isExpected(found, named)))
          .map(({ line }) => `a console error the test did not expect: ${line}`),
        ...pageErrors.map((name) => `an error nothing on the page caught: ${name}`),
        ...violations.map((violation) => `a content security policy violation: ${violation}`),
      ];

      await use({
        expectConsoleError: (line, path) => {
          expected.push({
            line,
            address: path === undefined ? undefined : new URL(path, baseURL).href,
          });
        },
        answerWithEmptyPage: (address) => {
          answeredHosts.add(new URL(address).origin);
          return answerWithEmptyPage(page, address);
        },
        problems,
      });

      const missing = expected
        .filter((named) => !consoleErrors.some((found) => isExpected(found, named)))
        .map(({ line }) => `an expected console error that did not appear: ${line}`);
      const unasked = [...answeredHosts]
        .filter((host) => !otherHosts.includes(host))
        .map((host) => `a host the test answers itself that received no request: ${host}`);
      const found = [...problems(), ...missing, ...unasked];
      if (found.length > 0) {
        throw new Error(`The page watch found:\n${found.join('\n')}`);
      }
    },
    { auto: true },
  ],

  language: async ({ locale }, use) => {
    const language = locale === undefined ? undefined : projectLanguages[locale];
    if (language === undefined) {
      throw new Error(`No language is expected for the browser locale ${locale}.`);
    }
    await use(language);
  },

  text: async ({ language }, use) => {
    await use((key) => textIn(language, key));
  },
});
