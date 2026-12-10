import { expect, FAILED_REQUEST_LINE, test } from './fixtures.ts';

test.describe('the start page', () => {
  test('reports the server as reachable', async ({ page, text }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('start.heading'));
    await expect(page.getByText(text('start.reachable'))).toBeVisible();
  });

  test('reports the server as not reachable when its request fails, and recovers on "check again"', async ({
    page,
    pageWatch,
    text,
  }) => {
    pageWatch.expectConsoleError(FAILED_REQUEST_LINE);
    await page.route('/api/health', (route) => route.abort());

    await page.goto('/');
    await expect(page.getByText(text('start.notReachable'))).toBeVisible();
    await expect(page.getByText(text('start.reachable'))).toHaveCount(0);

    await page.unroute('/api/health');
    await page.getByRole('button', { name: text('start.checkAgain') }).click();

    await expect(page.getByText(text('start.reachable'))).toBeVisible();
    await expect(page.getByText(text('start.notReachable'))).toHaveCount(0);
  });

  test('is replaced by the not-found page for an unknown address', async ({ page, text }) => {
    await page.goto('/no-such-page');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('notFound.heading'));
    await page.getByRole('link', { name: text('notFound.toStart') }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByText(text('start.reachable'))).toBeVisible();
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
    await page.goto('/');
    await expect(page.getByText(text('start.reachable'))).toBeVisible();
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

  test('in which the page reports an error on its console that the test did not name', async ({
    page,
    pageWatch,
    text,
  }) => {
    await page.goto('/');
    await expect(page.getByText(text('start.reachable'))).toBeVisible();

    await page.evaluate(() => {
      console.error('a console error no test expects');
    });

    await expect
      .poll(() => pageWatch.problems())
      .toEqual(['a console error the test did not expect: a console error no test expects']);
    test.fail();
  });

  test('in which an error nothing on the page catches is thrown', async ({
    page,
    pageWatch,
    text,
  }) => {
    await page.goto('/');
    await expect(page.getByText(text('start.reachable'))).toBeVisible();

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
    await page.goto('/');
    await expect(page.getByText(text('start.reachable'))).toBeVisible();

    expect(pageWatch.problems()).toEqual([]);
    test.fail();
  });

  test('in which the content security policy is violated, even with its console line expected', async ({
    page,
    pageWatch,
    text,
  }) => {
    pageWatch.expectConsoleError(/Content Security Policy/);
    await page.goto('/');
    await expect(page.getByText(text('start.reachable'))).toBeVisible();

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
