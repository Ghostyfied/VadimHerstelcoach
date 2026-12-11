import { describe, expect, it } from 'vitest';
import type { ConnectedRole } from '../src/db/pool.ts';
import type { ExpectedSchema } from '../src/db/schema-checks.expected.ts';
import { APPLICATION_ROLE, OWNER_ROLE } from './local-settings.ts';
import { type Catalogue, findSchemaViolations } from './schema-catalogue.ts';

// A role as the catalogue reader would describe it, written out by hand.
const applicationRole: ConnectedRole = {
  name: APPLICATION_ROLE,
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

const nothingExpected: ExpectedSchema = {
  exceptions: [],
  tableGrants: {},
  columnGrants: {},
  functions: [],
};

// A database with nothing in it but the two schemas, and the given application role.
function catalogueWith(role: ConnectedRole | undefined): Catalogue {
  return {
    schemas: ['drizzle', 'public'],
    relations: [],
    tables: [],
    foreignKeys: [],
    privileges: [],
    schemaPrivileges: [],
    createsSchemas: false,
    functions: [],
    storedSettings: [],
    isolationConditions: {},
    applicationRole: role,
  };
}

describe('findSchemaViolations, on the application role', () => {
  it('reports nothing for the application role with none of the rights it may not have', () => {
    expect(findSchemaViolations(catalogueWith(applicationRole), nothingExpected)).toEqual([]);
  });

  it.each(rights)('reports the role by name, and "%s", when it holds that right', (right) => {
    const role = { ...applicationRole, [right]: true };

    expect(findSchemaViolations(catalogueWith(role), nothingExpected)).toEqual([
      `the application role ${APPLICATION_ROLE} has a right it may not have: ${right}`,
    ]);
  });

  it('reports an application role the catalogue does not hold', () => {
    expect(findSchemaViolations(catalogueWith(undefined), nothingExpected)).toEqual([
      `the application role ${APPLICATION_ROLE} does not exist`,
    ]);
  });

  it('reports a role whose answer lacks a right, though it names none it holds', () => {
    const { owns_objects: _missing, ...answer } = applicationRole;

    expect(findSchemaViolations(catalogueWith(answer as ConnectedRole), nothingExpected)).toEqual([
      `the application role ${APPLICATION_ROLE} is not accepted as the application role`,
    ]);
  });
});

describe('findSchemaViolations, on a SECURITY DEFINER function', () => {
  const signature = 'find_account(text)';
  const listed = { signature, securityDefiner: true, executableBy: [APPLICATION_ROLE] };
  const asListed = {
    signature,
    owner: OWNER_ROLE,
    securityDefiner: true,
    settings: ['search_path=pg_catalog, pg_temp'],
    executableBy: [APPLICATION_ROLE],
    grantableBy: [],
  };
  const catalogueWithFunction = (found: Catalogue['functions'][number]): Catalogue => ({
    ...catalogueWith(applicationRole),
    functions: [found],
  });
  const expected = { ...nothingExpected, functions: [listed] };

  it('reports nothing for one the owner role owns, with the fixed search path', () => {
    expect(findSchemaViolations(catalogueWithFunction(asListed), expected)).toEqual([]);
  });

  // The owner role cannot give a function to another role, so no test can make this one in
  // the database.
  it('reports one that another role owns', () => {
    const found = { ...asListed, owner: 'someone_else' };

    expect(findSchemaViolations(catalogueWithFunction(found), expected)).toEqual([
      `public.${signature} is SECURITY DEFINER and owned by someone_else, not by ${OWNER_ROLE}`,
    ]);
  });

  it('reports one with a setting beyond its search path', () => {
    const found = { ...asListed, settings: [...asListed.settings, 'row_security=off'] };

    expect(findSchemaViolations(catalogueWithFunction(found), expected)).toEqual([
      `public.${signature} is SECURITY DEFINER with a setting beyond its search path: row_security=off`,
    ]);
  });

  it('reports one whose right to execute a role may pass on', () => {
    const found = { ...asListed, grantableBy: [APPLICATION_ROLE] };

    expect(findSchemaViolations(catalogueWithFunction(found), expected)).toEqual([
      `${APPLICATION_ROLE} may pass on the right to execute public.${signature}`,
    ]);
  });

  it('reports a setting stored for the application role', () => {
    const catalogue: Catalogue = {
      ...catalogueWith(applicationRole),
      storedSettings: [{ role: APPLICATION_ROLE, setting: 'row_security=off' }],
    };

    expect(findSchemaViolations(catalogue, nothingExpected)).toEqual([
      `a setting is stored for ${APPLICATION_ROLE} in this database: row_security=off`,
    ]);
  });
});
