import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  organisationSource,
  ownerRow,
  ownerRows,
  refusedWithoutAStatement,
  whileAccountRowIsHeld,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type Account,
  type AccountOptions,
  makeAccount,
  makeInvitation,
  makePasswordReset,
  makeRecoveryCode,
  makeSecondStepLink,
  makeSession,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { createIdentity } from '../db/identity.ts';
import { ConflictError, LinkInvalidError, NotFoundError, SignInFailedError } from '../errors.ts';
import {
  reactivate,
  requirePractitioner,
  resetActiveSecondStep,
  withdraw,
} from './account-states.service.ts';
import { acceptInvitation, inspectInvitation } from './invitations.service.ts';
import { completeReset } from './password-reset.service.ts';
import { openSetupLink } from './second-step.service.ts';
import { createSession, deactivateAccount } from './sessions.service.ts';

const moment = new Date('2026-12-13T09:00:00.000Z');
const minute = 60_000;
const earlier = new Date(moment.getTime() - 30 * minute);
const longAgo = new Date('2026-12-01T09:00:00.000Z');
const inAnHour = new Date(moment.getTime() + 60 * minute);
const inAWeek = new Date('2026-12-20T09:00:00.000Z');
const password = 'paars-konijn-zingt-41';

const linkDeps = () => ({ db: workerDatabase(), identity: createIdentity(workerAppPool()) });

/** A practitioner of `organisation` in the state and with the fields given. */
function practitioner(organisation: Organisation, fields: AccountOptions = {}): Promise<Account> {
  return makeAccount(organisation, { role: 'practitioner', ...fields });
}

/** Every account, link and session of an organisation, every column, as the owner sees them. */
async function rowsOf(organisation: Organisation): Promise<Record<string, unknown[]>> {
  return {
    accounts: await ownerRows('accounts', organisation),
    invitations: await ownerRows('invitations', organisation),
    password_resets: await ownerRows('password_resets', organisation),
    second_step_links: await ownerRows('second_step_links', organisation),
    sessions: await ownerRows('sessions', organisation),
  };
}

