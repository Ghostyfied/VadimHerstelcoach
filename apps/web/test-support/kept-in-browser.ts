/** A router as the tests hold it: only where it is now. */
interface RouterNow {
  state: { location: unknown };
}

function entriesOf(storage: Storage): Array<[string, string | null]> {
  return Array.from({ length: storage.length }, (_, index) => {
    const key = storage.key(index) ?? '';
    return [key, storage.getItem(key)];
  });
}

/**
 * Everything a page could have kept in the browser outside its own memory, as one text: both
 * storages by key and value, the cookies, the state of the browser's history entry, the page's
 * address, and the router's location with its query, fragment and state. A test asserts that a
 * secret is nowhere in it.
 */
export function keptInBrowser(router: RouterNow): string {
  return JSON.stringify({
    localStorage: entriesOf(localStorage),
    sessionStorage: entriesOf(sessionStorage),
    cookies: document.cookie,
    historyState: window.history.state,
    address: window.location.href,
    location: router.state.location,
  });
}
