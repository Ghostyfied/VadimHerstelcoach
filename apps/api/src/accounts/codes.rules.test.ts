import { describe, expect, it } from 'vitest';
import { authenticatorCodeForm, endsSession, kindOf, recoveryCodeForm } from './codes.rules.ts';

describe('kindOf', () => {
  it.each([
    '123456',
    '000000',
    '987650',
    '123 456',
    '123-456',
    ' 123456',
    '123456\n',
    '123\u00a0456',
  ])('takes %j for an authenticator code', (input) => {
    expect(kindOf(input)).toBe('authenticator');
  });

  it.each([
    'ABCD2345EFGH6767',
    'abcd2345efgh6767',
    'ABCD-2345-EFGH-6767',
    'abcd 2345 efgh 6767',
    ' ABCD 2345-efgh 6767 ',
    '2345234523452345',
    'ABCD\u00a02345\u00a0EFGH\u00a06767',
    'ABCD2345EFGH6767\n',
    `ABCD2345EFGH6767${' '.repeat(48)}`,
  ])('takes %j for a recovery code', (input) => {
    expect(kindOf(input)).toBe('recovery');
  });

  it.each([
    ['empty', ''],
    ['five digits', '12345'],
    ['seven digits', '1234567'],
    ['eight digits', '12345678'],
    ['six characters with a letter', '12345a'],
    ['six digits not of ASCII', '１２３４５６'],
    ['fifteen characters', 'ABCD2345EFGH676'],
    ['seventeen characters', 'ABCD2345EFGH67672'],
    ['a digit outside base32', 'ABCD2345EFGH6761'],
    ['a sign outside base32', 'ABCD2345EFGH676='],
    ['a dot between the groups', 'ABCD.2345.EFGH.6767'],
    ['sixteen digits outside base32', '1234567890123456'],
    ['six digits with an en dash inside', '123\u2013456'],
    ['non-breaking hyphens between the groups', 'ABCD\u20112345\u2011EFGH\u20116767'],
    ['a long s for an S', '\u017fBCD2345EFGH6767'],
    ['a dotless i for an I', '\u0131BCD2345EFGH6767'],
    ['a recovery code in more than 64 characters', `ABCD2345EFGH6767${' '.repeat(49)}`],
    ['an authenticator code in more than 64 characters', `123456${' '.repeat(59)}`],
  ])('takes %s as malformed', (_, input) => {
    expect(kindOf(input)).toBe('malformed');
  });
});

describe('recoveryCodeForm', () => {
  it('removes spaces and hyphens and upper-cases', () => {
    expect(recoveryCodeForm(' abcd-2345 efgh\t6767 ')).toBe('ABCD2345EFGH6767');
  });

  it('upper-cases the letters a to z only', () => {
    expect(recoveryCodeForm('\u017fbcd\u0131')).toBe('\u017fBCD\u0131');
  });
});

describe('authenticatorCodeForm', () => {
  it('removes spaces and hyphens and nothing else', () => {
    expect(authenticatorCodeForm(' 123-456\u00a0\n')).toBe('123456');
    expect(authenticatorCodeForm('12a\u2013456')).toBe('12a\u2013456');
  });
});

describe('endsSession', () => {
  it.each([
    [0, false],
    [4, false],
    [5, true],
    [6, true],
  ])('after %i failed checks: %s', (failedChecks, expected) => {
    expect(endsSession(failedChecks)).toBe(expected);
  });
});