describe('requirePractitioner', () => {
  it("gives a practitioner's id, name, address, language, state and owner mark, the owner's too", async () => {
    const [first] = await twoOrganisations();
    const kim = await practitioner(first, {
      name: 'Kim Proef',
      email: 'kim@example.test',
      language: 'en',
      state: 'deactivated',
    });
    const owner = await practitioner(first, { isOwner: true, email: 'olga@example.test' });

    const found = await inOrganisation(first, async (ctx) => [
      await requirePractitioner(ctx, kim.id),
      await requirePractitioner(ctx, owner.id),
    ]);

    expect(found).toEqual([
      {
        id: kim.id,
        name: 'Kim Proef',
        email: 'kim@example.test',
        language: 'en',
        state: 'deactivated',
        isOwner: false,
      },
      {
        id: owner.id,
        name: owner.name,
        email: 'olga@example.test',
        language: 'nl',
        state: 'active',
        isOwner: true,
      },
    ]);
  });

  it.each(['invited', 'withdrawn'] as const)('gives a practitioner who is %s', async (state) => {
    const [first] = await twoOrganisations();
    const account = await practitioner(first, { state });

    const found = await inOrganisation(first, (ctx) => requirePractitioner(ctx, account.id));

    expect(found).toMatchObject({ id: account.id, state });
  });

  const notFoundIds: readonly (readonly [
    string,
    (first: Organisation, second: Organisation) => Promise<{ readonly id: string }>,
  ])[] = [
    ["a client's id", (first) => makeAccount(first, { role: 'client' })],
    ['an unknown id', async () => ({ id: randomUUID() })],
    ["the id of another organisation's practitioner", (_first, second) => practitioner(second)],
  ];

  it.each(notFoundIds)('answers %s with not_found', async (_what, idOf) => {
    const [first, second] = await twoOrganisations();
    await practitioner(first);
    const { id } = await idOf(first, second);

    await expect(
      inOrganisation(first, (ctx) => requirePractitioner(ctx, id)),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it.each([
    ['abc', () => 'abc'],
    ['an empty text', () => ''],
    ["the practitioner's id in upper case", (id: string) => id.toUpperCase()],
    ["the practitioner's id in braces", (id: string) => `{${id}}`],
  ])(
    'answers %s with not_found, and sends the database no statement about it',
    async (_what, textOf) => {
      const [first] = await twoOrganisations();
      const account = await practitioner(first);

      const refused = await refusedWithoutAStatement(first, (ctx) =>
        requirePractitioner(ctx, textOf(account.id)),
      );

      expect(refused).toBeInstanceOf(NotFoundError);
    },
  );
});

describe('withdraw', () => {
  /** An invited practitioner with an open invitation, a used one and an ended one. */
  async function invited(organisation: Organisation) {
    const account = await practitioner(organisation, { state: 'invited' });
    const open = await makeInvitation(account, { expiresAt: inAWeek });
    const used = await makeInvitation(account, { expiresAt: inAWeek, usedAt: longAgo });
    const ended = await makeInvitation(account, { expiresAt: inAWeek, endedAt: longAgo });
    return { account, open, used, ended };
  }

  it("makes an invited account withdrawn and ends its open invitations at the clock's time, leaving the second organisation as it was", async () => {
    const [first, second] = await twoOrganisations();
    const { account, open, used, ended } = await invited(first);
    await invited(second);
    const before = await rowsOf(second);

    await inOrganisation(first, (ctx) => withdraw(ctx, account.id, testClock(moment)));

    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ id: account.id, state: 'withdrawn' }),
    ]);
    expect(await ownerRow('invitations', open.id)).toMatchObject({
      ended_at: moment,
      used_at: null,
    });
    expect(await ownerRow('invitations', used.id)).toMatchObject({
      ended_at: null,
      used_at: longAgo,
    });
    expect(await ownerRow('invitations', ended.id)).toMatchObject({ ended_at: longAgo });
    expect(await rowsOf(second)).toEqual(before);
  });

  it('leaves the withdrawn account no way in: the invitation it was sent is refused, and no session is made for it', async () => {
    const [first] = await twoOrganisations();
    const { account, open } = await invited(first);
    const clock = testClock(moment);
    await expect(inspectInvitation(linkDeps(), open.token, clock)).resolves.toMatchObject({
      name: account.name,
    });

    await inOrganisation(first, (ctx) => withdraw(ctx, account.id, clock));

    await expect(
      acceptInvitation(linkDeps(), { token: open.token, password }, clock),
    ).rejects.toBeInstanceOf(LinkInvalidError);
    await expect(
      inOrganisation(first, (ctx) =>
        createSession(
          ctx,
          { ...organisationSource(first), account: { id: account.id } },
          'full',
          {},
          clock,
        ),
      ),
    ).rejects.toBeInstanceOf(SignInFailedError);
    expect(await ownerRows('sessions', first)).toEqual([]);
  });

  it.each(['active', 'withdrawn', 'deactivated'] as const)(
    'refuses an account that is %s with a conflict and changes nothing',
    async (state) => {
      const [first] = await twoOrganisations();
      const account = await practitioner(first, { state });
      await makeInvitation(account, { expiresAt: inAWeek });
      const before = await rowsOf(first);

      const refused = inOrganisation(first, (ctx) => withdraw(ctx, account.id, testClock(moment)));

      await expect(refused).rejects.toBeInstanceOf(ConflictError);
      expect(await rowsOf(first)).toEqual(before);
    },
  );

  it("refuses an invited account of the second organisation with a conflict, and changes nothing of that organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const { account } = await invited(second);
    const before = await rowsOf(second);

    const refused = inOrganisation(first, (ctx) => withdraw(ctx, account.id, testClock(moment)));

    await expect(refused).rejects.toBeInstanceOf(ConflictError);
    expect(await rowsOf(second)).toEqual(before);
  });
});

