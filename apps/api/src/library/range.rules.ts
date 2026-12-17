/**
 * What a request's `Range` header asks of a file: the whole file (`whole`), the bytes `start` to
 * `end` of it, both included (`part`), or nothing it holds (`unsatisfiable`).
 */
export type RangeAnswer =
  | { readonly kind: 'whole' }
  | { readonly kind: 'part'; readonly start: number; readonly end: number }
  | { readonly kind: 'unsatisfiable' };

// One byte range: a first position, a last one, or both; the unit read without regard to capitals.
const oneRangePattern = /^bytes=([0-9]*)-([0-9]*)$/i;

const whole: RangeAnswer = { kind: 'whole' };
const unsatisfiable: RangeAnswer = { kind: 'unsatisfiable' };

/** The number `digits` write, when it is one that can be read exactly; nothing for none. */
function numberOf(digits: string): number | undefined {
  const value = Number(digits);
  return digits !== '' && Number.isSafeInteger(value) ? value : undefined;
}

/**
 * What the `Range` header `header` asks of a file of `size` bytes. One range of bytes — `a-b`,
 * `a-` or the suffix `-n` — is the part it names, its last position cut at the file's last byte
 * and a suffix longer than the file the whole of it; one that starts at or past the end, a suffix
 * of 0 and any range of an empty file are unsatisfiable. No header, several ranges, a range whose
 * first position is past its last, one with no number, another unit or anything else, and numbers
 * too large to read exactly, are answered with the whole file.
 */
export function rangeOf(header: string | undefined, size: number): RangeAnswer {
  const match = oneRangePattern.exec(header ?? '');
  if (match === null) {
    return whole;
  }
  const [, firstDigits = '', lastDigits = ''] = match;
  const first = numberOf(firstDigits);
  const last = numberOf(lastDigits);
  if ((firstDigits !== '' && first === undefined) || (lastDigits !== '' && last === undefined)) {
    return whole;
  }
  if (first === undefined) {
    // A suffix: the last `last` bytes.
    if (last === undefined) {
      return whole;
    }
    return last === 0 || size === 0
      ? unsatisfiable
      : { kind: 'part', start: Math.max(size - last, 0), end: size - 1 };
  }
  if (last !== undefined && first > last) {
    return whole;
  }
  if (first >= size) {
    return unsatisfiable;
  }
  return { kind: 'part', start: first, end: Math.min(last ?? size - 1, size - 1) };
}
