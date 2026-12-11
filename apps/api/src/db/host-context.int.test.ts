import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { workerAppPool, workerOwnerPool } from '../../test-support/databases.ts';
import { makeOrganisation } from '../../test-support/factories.ts';
import { HOST_LOCK_KEY, HostContext, isHostContext, openHostContext } from './host-context.ts';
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

/** Resolves once some statement on this worker's database waits for an advisory lock. */
async function untilAnAdvisoryLockIsAwaited(settled: () => boolean): Promise<void> {
  while (!settled()) {
    const { rows } = await workerOwnerPool().query(
      `select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
       where l.locktype = 'advisory' and not l.granted and a.datname = current_database()`,
    );
    if (rows.length > 0) {
      return;
    }
  }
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
    await untilAnAdvisoryLockIsAwaited(() => secondSettled);

    expect(order).toEqual(['first started']);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(['first started', 'first ended', 'second started']);
  });

  it('does not wait for a lock any one-number key takes, such as the attempt store takes for an address', async () => {
    const [classId, objectId] = HOST_LOCK_KEY;
    // The one 64-bit number whose high and low halves are the host lock's two keys.
    const sameBits = ((BigInt(classId) << 32n) | BigInt(objectId)).toString();

    const taken = await openHostContext(workerOwnerPool(), async () => {
      const { rows } = await workerAppPool().query<{ taken: boolean }>(
        'select pg_try_advisory_lock($1::bigint) as taken',
        [sameBits],
      );
      await workerAppPool().query('select pg_advisory_unlock($1::bigint)', [sameBits]);
      return rows[0]?.taken;
    });

    expect(taken).toBe(true);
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

  it.each([
    ['the class', async () => HostContext],
    [
      'the constructor of a context already made',
      () => openHostContext(workerOwnerPool(), async (context) => context.constructor),
    ],
  ])('cannot be made by constructing %s, with or without a key', async (_kind, classOf) => {
    const made = await classOf();

    expect(() => Reflect.construct(made, [])).toThrow('Only openHostContext makes a host context.');
    expect(() => Reflect.construct(made, [Symbol('openHostContext'), {}])).toThrow(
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

  it('isHostContext refuses a copy of a real one, and an object made from one as its prototype', async () => {
    const refused = await openHostContext(workerOwnerPool(), async (context) => [
      isHostContext({ ...context }),
      isHostContext(Object.create(context)),
    ]);

    expect(refused).toEqual([false, false]);
  });
});
