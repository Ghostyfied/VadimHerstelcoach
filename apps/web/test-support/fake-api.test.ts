// The stand-in for `XMLHttpRequest` imitates the browser; these tests hold it to the parts of the
// XMLHttpRequest Standard (https://xhr.spec.whatwg.org/) that the app's tests lean on: an upload
// given up leaves `status` at 0 and fires `timeout` or `abort`, then `loadend`.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeUploads, noContentAnswer } from './fake-api.ts';

/** Sends one upload through the stand-in and records the events it fires, in order. */
function sendOne(timeoutBeforeSend = 0) {
  const uploads = fakeUploads();
  const request = new XMLHttpRequest();
  const events: string[] = [];
  for (const type of ['load', 'error', 'abort', 'timeout', 'loadend']) {
    request.addEventListener(type, () => events.push(`${type}:${request.status}`));
  }
  request.timeout = timeoutBeforeSend;
  request.open('PUT', '/api/exercises/one/video-upload');
  request.send(new File(['x'], 'clip.mov'));
  return { request, events, upload: uploads[0] };
}

describe('fakeUploads', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives an upload up when a timeout set before the send passes, and not before', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { events, upload } = sendOne(1_000);

    await vi.advanceTimersByTimeAsync(999);
    expect(events).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(events).toEqual(['timeout:0', 'loadend:0']);
    expect(upload?.givenUp).toBe(true);
  });

  it('gives an upload up when a timeout set during the upload passes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { request, events, upload } = sendOne();

    request.timeout = 1_000;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(events).toEqual(['timeout:0', 'loadend:0']);
    expect(upload?.givenUp).toBe(true);
  });

  it('gives an upload up on abort()', () => {
    const { request, events, upload } = sendOne();

    request.abort();

    expect(events).toEqual(['abort:0', 'loadend:0']);
    expect(upload?.givenUp).toBe(true);
  });

  it('leaves an upload that was answered as answered, whatever is set or called after', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { request, events, upload } = sendOne(1_000);

    await upload?.end(noContentAnswer(202));
    request.timeout = 500;
    request.abort();
    await vi.advanceTimersByTimeAsync(2_000);

    expect(events).toEqual(['load:202', 'loadend:202']);
    expect(upload?.givenUp).toBe(false);
  });
});
