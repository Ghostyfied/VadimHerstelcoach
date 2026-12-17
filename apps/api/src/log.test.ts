import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorFields, writeLog } from './log.ts';

function captureStandardOutput(): string[] {
  const written: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    written.push(String(chunk));
    return true;
  });
  return written;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('writeLog', () => {
  it('writes each entry to standard output as one line of JSON', () => {
    const written = captureStandardOutput();
    const request = { requestId: 'a1', method: 'GET', route: '/api/health', status: 200 };
    const failure = { requestId: 'b2', error: 'TypeError' };

    writeLog(request);
    writeLog(failure);

    expect(written).toHaveLength(2);
    expect(written.map((line) => JSON.parse(line))).toEqual([request, failure]);
    for (const line of written) {
      expect(line.endsWith('\n')).toBe(true);
      expect(line.indexOf('\n')).toBe(line.length - 1);
    }
  });

  it('keeps an entry on one line when a value holds a line break', () => {
    const written = captureStandardOutput();
    const entry = { requestId: 'c3', error: 'Error\nsecond line' };

    writeLog(entry);

    expect(written).toHaveLength(1);
    expect(written[0]?.indexOf('\n')).toBe((written[0]?.length ?? 0) - 1);
    expect(JSON.parse(written[0] ?? '')).toEqual(entry);
  });
});

describe('errorFields', () => {
  class StoreError extends Error {}

  it.each<[string, unknown, Record<string, string>]>([
    [
      'an error with a code of its own',
      Object.assign(new Error('EACCES: /videos/x'), { code: 'EACCES' }),
      { error: 'Error', code: 'EACCES' },
    ],
    [
      'an error that wraps one with a code',
      new StoreError('select …', {
        cause: Object.assign(new Error('duplicate'), { code: '23505' }),
      }),
      { error: 'StoreError', code: '23505' },
    ],
    ['an error with no code', new TypeError('not absolute'), { error: 'TypeError' }],
    [
      'an error whose code is text a person could write',
      Object.assign(new Error('x'), { code: 'see /home/x' }),
      { error: 'Error' },
    ],
    ['a value that is not an error', 'a string', { error: 'string' }],
  ])('keeps of %s its class and short code, never its message', (_what, error, fields) => {
    expect(errorFields(error)).toEqual(fields);
  });
});
