import { describe, expect, it } from 'vitest';
import { endsSession, kindOf, recoveryCodeForm } from './codes.rules.ts';

describe('kindOf', () => {
  it.each(['123456', '000000', '987650'])('takes %j for an authenticator code', (input) => {
    expect(kindOf(input)).toBe('authenticator');
  });

  it.each([
    'ABCD2345EFGH6767',
    'abcd2345efgh6767',
    'ABCD-2345-EFGH-6767',
    'abcd 2345 efgh 6767',
    ' ABCD 2345-efgh 6767 ',
    '2345234523452345',
  ])('takes %j for a recovery code', (input) => {
    expect(kindOf(input)).toBe('recovery');
  });

  it.each([
    ['empty', ''],
    ['five digits', '12345'],
    ['seven digits', '1234567'],
    ['eight digits', '12345678'],
    ['six characters with a letter', '12345a'],
    ['six digits with a space inside', '123 456'],
    ['six digits with a space around', ' 123456'],
    ['six digits not of ASCII', '１２３４５６'],
    ['fifteen characters', 'ABCD2345EFGH676'],
    ['seventeen characters', 'ABCD2345EFGH67672'],
    ['a digit outside base32', 'ABCD2345EFGH6761'],
    ['a sign outside base32', 'ABCD2345EFGH676='],
    ['a dot between the groups', 'ABCD.2345.EFGH.6767'],
    ['sixteen digits outside base32', '1234567890123456'],
  ])('takes %s as malformed', (_, input) => {
    expect(kindOf(input)).toBe('malformed');
  });
});

describe('recoveryCodeForm', () => {
  it('removes spaces and hyphens and upper-cases', () => {
    expect(recoveryCodeForm(' abcd-2345 efgh\t6767 ')).toBe('ABCD2345EFGH6767');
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
