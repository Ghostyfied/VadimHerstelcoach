import type { Page } from '@playwright/test';
import { answerWithEmptyPage, expect, test } from './fixtures.ts';

/** Opens the sign-in screen, whose first request — the session — is answered 401. */
async function openSignIn(page: Page, text: (key: string) => string): Promise<void> {
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('signIn.heading'));
}

test.describe('the shared fixture', () => {
  test('lets the 401 of the session request pass, on load and on a second load', async ({
    page,
    pageWatch,
    text,
  }) => {
    await openSignIn(page, text);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('signIn.heading'));

    expect(pageWatch.problems()).toEqual([]);
  });

  test('lets a request pass to a host the test named and answers itself', async ({
    page,
    pageWatch,
    text,
  }) => {
    pageWatch.answersItself('http://elsewhere.test');
    await openSignIn(page, text);
    const answered = await answerWithEmptyPage(page, 'http://elsewhere.test/a-page');

    await page.goto('http://elsewhere.test/a-page');

    expect(answered.map((request) => request.url())).toEqual(['http://elsewhere.test/a-page']);
    expect(pageWatch.problems()).toEqual([]);
  });
});

// Each of these tests does one thing the shared fixture must refuse, waits until the fixture has
// seen exactly that, and only then says it expects to fail. A test that fails before, for any other
// reason, is not expected to fail and fails the run; one the fixture lets pass fails it too.
test.describe('the shared fixture fails a test', () => {
  test("in which a request goes to a host other than the app's own", async ({
    page,
    pageWatch,
    text,
  }) => {
    await openSignIn(page, text);
    // Answered by the browser itself, so nothing leaves this machine.
    await page.route('http://elsewhere.test/**', (route) => route.abort());

    await page.evaluate(() => {
      window.location.href = 'http://elsewhere.test/';
    });

    await expect
      .poll(() => pageWatch.problems())
      .toEqual(["a request to another host than the app's own: http://elsewhere.test"]);
    test.fail();
  });

  // The test names one host and answers both; the request to the other is still refused.
  test('in which a request goes to another host than the one it named', async ({
    page,
    pageWatch,
    text,
  }) => {
    pageWatch.answersItself('http://named.test');
    await openSignIn(page, text);
    await answerWithEmptyPage(page, 'http://named.test/');
    await answerWithEmptyPage(page, 'http://elsewhere.test/');

    await page.goto('http://named.test/');
    await page.goto('http://elsewhere.test/');

    expect(pageWatch.problems()).toEqual([
      "a request to another host than the app's own: http://elsewhere.test",
    ]);
    test.fail();
  });

  test('in which a host it named as answered by itself receives no request', async ({
    page,
    pageWatch,
    text,
  }) => {
    pageWatch.answersItself('http://elsewhere.test');
    await openSignIn(page, text);
    await answerWithEmptyPage(page, 'http://elsewhere.test/');

    expect(pageWatch.problems()).toEqual([]);
    test.fail();
  });

  test('in which the page reports an error on its console that the test did not name', async ({
    page,
    pageWatch,
    text,
  }) => {
    await openSignIn(page, text);

    await page.evaluate(() => {
      console.error('a console error no test expects');
    });

    await expect
      .poll(() => pageWatch.problems())
      .toEqual(['a console error the test did not expect: a console error no test expects']);
    test.fail();
  });

  test('in which a 401 comes from another address than the session request', async ({
    page,
    pageWatch,
    text,
  }) => {
    await openSignIn(page, text);

    await page.evaluate(async () => {
      await fetch('/api/me');
    });

    await expect
      .poll(() => pageWatch.problems())
      .toEqual([
        expect.stringMatching(
          /^a console error the test did not expect: Failed to load resource: the server responded with a status of 401\b/,
        ),
      ]);
    test.fail();
  });

  // The test names the 401 of the sign-in request; the one that comes is of another request. With
  // the address left out of the comparison, the fixture would take the one for the other.
  test('in which a 401 it expects of one request comes from another instead', async ({
    page,
    pageWatch,
    text,
  }) => {
    pageWatch.expectConsoleError(/the server responded with a status of 401/, '/api/auth/sign-in');
    await openSignIn(page, text);

    await page.evaluate(async () => {
      await fetch('/api/me');
    });

    await expect
      .poll(() => pageWatch.problems())
      .toEqual([
        expect.stringMatching(
          /^a console error the test did not expect: Failed to load resource: the server responded with a status of 401\b/,
        ),
      ]);
    test.fail();
  });

  test('in which an error nothing on the page catches is thrown', async ({
    page,
    pageWatch,
    text,
  }) => {
    await openSignIn(page, text);

    await page.evaluate(() => {
      setTimeout(() => {
        throw new RangeError('nothing catches this');
      });
    });

    await expect
      .poll(() => pageWatch.problems())
      .toEqual(['an error nothing on the page caught: RangeError']);
    test.fail();
  });

  test('in which a console error it names does not appear', async ({ page, pageWatch, text }) => {
    pageWatch.expectConsoleError(/a console error that never comes/);
    await openSignIn(page, text);

    expect(pageWatch.problems()).toEqual([]);
    test.fail();
  });

  test('in which the content security policy is violated, even with its console line expected', async ({
    page,
    pageWatch,
    text,
  }) => {
    pageWatch.expectConsoleError(/Content Security Policy/);
    await openSignIn(page, text);

    await page.evaluate(() => {
      const style = document.createElement('style');
      style.textContent = 'body { color: red; }';
      document.head.append(style);
    });

    await expect
      .poll(() => pageWatch.problems())
      .toEqual(['a content security policy violation: style-src-elem (inline)']);
    test.fail();
  });
});
