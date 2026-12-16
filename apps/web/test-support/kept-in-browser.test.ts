import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { keptInBrowser } from './kept-in-browser.ts';

const secret = 'a-secret-no-page-may-keep';
const nowhere = createMemoryRouter([{ path: '*', element: null }], { initialEntries: ['/page'] });

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // biome-ignore lint/suspicious/noDocumentCookie: the test removes the cookie it wrote, the way a page would have written it.
  document.cookie = 'kept=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  window.history.replaceState(null, '', '/');
});

// The control for every test that says a secret is kept nowhere: the text must hold a secret
// wherever a page could have put one.
describe('keptInBrowser', () => {
  it('holds nothing of the secret when nothing kept it', () => {
    expect(keptInBrowser(nowhere)).not.toContain(secret);
  });

  it.each<[string, () => void]>([
    ['a value in local storage', () => localStorage.setItem('k', secret)],
    ['a key in local storage', () => localStorage.setItem(secret, 'v')],
    ['a value in session storage', () => sessionStorage.setItem('k', secret)],
    ['a key in session storage', () => sessionStorage.setItem(secret, 'v')],
    [
      'a cookie',
      () => {
        // biome-ignore lint/suspicious/noDocumentCookie: the test writes a cookie the way a page would.
        document.cookie = `kept=${secret}`;
      },
    ],
    ['the state of the history entry', () => window.history.replaceState({ secret }, '')],
    [
      'the fragment of the page’s address',
      () => window.history.replaceState(null, '', `#${secret}`),
    ],
    [
      'the query of the page’s address',
      () => window.history.replaceState(null, '', `?t=${secret}`),
    ],
  ])('holds a secret kept in %s', (_where, keep) => {
    keep();

    expect(keptInBrowser(nowhere)).toContain(secret);
  });

  it.each([
    ['fragment', `/page#${secret}`],
    ['query', `/page?t=${secret}`],
  ])('holds a secret in the %s of the router’s location', (_where, address) => {
    const router = createMemoryRouter([{ path: '*', element: null }], {
      initialEntries: [address],
    });

    expect(keptInBrowser(router)).toContain(secret);
  });

  it('holds a secret in the state of the router’s location', () => {
    const router = createMemoryRouter([{ path: '*', element: null }], {
      initialEntries: [{ pathname: '/page', state: { secret } }],
    });

    expect(keptInBrowser(router)).toContain(secret);
  });
});
