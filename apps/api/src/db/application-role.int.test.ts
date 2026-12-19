import { describe, expect, it } from 'vitest';
import { workerAppPool, workerOwnerPool } from '../../test-support/databases.ts';
import { makeOrganisation } from '../../test-support/factories.ts';
import { APPLICATION_ROLE } from '../../test-support/local-settings.ts';

describe('the application role, read from the catalogue', () => {
  it('has none of the rights it is denied, is a member of no role, and owns no table or function', async () => {
    const { rows } = await workerOwnerPool().query(
      `select r.rolsuper as superuser,
              r.rolbypassrls as bypasses_row_level_security,
              r.rolcreaterole as creates_roles,
              r.rolcreatedb as creates_databases,
              r.rolreplication as replicates,
              (select count(*)::int from pg_auth_members m where m.member = r.oid) as memberships,
              (select count(*)::int from pg_class c where c.relowner = r.oid) as owned_tables,
              (select count(*)::int from pg_proc p where p.proowner = r.oid) as owned_functions
         from pg_roles r
        where r.rolname = $1`,
      [APPLICATION_ROLE],
    );

    expect(rows).toEqual([
      {
        superuser: false,
        bypasses_row_level_security: false,
        creates_roles: false,
        creates_databases: false,
        replicates: false,
        memberships: 0,
        owned_tables: 0,
        owned_functions: 0,
      },
    ]);
  });

  it('is the user of the connection the tests of server code use', async () => {
    const { rows } = await workerAppPool().query('select current_user as role');

    expect(rows).toEqual([{ role: 'herstelcoach_app' }]);
  });
});

describe('the application role on organisations, outside a transaction', () => {
  it('reads no row, though two organisations exist', async () => {
    await makeOrganisation({ name: 'Praktijk Een' });
    await makeOrganisation({ name: 'Praktijk Twee' });

    const { rows } = await workerAppPool().query('select id from organisations');

    expect(rows).toEqual([]);
  });

  it.each([
    ['insert', "insert into organisations (name) values ('Praktijk Drie')"],
    ['update', "update organisations set name = 'Praktijk Anders'"],
    ['delete', 'delete from organisations'],
  ])('is refused an %s', async (_kind, statement) => {
    const first = await makeOrganisation({ name: 'Praktijk Een' });
    const second = await makeOrganisation({ name: 'Praktijk Twee' });

    await expect(workerAppPool().query(statement)).rejects.toMatchObject({ code: '42501' });

    const { rows } = await workerOwnerPool().query(
      'select id, name, time_zone as "timeZone", inactivity_days as "inactivityDays" from organisations order by name',
    );
    expect(rows).toEqual([first, second]);
  });
});
