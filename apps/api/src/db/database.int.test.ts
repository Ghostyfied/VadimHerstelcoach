import { sql } from 'drizzle-orm';
import { escapeIdentifier, Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  organisationSource,
  workerAppUrl,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { makeOrganisation } from '../../test-support/factories.ts';
import { APPLICATION_ROLE } from '../../test-support/local-settings.ts';
import { databaseRelay, type TestServer } from '../../test-support/test-servers.ts';
import {
  createDatabase,
  inTransaction,
  type OrganisationContext,
  type OrganisationSource,
  type Transaction,
} from './database.ts';
import { OrganisationRef } from './organisation-ref.ts';
import type { AppPool } from './pool.ts';
import { organisations } from './schema.ts';

const pools: Pool[] = [];
const servers: TestServer[] = [];

// A pool of the application role with a size of the test's choosing; the server's own pool
// always has ten connections.
function appPoolOf(max: number, url: string = workerAppUrl()): AppPool {
  const pool = new Pool({ connectionString: url, max });
  pools.push(pool);
  return pool as AppPool;
}

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
  await Promise.all(servers.splice(0).map((server) => server.close()));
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
    // The application role may not write to organisations, and a table of its own would make
    // it an owner of something, which the connection check of every worker refuses. So the
    // owner role makes a table for these tests, lets the application role write to it, and
    // drops it afterwards.
    beforeEach(async () => {
      await workerOwnerPool().query('create table scratch_written (value text)');
      await workerOwnerPool().query(
        `grant select, insert on scratch_written to ${escapeIdentifier(APPLICATION_ROLE)}`,
      );
    });

    afterEach(async () => {
      await workerOwnerPool().query('drop table if exists scratch_written');
    });

    async function written(): Promise<unknown[]> {
      return (await workerOwnerPool().query('select value from scratch_written')).rows;
    }

    it('leaves nothing written when the function throws, and the error reaches the caller', async () => {
      const organisation = await makeOrganisation();
      const failure = new Error('the function failed');

      const call = workerDatabase().inOrganisation(
        organisationSource(organisation),
        async ({ tx }) => {
          await tx.execute(sql`insert into scratch_written (value) values ('thrown')`);
          throw failure;
        },
      );

      await expect(call).rejects.toBe(failure);
      expect(await written()).toEqual([]);
    });

    it('keeps what was written and returns the result when the function resolves', async () => {
      const organisation = await makeOrganisation();

      const result = await workerDatabase().inOrganisation(
        organisationSource(organisation),
        async ({ tx }) => {
          await tx.execute(sql`insert into scratch_written (value) values ('kept')`);
          return { answer: 42 };
        },
      );

      expect(result).toEqual({ answer: 42 });
      expect(await written()).toEqual([{ value: 'kept' }]);
    });

    it('undoes only a transaction the function opened inside it and that threw, and keeps the rest', async () => {
      const organisation = await makeOrganisation();

      await workerDatabase().inOrganisation(organisationSource(organisation), async ({ tx }) => {
        await tx.execute(sql`insert into scratch_written (value) values ('outer')`);
        const inner = tx.transaction(async (nested) => {
          await nested.execute(sql`insert into scratch_written (value) values ('inner')`);
          throw new Error('the inner function failed');
        });
        await expect(inner).rejects.toThrow('the inner function failed');
        expect(await organisationIds(tx)).toEqual([organisation.id]);
      });

      expect(await written()).toEqual([{ value: 'outer' }]);
    });
  });

  describe('a tx kept after inOrganisation has returned', () => {
    it('runs no statement', async () => {
      const organisation = await makeOrganisation();
      let kept: Transaction | undefined;

      await workerDatabase().inOrganisation(organisationSource(organisation), async ({ tx }) => {
        kept = tx;
      });

      await expect(kept?.execute(sql`select 1`)).rejects.toMatchObject({
        cause: { message: 'The transaction has ended.' },
      });
    });

    it('runs no statement inside a later call for another organisation on the same connection', async () => {
      const first = await makeOrganisation({ name: 'Praktijk Een' });
      const second = await makeOrganisation({ name: 'Praktijk Twee' });
      const database = createDatabase(appPoolOf(1));
      let kept: Transaction | undefined;
      await database.inOrganisation(organisationSource(first), async ({ tx }) => {
        kept = tx;
      });

      const seenByTheKeptOne = await database.inOrganisation(
        organisationSource(second),
        async ({ tx }) => {
          await organisationIds(tx);
          return kept === undefined
            ? 'nothing was kept'
            : organisationIds(kept).catch(
                (error: { cause?: { message?: string } }) => error.cause?.message,
              );
        },
      );

      expect(seenByTheKeptOne).toBe('The transaction has ended.');
    });
  });

  describe('on a connection that dies', () => {
    it('rejects the caller and does not keep the connection in the pool', async () => {
      const organisation = await makeOrganisation();
      const relay = await databaseRelay('closes the connection');
      servers.push(relay);
      // A pool without the server's role check, so that the first statement the relay sees
      // is the one that opens the transaction.
      const pool = appPoolOf(1, relay.url);
      // The server's pool listens for errors on a connection in use; this plain one does not,
      // and an error nobody listens for would end the test process.
      pool.on('acquire', (client) => client.on('error', () => {}));
      const fn = vi.fn(async () => 'ran');

      await expect(
        createDatabase(pool).inOrganisation(organisationSource(organisation), fn),
      ).rejects.toThrow();

      expect(fn).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(pool.totalCount).toBe(0), { timeout: 1000 });
    });
  });

  // `inTransaction` is what `inOrganisation` and the host context both open their transaction
  // with. A stand-in for pg's pool and connection, under the testing guide's one exception to
  // "the database is never mocked": a commit or a rollback that fails on a connection still open
  // is a failure the real database cannot be made to produce, no data is faked here, and the
  // cases above show the outcomes against the real database — a function's own error after a
  // rollback that worked, and a connection that dies. What it stands in for is `release(destroy)`
  // of a pooled client: pg-pool removes the connection from the pool when the argument is truthy
  // (pg-pool 3.14.0, `index.js`, `_release`; https://node-postgres.com/apis/pool).
  describe('the connection, once its transaction has ended', () => {
    const failure = new Error('The function failed.');

    it.each([
      [
        'goes back to the pool when the function resolved and the commit worked',
        'nothing',
        undefined,
      ],
      [
        'goes back to the pool when the function threw and the rollback worked',
        'the function',
        undefined,
      ],
      [
        'is closed when the function threw and the rollback failed too',
        'the function and rollback',
        true,
      ],
      ['is closed when the function resolved and the commit failed', 'commit', true],
      [
        'is closed when the first statement failed, even though the rollback worked',
        'the first statement',
        true,
      ],
    ] as const)('%s', async (_case, fails, releasedWith) => {
      const released: unknown[] = [];
      // A connection that answers every statement, except the ones this case makes fail.
      const client = {
        query: (query: string | { text: string }) => {
          const text = typeof query === 'string' ? query : query.text;
          if (
            (text === 'commit' && fails === 'commit') ||
            (text === 'rollback' && fails === 'the function and rollback')
          ) {
            return Promise.reject(new Error(`The ${text} failed.`));
          }
          return Promise.resolve({ rows: [], rowCount: 0 });
        },
        release: (destroy?: unknown) => {
          released.push(destroy);
        },
      };
      const pool = { connect: () => Promise.resolve(client) } as unknown as Pool;

      const outcome = await inTransaction(
        pool,
        async () => {
          if (fails === 'the first statement') {
            throw new Error('The first statement failed.');
          }
        },
        async () => {
          if (fails === 'the function' || fails === 'the function and rollback') {
            throw failure;
          }
          return 'done';
        },
      ).catch((error: unknown) => error);

      expect(released).toEqual([releasedWith]);
      if (fails === 'nothing') {
        expect(outcome).toBe('done');
      } else if (fails === 'the function') {
        expect(outcome).toBe(failure);
      } else {
        expect(outcome).toBeInstanceOf(Error);
      }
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

describe('createDatabase', () => {
  // Checked by `pnpm typecheck`, like the cases above.
  it("does not type-check a pool that createAppPool did not make, the owner role's included", () => {
    // @ts-expect-error a pool made any other way is not the application pool
    const overAnyPool = (pool: Pool) => createDatabase(pool);
    // @ts-expect-error the owner role's pool is not the application pool
    const overTheOwnerPool = () => createDatabase(workerOwnerPool());

    expect([overAnyPool, overTheOwnerPool]).toHaveLength(2);
  });
});
