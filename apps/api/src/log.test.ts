import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeLog } from './log.ts';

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