describe('reactivate', () => {
  /**
   * A deactivated practitioner without a second step, whose open reset and setup links were made
   * while the account was active, and a used and an ended one of each kind beside them.
   */
  async function deactivatedWithLinks(organisation: Organisation) {
    const account = await practitioner(organisation, { state: 'deactivated' });
    const reset = await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    const setup = await makeSecondStepLink(account, { createdAt: earlier, expiresAt: inAnHour });
    const usedReset = await makePasswordReset(account, {
      createdAt: longAgo,
      expiresAt: inAnHour,
      usedAt: longAgo,
    });
    const endedSetup = await makeSecondStepLink(account, {
      createdAt: longAgo,
      expiresAt: inAnHour,
      endedAt: longAgo,
    });
    return { account, reset, setup, usedReset, endedSetup };
  }

  it("makes a deactivated account active and ends its open reset and setup links at the clock's time, leaving the second organisation as it was", async () => {
    const [first, second] = await twoOrganisations();
    const { account, reset, setup, usedReset, endedSetup } = await deactivatedWithLinks(first);
    await deactivatedWithLinks(second);
    const before = await rowsOf(second);

    await inOrganisation(first, (ctx) => reactivate(ctx, account.id, testClock(moment)));

    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ id: account.id, state: 'active' }),
    ]);
    expect(await ownerRow('password_resets', reset.id)).toMatchObject({
      ended_at: moment,
      used_at: null,
    });
    expect(await ownerRow('second_step_links', setup.id)).toMatchObject({
      ended_at: moment,
      used_at: null,
    });
    expect(await ownerRow('password_resets', usedReset.id)).toMatchObject({
      ended_at: null,
      used_at: longAgo,
    });
    expect(await ownerRow('second_step_links', endedSetup.id)).toMatchObject({ ended_at: longAgo });
    expect(await rowsOf(second)).toEqual(before);
  });

  it('answers a reset link and a setup link sent before a deactivation as links that no longer work, once the account is reactivated within their hour', async () => {
    const [first] = await twoOrganisations();
    const account = await practitioner(first);
    const reset = await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
    const setup = await makeSecondStepLink(account, { createdAt: earlier, expiresAt: inAnHour });
    const clock = testClock(moment);
    await inOrganisation(first, (ctx) => deactivateAccount(ctx, account.id, clock));

    clock.advance(minute);
    await inOrganisation(first, (ctx) => reactivate(ctx, account.id, clock));
    clock.advance(minute);

    await expect(
      completeReset(linkDeps(), { token: reset.token, password }, clock),
    ).rejects.toBeInstanceOf(LinkInvalidError);
    await expect(openSetupLink(linkDeps(), setup.token, clock)).rejects.toBeInstanceOf(
      LinkInvalidError,
    );
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ id: account.id, state: 'active', password_hash: null }),
    ]);
    expect(await ownerRows('sessions', first)).toEqual([]);
  });

  it('lets the reactivated account sign in again: a session is made for it', async () => {
    const [first] = await twoOrganisations();
    const account = await practitioner(first, { state: 'deactivated' });
    const clock = testClock(moment);

    const session = await inOrganisation(first, async (ctx) => {
      await reactivate(ctx, account.id, clock);
      return createSession(
        ctx,
        { ...organisationSource(first), account: { id: account.id } },
        'second_step',
        {},
        clock,
      );
    });

    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({ id: session.id, account_id: account.id }),
    ]);
  });

  it.each(['invited', 'active', 'withdrawn'] as const)(
    'refuses an account that is %s with a conflict and changes nothing',
    async (state) => {
      const [first] = await twoOrganisations();
      const account = await practitioner(first, { state });
      await makePasswordReset(account, { createdAt: earlier, expiresAt: inAnHour });
      await makeSecondStepLink(account, { createdAt: earlier, expiresAt: inAnHour });
      await makeSession(account, { expiresAt: inAWeek });
      const before = await rowsOf(first);

      const refused = inOrganisation(first, (ctx) =>
        reactivate(ctx, account.id, testClock(moment)),
      );

      await expect(refused).rejects.toBeInstanceOf(ConflictError);
      expect(await rowsOf(first)).toEqual(before);
    },
  );

  it("refuses a deactivated account of the second organisation with a conflict, and changes nothing of that organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const { account } = await deactivatedWithLinks(second);
    const before = await rowsOf(second);

    const refused = inOrganisation(first, (ctx) => reactivate(ctx, account.id, testClock(moment)));

    await expect(refused).rejects.toBeInstanceOf(ConflictError);
    expect(await rowsOf(second)).toEqual(before);
  });

  it('leaves the account deactivated when ending its links fails, since both are one transaction', async () => {
    const [first] = await twoOrganisations();
    const { account, setup } = await deactivatedWithLinks(first);
    const before = await rowsOf(first);
    // Another transaction holds the setup link's row, so the statement that ends it cannot run.
    const holder = await workerOwnerPool().connect();
    try {
      await holder.query('begin');
      await holder.query('select id from second_step_links where id = $1 for update', [setup.id]);

      const failed = inOrganisation(first, async (ctx) => {
        await ctx.tx.execute(sql`set local lock_timeout = '200ms'`);
        await reactivate(ctx, account.id, testClock(moment));
      });

      await expect(failed).rejects.toMatchObject({ cause: { code: '55P03' } });
    } finally {
      await holder.query('rollback');
      holder.release();
    }
    expect(await rowsOf(first)).toEqual(before);
  });
});

