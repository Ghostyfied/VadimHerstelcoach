import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { untilALockIsAwaited, workerOwnerPool } from '../../test-support/databases.ts';
import { makeOrganisation, twoOrganisations } from '../../test-support/factories.ts';
import {
  HOST_LOCK_KEY,
  HostContext,
  hostOrganisationSource,
  isHostContext,
  openHostContext,
} from './host-context.ts';
import { organisationIdOf } from './organisation-ref.ts';
import { organisations } from './schema.ts';

async function organisationNames(): Promise<string[]> {
  const { rows } = await workerOwnerPool().query<{ name: string }>(
    'select name from organisations order by name',
  );
  return rows.map((row) => row.name);
}

/** The advisory locks this connection holds, as `pg_locks` reports them. */
async function advisoryLocksHeld(context: HostContext) {
  const { rows } = await context.tx.execute<{ classid: number; objid: number; objsubid: number }>(
    sql`select classid::int, objid::int, objsubid::int from pg_locks
        where locktype = 'advisory' and pid = pg_backend_pid()`,
  );
  return rows;
}

/** Waits until the first context's function has started, so that it holds the lock. */
async function untilFirstHolds(order: readonly string[]): Promise<void> {
  while (!order.includes('first started')) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

describe('openHostContext', () => {
  it('runs its function as the owner role, who sees every organisation, and commits what it wrote', async () => {
    await makeOrganisation({ name: 'Praktijk Een' });

    const seen = await openHostContext(workerOwnerPool(), async (context) => {
      await context.tx.insert(organisations).values({ name: 'Praktijk Twee' });
      const { rows } = await context.tx.execute<{ role: string }>(sql`select current_user as role`);
      const names = await context.tx.select({ name: organisations.name }).from(organisations);
      return { role: rows[0]?.role, names: names.map((row) => row.name).sort() };
    });

    expect(seen).toEqual({ role: 'herstelcoach_owner', names: ['Praktijk Een', 'Praktijk Twee'] });
    expect(await organisationNames()).toEqual(['Praktijk Een', 'Praktijk Twee']);
  });

  it('rolls back everything its function wrote when the function throws, and throws that error', async () => {
    const thrown = new Error('the command failed');

    const outcome = openHostContext(workerOwnerPool(), async (context) => {
      await context.tx.insert(organisations).values({ name: 'Praktijk Een' });
      throw thrown;
    });

    await expect(outcome).rejects.toBe(thrown);
    expect(await organisationNames()).toEqual([]);
  });

  it('takes, as its first statement, the host lock in the form of two 32-bit keys', async () => {
    const held = await openHostContext(workerOwnerPool(), advisoryLocksHeld);

    // objsubid 2 is PostgreSQL's mark for a lock on two 32-bit keys; a one-number key has 1.
    expect(held).toEqual([{ classid: HOST_LOCK_KEY[0], objid: HOST_LOCK_KEY[1], objsubid: 2 }]);
  });

  it('makes a second host context wait until the first has ended', async () => {
    const order: string[] = [];
    let releaseFirst: () => void = () => {};
    const firstMayEnd = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let secondSettled = false;

    const first = openHostContext(workerOwnerPool(), async () => {
      order.push('first started');
      await firstMayEnd;
      order.push('first ended');
    });
    await untilFirstHolds(order);
    const second = openHostContext(workerOwnerPool(), async () => {
      order.push('second started');
    }).finally(() => {
      secondSettled = true;
    });
    try {
      await untilALockIsAwaited(() => secondSettled);
      expect(order).toEqual(['first started']);
    } finally {
      // Also when the expectation fails: the first context must not keep the lock.
      releaseFirst();
      await Promise.all([first, second]);
    }
    expect(order).toEqual(['first started', 'first ended', 'second started']);
  });

  it('gives a context whose tx runs nothing once the transaction has ended, even when kept', async () => {
    let kept: HostContext | undefined;
    let keptTx: HostContext['tx'] | undefined;
    await openHostContext(workerOwnerPool(), async (context) => {
      kept = context;
      keptTx = context.tx;
    });

    expect(() => kept?.tx).toThrow('The transaction has ended.');
    await expect(keptTx?.execute(sql`select 1`)).rejects.toThrow();
  });
});

describe('HostContext', () => {
  it('is what openHostContext hands its function, and isHostContext knows it', async () => {
    const isOne = await openHostContext(workerOwnerPool(), async (context) => ({
      instance: context instanceof HostContext,
      checked: isHostContext(context),
    }));

    expect(isOne).toEqual({ instance: true, checked: true });
  });

  it('cannot be made by constructing the class, with or without a key', () => {
    expect(() => Reflect.construct(HostContext, [])).toThrow(
      'Only openHostContext makes a host context.',
    );
    expect(() => Reflect.construct(HostContext, [Symbol('openHostContext'), {}])).toThrow(
      'Only openHostContext makes a host context.',
    );
  });

  it('cannot be made by a subclass', () => {
    const Base = HostContext as unknown as new (...args: unknown[]) => object;
    class Pretender extends Base {
      constructor() {
        super(Symbol('openHostContext'), {});
      }
    }

    expect(() => new Pretender()).toThrow('Only openHostContext makes a host context.');
  });

  it.each([
    ['a plain object with a tx, cast to the type', { tx: {} } as unknown as HostContext],
    ['an object made from the class prototype', Object.create(HostContext.prototype)],
    ['nothing', undefined],
    ['null', null],
  ])('isHostContext refuses %s', (_kind, value) => {
    expect(isHostContext(value)).toBe(false);
  });

  it('makes hostOrganisationSource refuse a copy of a real one, and an object made from one as its prototype', async () => {
    const organisation = await makeOrganisation();

    const refusals = await openHostContext(workerOwnerPool(), async (context) =>
      Promise.all(
        [{ ...context }, Object.create(context)].map((pretender) =>
          hostOrganisationSource(pretender, organisation.id).then(
            () => 'given',
            (error: unknown) => (error instanceof Error ? error.message : 'not an error'),
          ),
        ),
      ),
    );

    expect(refusals).toEqual([
      'Only a host context is given a source for an organisation.',
      'Only a host context is given a source for an organisation.',
    ]);
  });

  it('isHostContext refuses a copy of a real one, and an object made from one as its prototype', async () => {
    const refused = await openHostContext(workerOwnerPool(), async (context) => [
      isHostContext({ ...context }),
      isHostContext(Object.create(context)),
    ]);

    expect(refused).toEqual([false, false]);
  });
});

describe('hostOrganisationSource', () => {
  it("gives a source whose organisation is the row's own, for each of two organisations", async () => {
    const [first, second] = await twoOrganisations();

    const ids = await openHostContext(workerOwnerPool(), async (context) => [
      organisationIdOf((await hostOrganisationSource(context, first.id)).organisation),
      organisationIdOf((await hostOrganisationSource(context, second.id)).organisation),
    ]);

    expect(ids).toEqual([first.id, second.id]);
  });

  it("reads the row inside the host context's transaction: it finds an organisation inserted there and not yet committed", async () => {
    const id = await openHostContext(workerOwnerPool(), async (context) => {
      const [row] = await context.tx
        .insert(organisations)
        .values({ name: 'Praktijk Nieuw' })
        .returning({ id: organisations.id });
      const source = await hostOrganisationSource(context, row?.id ?? '');
      return { inserted: row?.id, given: organisationIdOf(source.organisation) };
    });

    expect(id.given).toBe(id.inserted);
  });

  it('gives the id in the form the row holds it, also when it was asked for in capitals', async () => {
    const organisation = await makeOrganisation();

    const id = await openHostContext(workerOwnerPool(), async (context) =>
      organisationIdOf(
        (await hostOrganisationSource(context, organisation.id.toUpperCase())).organisation,
      ),
    );

    expect(id).toBe(organisation.id);
  });

  it.each([
    ['an id no organisation has', '00000000-0000-4000-8000-000000000000'],
    ['a text that is not an id', "x' or true --"],
    ['nothing', ''],
  ])('refuses %s with a fixed text, and leaves the transaction usable', async (_what, id) => {
    await makeOrganisation();

    const outcome = await openHostContext(workerOwnerPool(), async (context) => {
      const refusal = await hostOrganisationSource(context, id).then(
        () => 'given',
        (error: unknown) => (error instanceof Error ? error.message : 'not an error'),
      );
      const { rows } = await context.tx.execute<{ one: number }>(sql`select 1 as one`);
      return { refusal, after: rows[0]?.one };
    });

    expect(outcome).toEqual({ refusal: 'No such organisation.', after: 1 });
  });
});
