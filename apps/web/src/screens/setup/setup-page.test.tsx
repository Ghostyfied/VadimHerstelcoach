import type { ErrorCode, Language, MeResponse } from '@herstelcoach/shared';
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
  pendingAnswer,
  requestsTo,
  sessionAnswer,
  setupConfirmAnswer,
  setupStartAnswer,
  signedOutAnswer,
} from '../../../test-support/fake-api.ts';
import { keptInBrowser } from '../../../test-support/kept-in-browser.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

// A stand-in for `toCanvas` of the `qrcode` library (1.5.4), in the form its type declarations
// (`@types/qrcode` 1.5.6) give for a canvas, a text and options: it draws on the canvas and
// resolves with nothing. jsdom has no canvas to draw on, so the stand-in records the call alone;
// the browser tests draw the real one.
const drawCode = vi.hoisted(() =>
  vi.fn<(canvas: HTMLCanvasElement, text: string, options?: object) => Promise<void>>(),
);
vi.mock('qrcode', () => ({ toCanvas: drawCode }));

const uri =
  'otpauth://totp/Herstelcoach:sam%40example.test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Herstelcoach';
const key = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const keyInFours = 'GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ';
// Ten codes as the server answers them: 16 characters of base32 each, without separators.
const recoveryCodes = [
  'ABCDEFGHIJKLMNOP',
  'QRSTUVWXYZ234567',
  'BCDEFGHIJKLMNOPQ',
  'RSTUVWXYZ234567A',
  'CDEFGHIJKLMNOPQR',
  'STUVWXYZ234567AB',
  'DEFGHIJKLMNOPQRS',
  'TUVWXYZ234567ABC',
  'EFGHIJKLMNOPQRST',
  'UVWXYZ234567ABCD',
];
const leakedMessage = 'A developer message that must never reach the screen';
const practitioner: MeResponse = {
  id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
  name: 'Sam Proef',
  role: 'practitioner',
  isOwner: false,
  language: 'nl',
};

const started = setupStartAnswer({ uri, key });

/** The setup screen for a person holding a setup session, before the key has come. */
async function setupScreen({
  preferred = 'nl',
  start = started,
  answers = [],
}: {
  preferred?: Language;
  start?: Answer;
  answers?: Answer[];
} = {}) {
  const fake = fakeApi(sessionAnswer({ kind: 'setup' }), start, ...answers);
  const rendered = renderApp('/setup', { preferred });
  const main = await screen.findByRole('main');
  return { ...rendered, fake, main };
}

