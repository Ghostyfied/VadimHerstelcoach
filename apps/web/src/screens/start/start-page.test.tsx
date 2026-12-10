import { createTranslator, errorCodes, type Language } from '@herstelcoach/shared';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  errorAnswer,
  fakeApi,
  healthAnswer,
  malformedAnswer,
  noAnswer,
  pendingAnswer,
} from '../../../test-support/fake-api.ts';
import { LanguageProvider } from '../../language/language-provider.tsx';
import { routes } from '../../router.tsx';

const leakedMessage = 'A developer message that must never reach the screen';

function renderStartPage(language: Language = 'nl') {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue([language]);
  const router = createMemoryRouter(routes, { initialEntries: ['/'] });
  render(
    <LanguageProvider>
      <RouterProvider router={router} />
    </LanguageProvider>,
  );
  return createTranslator(language).t;
}

/** The page's heading, its result and its button, each found inside the layout's main region. */
async function startPageIn(t: ReturnType<typeof createTranslator>['t']) {
  const main = await screen.findByRole('main');
  const button = await within(main).findByRole('button', { name: t('start.checkAgain') });
  expect(within(main).getByRole('heading', { level: 1, name: t('start.heading') })).toBeVisible();
  return { main, button };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the start page', () => {
  it.each(['nl', 'en'] as const)(
    'asks for the health check and shows "reachable" for a 200 that says so, in %s',
    async (language) => {
      const fake = fakeApi(healthAnswer(200, { database: 'reachable' }));
      const t = renderStartPage(language);

      const { main } = await startPageIn(t);

      expect(within(main).getByText(t('start.reachable'))).toBeVisible();
      expect(within(main).queryByText(t('start.notReachable'))).toBeNull();
      expect(fake).toHaveBeenCalledTimes(1);
      expect(fake.mock.calls[0]?.[0]).toBe('/api/health');
    },
  );

  it.each(['nl', 'en'] as const)(
    'shows "not reachable" for a 503 with the health body, in %s',
    async (language) => {
      fakeApi(healthAnswer(503, { database: 'unreachable' }));
      const t = renderStartPage(language);

      const { main } = await startPageIn(t);

      expect(within(main).getByText(t('start.notReachable'))).toBeVisible();
      expect(within(main).queryByText(t('start.reachable'))).toBeNull();
      expect(within(main).queryByRole('alert')).toBeNull();
    },
  );

  it('shows "not reachable", and keeps the page in place, when the request fails', async () => {
    fakeApi(noAnswer);
    const t = renderStartPage();

    const { main, button } = await startPageIn(t);

    expect(within(main).getByText(t('start.notReachable'))).toBeVisible();
    expect(button).toBeVisible();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(within(main).queryByRole('alert')).toBeNull();
  });

  it.each(errorCodes)(
    'shows the error notice for %s, never the envelope’s message, and keeps the page in place',
    async (code) => {
      fakeApi(errorAnswer(500, { error: { code, message: leakedMessage } }));
      const t = renderStartPage();

      const { main, button } = await startPageIn(t);

      expect(within(main).getByRole('alert')).toHaveTextContent(t(`errors.${code}`));
      expect(screen.queryByText(leakedMessage, { exact: false })).toBeNull();
      expect(within(main).queryByText(t('start.reachable'))).toBeNull();
      expect(within(main).queryByText(t('start.notReachable'))).toBeNull();
      expect(button).toBeVisible();
    },
  );

  // Deliberately malformed: a proxy's error page, which the API never sends.
  it('shows the error notice for unexpected when the answer is not the API’s', async () => {
    fakeApi(malformedAnswer(502, '<html>Bad gateway</html>', 'text/html'));
    const t = renderStartPage();

    const { main } = await startPageIn(t);

    expect(within(main).getByRole('alert')).toHaveTextContent(t('errors.unexpected'));
  });

  it('shows the heading and that it is checking while the first answer is awaited', async () => {
    fakeApi(pendingAnswer);
    const t = renderStartPage();

    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1, name: t('start.heading') })).toBeVisible();
    expect(within(main).getByText(t('start.checking'))).toBeVisible();
    expect(screen.getByRole('banner')).toBeInTheDocument();
  });

  it.each([
    ['a 503', healthAnswer(503, { database: 'unreachable' })],
    ['a failed request', noAnswer],
  ])('shows the result of a new request after "check again", following %s', async (_, first) => {
    const user = userEvent.setup();
    const fake = fakeApi(first, healthAnswer(200, { database: 'reachable' }));
    const t = renderStartPage();
    const { main, button } = await startPageIn(t);
    expect(within(main).getByText(t('start.notReachable'))).toBeVisible();

    await user.click(button);

    expect(await within(main).findByText(t('start.reachable'))).toBeVisible();
    expect(within(main).queryByText(t('start.notReachable'))).toBeNull();
    expect(fake).toHaveBeenCalledTimes(2);
    expect(fake.mock.calls[1]?.[0]).toBe('/api/health');
  });

  it('replaces an error notice with the new result after "check again"', async () => {
    const user = userEvent.setup();
    fakeApi(
      errorAnswer(500, { error: { code: 'unexpected', message: leakedMessage } }),
      healthAnswer(503, { database: 'unreachable' }),
    );
    const t = renderStartPage();
    const { main, button } = await startPageIn(t);
    expect(within(main).getByRole('alert')).toBeVisible();

    await user.click(button);

    expect(await within(main).findByText(t('start.notReachable'))).toBeVisible();
    expect(within(main).queryByRole('alert')).toBeNull();
  });
});
