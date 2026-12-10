import { describe, expect, it } from 'vitest';
import { type ConnectedRole, isApplicationRole } from './pool.ts';

const applicationRole: ConnectedRole = {
  name: 'herstelcoach_app',
  superuser: false,
  bypasses_row_level_security: false,
  creates_roles: false,
  creates_databases: false,
  replicates: false,
  member_of_a_role: false,
  owns_objects: false,
};

const rights = [
  'superuser',
  'bypasses_row_level_security',
  'creates_roles',
  'creates_databases',
  'replicates',
  'member_of_a_role',
  'owns_objects',
] as const;

describe('isApplicationRole', () => {
  it('accepts the application role with none of the rights it may not have', () => {
    expect(isApplicationRole(applicationRole)).toBe(true);
  });

  it.each(rights)('refuses the application role when "%s" is true', (right) => {
    expect(isApplicationRole({ ...applicationRole, [right]: true })).toBe(false);
  });

  it.each(rights)('refuses the application role when the answer has no "%s"', (right) => {
    const { [right]: _missing, ...answer } = applicationRole;
    expect(isApplicationRole(answer as ConnectedRole)).toBe(false);
  });

  it.each(['herstelcoach_owner', 'postgres', 'HERSTELCOACH_APP', ''])(
    'refuses the role named "%s", whatever its rights',
    (name) => {
      expect(isApplicationRole({ ...applicationRole, name })).toBe(false);
    },
  );

  it('refuses a connection the database reports no role for', () => {
    expect(isApplicationRole(undefined)).toBe(false);
  });
});
