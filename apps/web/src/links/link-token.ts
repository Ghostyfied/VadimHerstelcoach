import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

/**
 * The token of the email link a page was opened from: the part of its address after `#`. It is
 * copied into the page's memory when the page first renders, and then removed from the address in
 * place of the browser's entry, so that it is not shown, not kept in the history and not sent on.
 * It is never stored. `null` when the address held none — after a reload, for one.
 *
 * What the page cannot reach: the browser may list the address it was opened with among the
 * addresses visited, fragment included; the link works once and ends by itself. And a second link
 * opened in a tab that already shows the page changes the fragment alone, so the first token stays
 * the page's.
 */
export function useLinkToken(): string | null {
  const location = useLocation();
  const navigate = useNavigate();
  // Read once, before anything else, and held for as long as the page is shown.
  const [token] = useState(() => (location.hash.length > 1 ? location.hash.slice(1) : null));

  useEffect(() => {
    if (location.hash !== '') {
      void navigate({ pathname: location.pathname, search: location.search }, { replace: true });
    }
  }, [location.hash, location.pathname, location.search, navigate]);

  return token;
}
