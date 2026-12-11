import { describe, expect, it } from 'vitest';
import { newToken } from '../access/tokens.ts';
import { type LinkPage, linkPages, linkTo } from './links.ts';

const base = 'https://app.herstelcoach.test';
const token = newToken();

describe('linkTo', () => {
  it.each(linkPages)('builds the base, a slash, the page %s, a # and the token', (page) => {
    expect(linkTo(base, page, token)).toBe(`${base}/${page}#${token}`);
  });

  it('takes the three pages of the links a service makes, and no other', () => {
    expect(linkPages).toEqual(['invitation', 'reset-password', 'setup-link']);
  });

  it('puts the token after the # alone, so that it is no part of the address a request sends', () => {
    const link = new URL(linkTo(base, 'invitation', token));

    expect(link.origin).toBe(base);
    expect(link.pathname).toBe('/invitation');
    expect(link.search).toBe('');
    expect(link.hash).toBe(`#${token}`);
    expect(link.href.slice(0, link.href.indexOf('#'))).not.toContain(token);
  });

  it('takes a base on plain http, as a developer machine has', () => {
    expect(linkTo('http://localhost:5173', 'setup-link', token)).toBe(
      `http://localhost:5173/setup-link#${token}`,
    );
  });

  it.each([
    ['a page not on the list', 'sign-in'],
    ['a page with a path of its own', 'invitation/extra'],
    ['a page that leaves the site', '//elsewhere.test/invitation'],
    ['an empty page', ''],
  ])('refuses %s', (_kind, page) => {
    expect(() => linkTo(base, page as LinkPage, token)).toThrow('Not a page a link may open.');
  });

  it.each([
    ['a token a character short', token.slice(1)],
    ['a token a character long', `${token}A`],
    ['a token with a character outside base64url', `${token.slice(1)}+`],
    ['a token with a #', `${token.slice(1)}#`],
    ['an empty token', ''],
  ])('refuses %s', (_kind, value) => {
    expect(() => linkTo(base, 'invitation', value)).toThrow('Not a token.');
  });

  it.each([
    ['a base with a path', `${base}/app`],
    ['a base with a trailing slash', `${base}/`],
    ['a base with a query', `${base}?next=1`],
    ['a base with a fragment', `${base}#x`],
    ['a base that is no address', 'app.herstelcoach.test'],
    ['a base of another scheme', 'javascript://app.herstelcoach.test'],
  ])('refuses %s', (_kind, value) => {
    expect(() => linkTo(value, 'invitation', token)).toThrow('Not a public base address.');
  });
});