describe('resetActiveSecondStep', () => {
  const confirmedSecondStep = {
    // 20 bytes: the library that makes the codes refuses a secret of fewer than 16.
    secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
    confirmedAt: longAgo,
  };

  /** A practitioner in `state` with a confirmed second step, a recovery code, a session and an open setup link. */
  async function withSecondStep(organisation: Organisation, state: Account['state'] = 'active') {
    const account = await practitioner(organisation, { state, secondStep: confirmedSecondStep });
    await makeRecoveryCode(account);
    const session = await makeSession(account, { expiresAt: inAWeek });
    const link = await makeSecondStepLink(account, { createdAt: earlier, expiresAt: inAnHour });
    return { account, session, link };
  }

  /** `rowsOf`, with the organisation's recovery codes beside the rest. */
  async function everythingOf(organisation: Organisation): Promise<Record<string, unknown[]>> {
    return {
      ...(await rowsOf(organisation)),
      recovery_codes: await ownerRows('recovery_codes', organisation),
    };
  }

  it("clears an active account's second step, removes its recovery codes and ends its sessions and open setup link at the clock's time, leaving another account and the second organisation as they were", async () => {
    const [first, second] = await twoOrganisations();
    const { account, session, link } = await withSecondStep(first);
    const sibling = await withSecondStep(first);
    await withSecondStep(second);
    const before = await everythingOf(second);

    await inOrganisation(first, (ctx) => resetActiveSecondStep(ctx, account.id, testClock(moment)));

    expect(await ownerRow('accounts', account.id)).toMatchObject({
      state: 'active',
      second_step_secret: null,
      second_step_key_id: null,
      second_step_confirmed_at: null,
      second_step_last_counter: null,
    });
    expect(await ownerRow('sessions', session.id)).toMatchObject({ ended_at: moment });
    expect(await ownerRow('second_step_links', link.id)).toMatchObject({
      ended_at: moment,
      used_at: null,
    });
    expect(await ownerRows('recovery_codes', first)).toEqual([
      expect.objectContaining({ account_id: sibling.account.id }),
    ]);
    expect(await ownerRow('accounts', sibling.account.id)).toMatchObject({
      second_step_confirmed_at: longAgo,
    });
    expect(await ownerRow('sessions', sibling.session.id)).toMatchObject({ ended_at: null });
    expect(await everythingOf(second)).toEqual(before);
  });

  it.each(['invited', 'withdrawn', 'deactivated'] as const)(
    'refuses an account that is %s with a conflict and changes nothing',
    async (state) => {
      const [first] = await twoOrganisations();
      const { account } = await withSecondStep(first, state);
      const before = await everythingOf(first);

      const refused = inOrganisation(first, (ctx) =>
        resetActiveSecondStep(ctx, account.id, testClock(moment)),
      );

      await expect(refused).rejects.toBeInstanceOf(ConflictError);
      expect(await everythingOf(first)).toEqual(before);
    },
  );

  it("refuses an active account of the second organisation with a conflict, and changes nothing of that organisation's", async () => {
    const [first, second] = await twoOrganisations();
    const { account } = await withSecondStep(second);
    const before = await everythingOf(second);

    const refused = inOrganisation(first, (ctx) =>
      resetActiveSecondStep(ctx, account.id, testClock(moment)),
    );

    await expect(refused).rejects.toBeInstanceOf(ConflictError);
    expect(await everythingOf(second)).toEqual(before);
  });

  it.each([
    ['deactivated', "update accounts set state = 'deactivated' where id = $1"],
    ['withdrawn', "update accounts set state = 'withdrawn' where id = $1"],
  ] as const)(
    "reads the state under the account's lock: a reset that waits for the row while another transaction makes the account %s answers a conflict once that one commits, and resets nothing",
    async (state, statement) => {
      const [first] = await twoOrganisations();
      const { account } = await withSecondStep(first);
      const before = await everythingOf(first);

      const [outcome] = await whileAccountRowIsHeld(
        account.id,
        [
          () =>
            inOrganisation(first, (ctx) =>
              resetActiveSecondStep(ctx, account.id, testClock(moment)),
            ).then(
              () => 'reset',
              (error: unknown) => error,
            ),
        ],
        (holder) => holder.query(statement, [account.id]),
      );

      expect(outcome).toBeInstanceOf(ConflictError);
      expect(await everythingOf(first)).toEqual({
        ...before,
        accounts: before.accounts?.map((row) =>
          (row as { id: string }).id === account.id ? { ...(row as object), state } : row,
        ),
      });
    },
  );
});
