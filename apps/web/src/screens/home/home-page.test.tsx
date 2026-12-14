import { createTranslator, type Language, type MeResponse } from '@herstelcoach/shared';
import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clientListAnswer,
  fakeApi,
  meAnswer,
  sessionAnswer,
} from '../../../test-support/fake-api.ts';
import { renderApp } from '../../../test-support/render-app.tsx';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the signed-in page, a client’s until the client home screen replaces it', () => {
  it('is not shown to a practitioner, who is sent on to the client list', async () => {
    const me: MeResponse = {
      id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
      name: 'Sam Proef',
      role: 'practitioner',
      isOwner: false,
      language: 'en',
    };
    fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(me), clientListAnswer({ clients: [] }));
    const { router } = renderApp('/', { preferred: 'en' });
    const t = createTranslator('en').t;

    const main = await screen.findByRole('main');
    expect(
      await within(main).findByRole('heading', { level: 1, name: t('clients.heading') }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe('/clients');
    expect(within(main).queryByText(t('home.greeting', { name: 'Sam Proef' }))).toBeNull();
  });

  it.each([
    ['nl', 'en'],
    ['en', 'nl'],
  ] as const)(
    'greets the person by name in the account’s language %s, for a browser preferring %s',
    async (language: Language, preferred: Language) => {
      const me: MeResponse = {
        id: '3c5e0a7d-2b1f-4e8a-9d6c-7f0b1a2c3d4e',
        name: 'Sam Proef',
        role: 'client',
        isOwner: false,
        language,
      };
      fakeApi(sessionAnswer({ kind: 'full' }), meAnswer(me));
      const { router } = renderApp('/', { preferred });
      const t = createTranslator(language).t;

      const main = await screen.findByRole('main');
      expect(
        await within(main).findByRole('heading', {
          level: 1,
          name: t('home.greeting', { name: 'Sam Proef' }),
        }),
      ).toBeVisible();
      expect(t('home.greeting', { name: 'Sam Proef' })).toContain('Sam Proef');
      expect(router.state.location.pathname).toBe('/');
    },
  );
});
