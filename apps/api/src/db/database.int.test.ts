import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { organisationSource, workerAppUrl, workerDatabase } from '../../test-support/databases.ts';
import { makeOrganisation } from '../../test-support/factories.ts';
import {
  createDatabase,
  type OrganisationContext,
  type OrganisationSource,
  type Transaction,
} from './database.ts';
import { OrganisationRef } from './organisation-ref.ts';
import { organisations } from './schema.ts';

const pools: Pool[] = [];

// A pool of the application role with a size of the test's choosing; the server's own pool
// always has ten connections.
function appPoolOf(max: number): Pool {
  const pool = new Pool({ connectionString: workerAppUrl(), max });
  pools.push(pool);
  return pool;
}

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
});

async function organisationIds(tx: Transaction): Promise<string[]> {
  const rows = await tx.select({ id: organisations.id }).from(organisations);
  return rows.map((row) => row.id);
}

describe('inOrganisation', () => {
  it("reads the first organisation's row and not the second's", async () => {
    const first = await makeOrganisation({ name: 'Praktijk Een' });
    const second = await makeOrganisation({ name: 'Praktijk Twee' });

    const seen = await workerDatabase().inOrganisation(organisationSource(first), ({ tx }) =>
      organisationIds(tx),
    );

    expect(seen).toEqual([first.id]);
    expect(seen).not.toContain(second.id);
  });

  it('gives each of forty interleaved calls for two organisations, on two connections, only its own organisation, and leaves no organisation set', async () => {
    const first = await makeOrganisation({ name: 'Praktijk Een' });
    const second = await makeOrganisation({ name: 'Praktijk Twee' });
    const pool = appPoolOf(2);
    const database = createDatabase(pool);

    const calls = await Promise.all(
      Array.from({ length: 40 }, (_, index) => {
        const own = index % 2 === 0 ? first : second;
        return database.inOrganisation(organisationSource(own), async ({ tx }) => {
          const before = await organisationIds(tx);
          // Let the other calls run before this one reads again.
          await new Promise((resolve) => setImmediate(resolve));
          const backend = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
          const after = await organisationIds(tx);
          return { own: own.id, seen: [...before, ...after], pid: backend.rows[0]?.pid };
        });
      }),
    );

    for (const call of calls) {
      expect(call.seen).toEqual([call.own, call.own]);
    }
    expect(new Set(calls.map((call) => call.pid)).size).toBe(2);

    const held = await Promise.all([pool.connect(), pool.connect()]);
    try {
      for (const client of held) {
        const setting = await client.query(
          "select nullif(current_setting('app.organisation_id', true), '') as organisation",
        );
        const visible = await client.query('select id from organisations');
        expect(setting.rows).toEqual([{ organisation: null }]);
        expect(visible.rows).toEqual([]);
      }
    } finally {
      for (const client of held) {
        client.release();
      }
    }
  });

  describe('with a function that writes', () => {
    // The application role may not write to organisations, so the function writes to a
    // temporary table of the one connection the pool has, which a rollback also undoes.
    async function databaseWithScratchTable() {
      const pool = appPoolOf(1);
      await pool.query('create temporary table written (value text)');
      const written = async () => (await pool.query('select value from written')).rows;
      return { database: createDatabase(pool), written };
    }

    it('leaves nothing written when the function throws, and the error reaches the caller', async () => {
      const organisation = await makeOrganisation();
      const { database, written } = await databaseWithScratchTable();
      const failure = new Error('the function failed');

      const call = database.inOrganisation(organisationSource(organisation), async ({ tx }) => {
        await tx.execute(sql`insert into written (value) values ('thrown')`);
        throw failure;
      });

      await expect(call).rejects.toBe(failure);
      expect(await written()).toEqual([]);
    });

    it('keeps what was written and returns the result when the function resolves', async () => {
      const organisation = await makeOrganisation();
      const { database, written } = await databaseWithScratchTable();

      const result = await database.inOrganisation(
        organisationSource(organisation),
        async ({ tx }) => {
          await tx.execute(sql`insert into written (value) values ('kept')`);
          return { answer: 42 };
        },
      );

      expect(result).toEqual({ answer: 42 });
      expect(await written()).toEqual([{ value: 'kept' }]);
    });
  });

  describe('the context it passes', () => {
    it('throws when tx is read after inOrganisation has returned', async () => {
      const organisation = await makeOrganisation();
      let kept: OrganisationContext | undefined;

      await workerDatabase().inOrganisation(organisationSource(organisation), async (ctx) => {
        kept = ctx;
        await organisationIds(ctx.tx);
      });

      expect(kept).toBeDefined();
      expect(() => kept?.tx).toThrow('The transaction has ended.');
    });

    it('throws when tx is read after the function has thrown', async () => {
      const organisation = await makeOrganisation();
      let kept: OrganisationContext | undefined;

      const call = workerDatabase().inOrganisation(
        organisationSource(organisation),
        async (ctx) => {
          kept = ctx;
          throw new Error('the function failed');
        },
      );

      await expect(call).rejects.toThrow('the function failed');
      expect(() => kept?.tx).toThrow('The transaction has ended.');
    });
  });

  describe('what it is given', () => {
    it.each([
      ['a plain object with an id', (id: string) => ({ id })],
      ['a bare string', (id: string) => id],
      ['an object made from the class prototype', () => Object.create(OrganisationRef.prototype)],
    ])('refuses %s as the organisation, and runs nothing', async (_kind, make) => {
      const organisation = await makeOrganisation();
      const fn = vi.fn(async () => 'ran');
      const source = { organisation: make(organisation.id) } as unknown as OrganisationSource;

      await expect(workerDatabase().inOrganisation(source, fn)).rejects.toThrow(
        'Not an OrganisationRef.',
      );
      expect(fn).not.toHaveBeenCalled();
    });

    it('refuses a bare string as the source, and runs nothing', async () => {
      const organisation = await makeOrganisation();
      const fn = vi.fn(async () => 'ran');

      // @ts-expect-error a bare id is not a source
      const call = workerDatabase().inOrganisation(organisation.id, fn);

      await expect(call).rejects.toThrow('Not an OrganisationRef.');
      expect(fn).not.toHaveBeenCalled();
    });

    // Checked by `pnpm typecheck`: each line below must fail to type-check, or the
    // `@ts-expect-error` above it is itself an error.
    it('does not type-check a bare string or a plain object as the source', () => {
      const id = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';

      // @ts-expect-error a bare id is not an OrganisationRef
      const bareString: OrganisationSource = { organisation: id };
      // @ts-expect-error a plain object with an id is not an OrganisationRef
      const plainObject: OrganisationSource = { organisation: { id } };
      // @ts-expect-error a plain object with an id is not a source
      const plainSource: OrganisationSource = { id };

      expect([bareString, plainObject, plainSource]).toHaveLength(3);
    });
  });
});
