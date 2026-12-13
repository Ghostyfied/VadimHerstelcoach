import { isTokenText } from '../access/tokens.ts';

/** The pages of the web app that open a link from an email. */
export type LinkPage = 'invitation' | 'reset-password' | 'setup-link';

/**
 * The address of a link: the configured public base, which the settings hold as a bare origin,
 * one of the pages, and the token after `#`, so that the token is in no request the browser
 * sends and in no server's log. Anything that is not a token's shape is refused, so that nothing
 * else can end up in the address.
 */
export function linkTo(publicBaseUrl: string, page: LinkPage, token: string): string {
  if (!isTokenText(token)) {
    throw new Error('Not a token.');
  }
  return `${publicBaseUrl}/${page}#${token}`;
}
