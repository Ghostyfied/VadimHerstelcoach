import { describe, expect, it } from 'vitest';
import { rangeOf } from './range.rules.ts';

// Contract source: RFC 9110, section 14.1 (the `Range` header's byte ranges) and 14.1.2 (a range
// whose last position is past the end is cut at the end; a suffix longer than the file is the whole
// file; a range that starts at or past the end, or a suffix of 0, cannot be satisfied); and the
// plan's rule that every other header — several ranges, a reversed range, another unit, a range
// with no number, numbers too large to read — is answered with the whole file.

// A file of 1,000 bytes: positions 0 to 999.
const size = 1000;

describe('rangeOf — one range inside the file', () => {
  it.each([
    ['bytes=0-0', 0, 0],
    ['bytes=100-199', 100, 199],
    ['bytes=0-999', 0, 999],
    ['bytes=999-999', 999, 999],
  ])('answers %s as the part from %i to %i, both included', (header, start, end) => {
    expect(rangeOf(header, size)).toEqual({ kind: 'part', start, end });
  });

  it.each([
    ['bytes=500-', 500],
    ['bytes=0-', 0],
    ['bytes=999-', 999],
  ])('answers %s, with no last position, as the part from %i to the last byte', (header, start) => {
    expect(rangeOf(header, size)).toEqual({ kind: 'part', start, end: 999 });
  });

  it.each([
    ['bytes=-1', 999],
    ['bytes=-100', 900],
    ['bytes=-1000', 0],
  ])('answers the suffix %s as the last bytes, from %i to the last', (header, start) => {
    expect(rangeOf(header, size)).toEqual({ kind: 'part', start, end: 999 });
  });

  it('answers a suffix longer than the file as the whole file, as a part', () => {
    expect(rangeOf('bytes=-5000', size)).toEqual({ kind: 'part', start: 0, end: 999 });
  });

  it.each([
    ['bytes=500-1000', 500],
    ['bytes=500-123456', 500],
    ['bytes=0-1000', 0],
    ['bytes=999-1000', 999],
  ])('clamps the last position of %s past the file to its last byte', (header, start) => {
    expect(rangeOf(header, size)).toEqual({ kind: 'part', start, end: 999 });
  });

  it('reads the unit without regard to capitals, as the header’s grammar says', () => {
    expect(rangeOf('Bytes=1-2', size)).toEqual({ kind: 'part', start: 1, end: 2 });
    expect(rangeOf('BYTES=1-2', size)).toEqual({ kind: 'part', start: 1, end: 2 });
  });

  it('reads numbers with leading zeros as their value', () => {
    expect(rangeOf('bytes=007-010', size)).toEqual({ kind: 'part', start: 7, end: 10 });
  });

  it('answers the largest number it can read', () => {
    const largest = Number.MAX_SAFE_INTEGER;
    expect(rangeOf(`bytes=0-${largest}`, size)).toEqual({ kind: 'part', start: 0, end: 999 });
    expect(rangeOf(`bytes=-${largest}`, size)).toEqual({ kind: 'part', start: 0, end: 999 });
  });
});

describe('rangeOf — a range the file cannot satisfy', () => {
  it.each([['bytes=1000-1000'], ['bytes=1000-'], ['bytes=1000-2000'], ['bytes=5000-']])(
    'answers %s, which starts beyond the last byte, as unsatisfiable',
    (header) => {
      expect(rangeOf(header, size)).toEqual({ kind: 'unsatisfiable' });
    },
  );

  it('answers a suffix of 0 bytes, which asks for nothing, as unsatisfiable', () => {
    expect(rangeOf('bytes=-0', size)).toEqual({ kind: 'unsatisfiable' });
  });

  it.each([['bytes=0-0'], ['bytes=0-'], ['bytes=-1']])(
    'answers %s for an empty file as unsatisfiable: it has no byte to give',
    (header) => {
      expect(rangeOf(header, 0)).toEqual({ kind: 'unsatisfiable' });
    },
  );
});

describe('rangeOf — the whole file', () => {
  it('answers no header with the whole file', () => {
    expect(rangeOf(undefined, size)).toEqual({ kind: 'whole' });
  });

  it.each([
    ['several ranges', 'bytes=0-1,5-6'],
    ['several ranges, with a space', 'bytes=0-1, 5-6'],
    ['a range and a trailing comma', 'bytes=0-1,'],
    ['a reversed range', 'bytes=5-2'],
    ['no number on either side', 'bytes=-'],
    ['another unit', 'items=0-5'],
    ['no unit', '=0-5'],
    ['no equals sign', 'bytes 0-5'],
    ['an empty value', ''],
    ['a space inside the range', 'bytes= 0-5'],
    ['a negative number', 'bytes=--5'],
    ['a sign', 'bytes=+1-5'],
    ['a fraction', 'bytes=1.5-5'],
    ['digits of another script', 'bytes=١-٥'],
    ['a first position too large to read', `bytes=${'9'.repeat(16)}-`],
    ['a last position too large to read', `bytes=0-${'9'.repeat(16)}`],
    ['a suffix too large to read', `bytes=-${'9'.repeat(16)}`],
    ['a number past the largest it can read', `bytes=0-${Number.MAX_SAFE_INTEGER + 1}`],
  ])('answers %s with the whole file', (_case, header) => {
    expect(rangeOf(header, size)).toEqual({ kind: 'whole' });
  });

  it('answers a reversed range with the whole file even when it starts beyond the file', () => {
    expect(rangeOf('bytes=5000-2', size)).toEqual({ kind: 'whole' });
  });
});
