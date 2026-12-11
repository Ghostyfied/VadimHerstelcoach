import { describe, expect, it } from 'vitest';
import { newToken } from '../access/tokens.ts';
import { linkTo } from './links.ts';

const base = 'https://app.herstelcoach.test';
const token = newToken();

describe('linkTo', () => {
  it.each(['invitation', 'reset-password', 'setup-link'] as const)(
    'builds the base, a slash, the page %s, a # and the token',
    (page) => {
      expect(linkTo(base, page, token)).toBe(`${base}/${page}#${token}`);
    },
  );

  it('puts the token after the # alone, so that it is no part of the address a request sends', () => {
    const link = new URL(linkTo(base, 'invitation', token));

    expect(link.origin).toBe(base);
    expect(link.pathname).toBe('/invitation');
    expect(link.search).toBe('');
    expect(link.hash).toBe(`#${token}`);
    expect(link.href.slice(0, link.href.indexOf('#'))).not.toContain(token);
  });

  it.each([
    ['nothing', ''],
    ['a character short', token.slice(1)],
    ['a path and a query in place of a token', `${token.slice(0, 30)}/x?y=1&z=2#a`],
    ['a line break', `${token.slice(1)}\n`],
  ])('refuses a token that is %s, so that nothing else ends up in the address', (_kind, text) => {
    expect(() => linkTo(base, 'invitation', text)).toThrow('Not a token.');
  });
});