/** The setup screen once it shows the code to scan, the key and the field for a code. */
async function scanStep(options: Parameters<typeof setupScreen>[0] = {}) {
  const page = await setupScreen(options);
  const submit = await within(page.main).findByRole('button', { name: page.t('setup.submit') });
  // The code is drawn in an effect, which may run after the button is found.
  await waitFor(() => expect(drawCode).toHaveBeenCalled());
  return {
    ...page,
    submit,
    codeField: within(page.main).getByLabelText(page.t('setup.code')),
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  drawCode.mockReset();
  drawCode.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the setup screen', () => {
  it.each(['nl', 'en'] as const)(
    'asks for a key once it is shown, draws the address to scan and shows the key in groups of four, in %s',
    async (preferred) => {
      const page = await scanStep({ preferred });

      expect(
        within(page.main).getByRole('heading', { level: 1, name: page.t('setup.heading') }),
      ).toBeVisible();
      expect(within(page.main).getByText(page.t('setup.scanHelp'))).toBeVisible();
      expect(within(page.main).getByText(page.t('setup.reloadHelp'))).toBeVisible();
      const drawing = within(page.main).getByRole('img', { name: page.t('setup.scanLabel') });
      expect(drawCode).toHaveBeenCalledTimes(1);
      expect(drawCode.mock.calls[0]?.[0]).toBe(drawing);
      expect(drawCode.mock.calls[0]?.[1]).toBe(uri);
      expect(
        within(page.main).getByRole('figure', { name: page.t('setup.key') }),
      ).toHaveTextContent(keyInFours);
      expect(page.codeField).toHaveAttribute('autocomplete', 'one-time-code');
      expect(page.codeField).toHaveAttribute('inputmode', 'numeric');
      expect(requestsTo(page.fake)).toEqual([
        { method: 'GET', path: '/api/auth/session', body: undefined },
        { method: 'POST', path: '/api/auth/setup/start', body: undefined },
      ]);
    },
  );

  // In development React runs a mounting component's effects twice; the built app never does.
  // A second request would put a new key in place of the one the screen shows.
  it('asks for a key once where React runs effects twice, and shows the key that was answered', async () => {
    const fake = fakeApi(
      sessionAnswer({ kind: 'setup' }),
      sessionAnswer({ kind: 'setup' }),
      started,
      setupStartAnswer({ uri, key: 'ANOTHERKEYANOTHERKEYANOTHERKEY22' }),
    );
    const { t } = renderApp('/setup', { strict: true });
    const main = await screen.findByRole('main');

    expect(await within(main).findByRole('figure', { name: t('setup.key') })).toHaveTextContent(
      keyInFours,
    );
    expect(requestsTo(fake).filter(({ path }) => path === '/api/auth/setup/start')).toHaveLength(1);
  });

  it('asks for a key only once while the person types, since each key replaces the one before', async () => {
    const user = userEvent.setup();
    const page = await scanStep();

    await user.type(page.codeField, '123456');

    expect(page.fake).toHaveBeenCalledTimes(2);
    expect(drawCode).toHaveBeenCalledTimes(1);
  });

  it('shows that the key is being made, and no field, while the answer is awaited', async () => {
    const page = await setupScreen({ start: pendingAnswer });

    expect(await within(page.main).findByText(page.t('setup.starting'))).toBeVisible();
    expect(within(page.main).queryByLabelText(page.t('setup.code'))).toBeNull();
  });

  it('confirms the code as typed and then shows the ten recovery codes in groups of four, leaving the session as it is held', async () => {
    const user = userEvent.setup();
    const page = await scanStep({ answers: [setupConfirmAnswer({ recoveryCodes })] });

    await user.type(page.codeField, '123 456');
    await user.click(page.submit);

    const list = await within(page.main).findByRole('list', { name: page.t('setup.codesHeading') });
    const shown = within(list)
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(shown).toEqual(
      recoveryCodes.map(
        (code) => `${code.slice(0, 4)} ${code.slice(4, 8)} ${code.slice(8, 12)} ${code.slice(12)}`,
      ),
    );
    expect(within(page.main).getByText(page.t('setup.codesHelp'))).toBeVisible();
    expect(within(page.main).queryByLabelText(page.t('setup.code'))).toBeNull();
    expect(within(page.main).queryByRole('figure', { name: page.t('setup.key') })).toBeNull();
    expect(within(page.main).queryByRole('button', { name: page.t('setup.cancel') })).toBeNull();
    expect(requestsTo(page.fake)[2]).toEqual({
      method: 'POST',
      path: '/api/auth/setup/confirm',
      body: { code: '123 456' },
    });
    // The session is asked for only once the person has saved the codes, or the guard moves them.
    expect(page.fake).toHaveBeenCalledTimes(3);
    expect(page.router.state.location.pathname).toBe('/setup');
  });

  it('asks for the session once the codes are saved, after which the guard sends the practitioner on to the client list', async () => {
    const user = userEvent.setup();
    const page = await scanStep({
      answers: [
        setupConfirmAnswer({ recoveryCodes }),
        sessionAnswer({ kind: 'full' }),
        meAnswer(practitioner),
        clientListAnswer({ clients: [] }),
      ],
    });
    await user.type(page.codeField, '123456');
    await user.click(page.submit);

    await user.click(await within(page.main).findByRole('button', { name: page.t('setup.saved') }));

    // The client list sends its request a moment after the address changes: both are waited for.
    await waitFor(() => {
      expect(page.router.state.location.pathname).toBe('/clients');
      expect(requestsTo(page.fake).slice(3)).toEqual([
        { method: 'GET', path: '/api/auth/session', body: undefined },
        { method: 'GET', path: '/api/me', body: undefined },
        { method: 'GET', path: '/api/clients', body: undefined },
      ]);
    });
  });

  it('keeps the key, the codes and the address to scan nowhere in the browser', async () => {
    const user = userEvent.setup();
    const page = await scanStep({ answers: [setupConfirmAnswer({ recoveryCodes })] });
    await user.type(page.codeField, '123456');
    await user.click(page.submit);
    await within(page.main).findByRole('button', { name: page.t('setup.saved') });

    // As the server answered them and as the screen shows them, in groups of four.
    const inFours = (secret: string) => secret.replace(/(.{4})(?=.)/g, '$1 ');
    const kept = keptInBrowser(page.router);
    for (const secret of [key, uri, ...recoveryCodes]) {
      expect(kept).not.toContain(secret);
      expect(kept).not.toContain(inFours(secret));
    }
    expect(inFours(key)).toBe(keyInFours);
  });

  it.each(['code_not_accepted', 'invalid_input', 'unexpected'] satisfies ErrorCode[])(
    'shows the text for %s, never the envelope’s message, keeps the code and lets it be sent again',
    async (code) => {
      const user = userEvent.setup();
      const page = await scanStep({
        preferred: 'en',
        answers: [errorOf(code, leakedMessage), pendingAnswer],
      });
      await user.type(page.codeField, '654321');
      await user.click(page.submit);

      expect(await within(page.main).findByRole('alert')).toHaveTextContent(
        page.t(`errors.${code}`),
      );
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(page.codeField).toHaveValue('654321');
      expect(
        within(page.main).getByRole('figure', { name: page.t('setup.key') }),
      ).toHaveTextContent(keyInFours);

      await user.click(page.submit);
      await waitFor(() => expect(page.fake).toHaveBeenCalledTimes(4));
      expect(requestsTo(page.fake)[3]).toEqual(requestsTo(page.fake)[2]);
      // The setup session stays usable: nothing asks for the session again.
      expect(
        requestsTo(page.fake)
          .slice(1)
          .map(({ path }) => path),
      ).not.toContain('/api/auth/session');
    },
  );

  it('shows the text for unreachable when no answer came to the code, and keeps it', async () => {
    const user = userEvent.setup();
    const page = await scanStep({ answers: [noAnswer] });
    await user.type(page.codeField, '654321');
    await user.click(page.submit);

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.unreachable'),
    );
    expect(page.codeField).toHaveValue('654321');
  });

  it('sends one request for a second press while the first is awaited', async () => {
    const user = userEvent.setup();
    const page = await scanStep({ answers: [pendingAnswer] });
    await user.type(page.codeField, '654321');
    await user.click(page.submit);

    await user.click(page.submit);

    expect(page.fake).toHaveBeenCalledTimes(3);
  });

  it('asks for the session again when the setup session is over at the code, and the guard sends the person to sign in', async () => {
    const user = userEvent.setup();
    const page = await scanStep({ answers: [errorOf('not_signed_in'), signedOutAnswer] });
    await user.type(page.codeField, '654321');

    await user.click(page.submit);

    await waitFor(() => expect(page.router.state.location.pathname).toBe('/sign-in'));
    expect(requestsTo(page.fake)[3]?.path).toBe('/api/auth/session');
  });

  it('asks for the session again when the setup session is over before a key came', async () => {
    const page = await setupScreen({
      start: errorOf('not_signed_in'),
      answers: [signedOutAnswer],
    });

    await waitFor(() => expect(page.router.state.location.pathname).toBe('/sign-in'));
    expect(requestsTo(page.fake)[2]?.path).toBe('/api/auth/session');
  });

  it.each([
    ['no answer came', noAnswer, 'unreachable'],
    ['the server failed', errorOf('unexpected'), 'unexpected'],
  ] as const)(
    'shows the text and "try again" when %s to the request for a key, and asks again on a press',
    async (_, failure, code) => {
      const user = userEvent.setup();
      const page = await setupScreen({ start: failure, answers: [started] });

      expect(await within(page.main).findByRole('alert')).toHaveTextContent(
        page.t(`errors.${code}`),
      );
      expect(within(page.main).queryByLabelText(page.t('setup.code'))).toBeNull();
      await user.click(within(page.main).getByRole('button', { name: page.t('setup.retry') }));

      expect(
        await within(page.main).findByRole('figure', { name: page.t('setup.key') }),
      ).toHaveTextContent(keyInFours);
      expect(requestsTo(page.fake)[2]).toEqual({
        method: 'POST',
        path: '/api/auth/setup/start',
        body: undefined,
      });
    },
  );

  it('still shows the key to type in when the code to scan cannot be drawn', async () => {
    drawCode.mockRejectedValue(new Error('The stand-in cannot draw'));
    const page = await scanStep();

    expect(await within(page.main).findByText(page.t('setup.scanFailed'))).toBeVisible();
    expect(within(page.main).getByRole('figure', { name: page.t('setup.key') })).toHaveTextContent(
      keyInFours,
    );
    expect(page.codeField).toBeVisible();
  });

  it('signs out on "cancel" before a key came, and the guard sends the person to sign in', async () => {
    const user = userEvent.setup();
    const page = await setupScreen({
      start: pendingAnswer,
      answers: [noContentAnswer(204), signedOutAnswer],
    });

    await user.click(
      await within(page.main).findByRole('button', { name: page.t('setup.cancel') }),
    );

    await waitFor(() => expect(page.router.state.location.pathname).toBe('/sign-in'));
    expect(requestsTo(page.fake).slice(2)).toEqual([
      { method: 'POST', path: '/api/auth/sign-out', body: undefined },
      { method: 'GET', path: '/api/auth/session', body: undefined },
    ]);
  });

  it('signs out on "cancel" with the key shown, and the guard sends the person to sign in', async () => {
    const user = userEvent.setup();
    const page = await scanStep({ answers: [noContentAnswer(204), signedOutAnswer] });

    await user.click(within(page.main).getByRole('button', { name: page.t('setup.cancel') }));

    await waitFor(() => expect(page.router.state.location.pathname).toBe('/sign-in'));
    expect(requestsTo(page.fake).slice(2)).toEqual([
      { method: 'POST', path: '/api/auth/sign-out', body: undefined },
      { method: 'GET', path: '/api/auth/session', body: undefined },
    ]);
  });

  it('shows the text when signing out failed, and stays', async () => {
    const user = userEvent.setup();
    const page = await scanStep({ answers: [errorOf('unexpected')] });

    await user.click(within(page.main).getByRole('button', { name: page.t('setup.cancel') }));

    expect(await within(page.main).findByRole('alert')).toHaveTextContent(
      page.t('errors.unexpected'),
    );
    expect(page.router.state.location.pathname).toBe('/setup');
  });

  it('sends a person without a setup session elsewhere, and asks for no key', async () => {
    const fake = fakeApi(signedOutAnswer);
    const { router } = renderApp('/setup');

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(requestsTo(fake).map(({ path }) => path)).toEqual(['/api/auth/session']);
  });
});
