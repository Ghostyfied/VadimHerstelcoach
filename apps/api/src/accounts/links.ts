import { isTokenText } from '../access/tokens.ts';

/** The pages of the web app that open a link from an email. */
export const linkPages = ['invitation', 'reset-password', 'setup-link'] as const;

export type LinkPage = (typeof linkPages)[number];

/** Whether `base` is an address of the scheme, host and port alone, on http or https. */
function isBareOrigin(base: string): boolean {
  const url = URL.parse(base);
  return url !== null && /^https?:$/.test(url.protocol) && url.origin === base;
}

/**
 * The address of a link: the configured public base, a page from the fixed list, and the token
 * after `#`, so that the token is in no request the browser sends and in no server's log.
 */
export function linkTo(publicBaseUrl: string, page: LinkPage, token: string): string {
  if (!isBareOrigin(publicBaseUrl)) {
    throw new Error('Not a public base address.');
  }
  if (!(linkPages as readonly string[]).includes(page)) {
    throw new Error('Not a page a link may open.');
  }
  if (!isTokenText(token)) {
    throw new Error('Not a token.');
  }
  return `${publicBaseUrl}/${page}#${token}`;
}
