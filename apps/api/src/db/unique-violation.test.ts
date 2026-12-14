import { describe, expect, it } from 'vitest';
import { isUniqueViolation } from './unique-violation.ts';

/** An error as the database driver reports one: a code and, for a constraint's refusal, its name. */
function databaseError(code: string, constraint?: string): Error {
  return Object.assign(new Error('The statement and its values.'), { code, constraint });
}

describe('isUniqueViolation', () => {
  it('is true for a unique violation on the named constraint', () => {
    expect(
      isUniqueViolation(
        databaseError('23505', 'team_memberships_one_open'),
        'team_memberships_one_open',
      ),
    ).toBe(true);
  });

  it('is true when the query builder wraps that error as the cause of its own', () => {
    const wrapped = new Error('Failed query.', {
      cause: databaseError('23505', 'accounts_email_unique'),
    });

    expect(isUniqueViolation(wrapped, 'accounts_email_unique')).toBe(true);
  });

  it('is false for a unique violation on another constraint, directly and as a cause', () => {
    const other = databaseError('23505', 'team_memberships_pkey');

    expect(isUniqueViolation(other, 'team_memberships_one_open')).toBe(false);
    expect(
      isUniqueViolation(new Error('Failed query.', { cause: other }), 'team_memberships_one_open'),
    ).toBe(false);
  });

  it.each([
    ['a deadlock', '40P01'],
    ['a foreign-key violation', '23503'],
    ['a check violation', '23514'],
    ['a lock that was not granted in time', '55P03'],
  ])('is false for %s, whatever constraint it names', (_what, code) => {
    const error = databaseError(code, 'team_memberships_one_open');

    expect(isUniqueViolation(error, 'team_memberships_one_open')).toBe(false);
    expect(
      isUniqueViolation(new Error('Failed query.', { cause: error }), 'team_memberships_one_open'),
    ).toBe(false);
  });

  it.each([
    ['a text', '23505'],
    ['null', null],
    ['nothing', undefined],
    ['an error with no code', new Error('team_memberships_one_open')],
    ['an error with a code and no constraint', databaseError('23505')],
    ['an object with the constraint and no code', { constraint: 'team_memberships_one_open' }],
  ])('is false for %s', (_what, value) => {
    expect(isUniqueViolation(value, 'team_memberships_one_open')).toBe(false);
  });
});
