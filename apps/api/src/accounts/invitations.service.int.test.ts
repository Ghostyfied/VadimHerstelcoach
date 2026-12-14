import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  impatientDatabase,
  inHostContext,
  inOrganisation,
  organisationSource,
  ownerRow,
  ownerRows,
  refusal,
  refusedInAFailedHostTransaction,
  refusedInAFailedTransaction,
  untilALockIsAwaited,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  makeAccount,
  makeInvitation,
  type Organisation,
  twoOrganisations,
} from '../../test-support/factories.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type OwnerChangeScope, type PractitionerScope } from '../access/authorise.ts';
import { isTokenText, newToken, tokenHash } from '../access/tokens.ts';
import type { OrganisationContext } from '../db/database.ts';
import type { HostContext } from '../db/host-context.ts';
import { createIdentity } from '../db/identity.ts';
import {
  ConflictError,
  EmailUnavailableError,
  InvalidInputError,
  LinkInvalidError,
  NotFoundError,
  PasswordTooCommonError,
} from '../errors.ts';
import {
  acceptInvitation,
  createInvitedAccount,
  createInvitedOwner,
  type InvitedAccountInput,
  inspectInvitation,
  inviteAccount,
  isNewClient,
  issueNewInvitation,
  NewClient,
} from './invitations.service.ts';
import { passwordSlots, verify } from './passwords.ts';

const earlier = new Date('2026-12-11T08:00:00.000Z');
const moment = new Date('2026-12-11T09:00:00.000Z');
const inSevenDays = new Date('2026-12-18T09:00:00.000Z');
const inAWeek = inSevenDays;
const password = 'paars-konijn-zingt-41';

type Row = { readonly id: string };
type EitherContext = OrganisationContext | HostContext;

const deps = () => ({ db: workerDatabase(), identity: createIdentity(workerAppPool()) });

/** Runs a service under the organisation context of `organisation`, or under a host context. */
const within = {
  'the organisation context': <T>(organisation: Row, run: (ctx: EitherContext) => Promise<T>) =>
    inOrganisation(organisation, run),
  'a host context': <T>(_organisation: Row, run: (ctx: EitherContext) => Promise<T>) =>
    inHostContext(run),
};
const eitherContext = ['the organisation context', 'a host context'] as const;

const practitioner = (email: string): Extract<InvitedAccountInput, { role: 'practitioner' }> => ({
  email,
  name: 'Kim Proef',
  role: 'practitioner',
  roleLabel: 'technique_analyst',
  language: 'en',
});

const client = (email: string): InvitedAccountInput => ({
  email,
  name: 'Robin Proef',
  role: 'client',
  language: 'nl',
});

const nothingStored = { accounts: [], invitations: [], sessions: [] };

/** Every account, invitation and session of an organisation, every column, as the owner sees them. */
async function rowsOf(organisation: Row): Promise<Record<string, unknown[]>> {
  return {
    accounts: await ownerRows('accounts', organisation),
    invitations: await ownerRows('invitations', organisation),
    sessions: await ownerRows('sessions', organisation),
  };
}

/** What is written to the process's output and console while a test runs. */
function captureOutput(): { text: () => string } {
  const spies = [
    vi.spyOn(process.stdout, 'write'),
    vi.spyOn(process.stderr, 'write'),
    ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method),
    ),
  ];
  return {
    text: () =>
      spies.flatMap((spy) => spy.mock.calls.flat().map((part) => String(part))).join('\n'),
  };
}

/** Every text an error carries: its message, its stack, its own properties and its cause's. */
function textsOf(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const own = Object.getOwnPropertyNames(error).map((name) =>
    String((error as unknown as Record<string, unknown>)[name]),
  );
  return [error.message, String(error.stack), ...own, String(error.cause)].join('\n');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createInvitedAccount', () => {
  it('makes an invited account and its first link, valid for 7 days, and returns the token once', async () => {
    const [first, second] = await twoOrganisations();
    const before = await rowsOf(second);

    const made = await inOrganisation(first, (ctx) =>
      createInvitedAccount(
        ctx,
        organisationSource(first),
        practitioner('kim@example.test'),
        testClock(moment),
      ),
    );

    expect(isTokenText(made.token)).toBe(true);
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({
        id: made.accountId,
        organisation_id: first.id,
        role_label: 'technique_analyst',
        is_owner: false,
        state: 'invited',
      }),
    ]);
    expect(await ownerRows('invitations', first)).toEqual([
      expect.objectContaining({
        organisation_id: first.id,
        account_id: made.accountId,
        token_hash: tokenHash(made.token),
        expires_at: inSevenDays,
        used_at: null,
        ended_at: null,
      }),
    ]);
    expect(await rowsOf(second)).toEqual(before);
  });

  it('makes a client without a role label', async () => {
    const [first] = await twoOrganisations();

    await inOrganisation(first, (ctx) =>
      createInvitedAccount(
        ctx,
        organisationSource(first),
        client('robin@example.test'),
        testClock(moment),
      ),
    );

    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ role: 'client', role_label: null, language: 'nl' }),
    ]);
  });

  it('makes under a host context, with two organisations present, the account in the organisation it was told, and never an owner', async () => {
    const [first, second] = await twoOrganisations();
    const before = await rowsOf(first);

    const made = await inHostContext((ctx) =>
      createInvitedAccount(
        ctx,
        organisationSource(second),
        practitioner('kim@example.test'),
        testClock(moment),
      ),
    );

    expect(await rowsOf(first)).toEqual(before);
    expect(await ownerRows('accounts', second)).toEqual([
      expect.objectContaining({ id: made.accountId, organisation_id: second.id, is_owner: false }),
    ]);
    expect(await ownerRows('invitations', second)).toEqual([
      expect.objectContaining({
        organisation_id: second.id,
        account_id: made.accountId,
        token_hash: tokenHash(made.token),
      }),
    ]);
  });

  describe('for an address that already has an account', () => {
    const taken = 'taken@example.test';

    it.each([
      ['in this organisation', 0],
      ['in another organisation', 1],
    ])(
      'answers email_unavailable for one %s, the same way, and stores nothing',
      async (_where, index) => {
        const [first, second] = await twoOrganisations();
        await makeAccount([first, second][index] as Row, { email: taken });
        const before = { first: await rowsOf(first), second: await rowsOf(second) };

        const refused = await inOrganisation(first, (ctx) =>
          createInvitedAccount(
            ctx,
            organisationSource(first),
            client(' Taken@Example.test'),
            testClock(moment),
          ),
        ).catch((error: unknown) => error);

        expect(refused).toBeInstanceOf(EmailUnavailableError);
        expect(refused).toMatchObject({
          code: 'email_unavailable',
          message: 'The address is not available.',
        });
        expect(refused).not.toHaveProperty('cause');
        expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
      },
    );

    // Under a host context: the owner role is the one the database shows the refused address to.
    it('holds neither the address nor any value of the failed statement in what it throws or logs', async () => {
      const [first, second] = await twoOrganisations();
      await makeAccount(second, { email: taken });
      const output = captureOutput();

      const refused = await inHostContext((ctx) =>
        createInvitedAccount(
          ctx,
          organisationSource(first),
          { ...client(taken), name: 'Unieke Naam Proef' },
          testClock(moment),
        ),
      ).catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(EmailUnavailableError);
      const carried = `${textsOf(refused)}\n${output.text()}`;
      for (const value of [taken, 'Unieke Naam Proef', first.id, 'accounts_email_unique']) {
        expect(carried).not.toContain(value);
      }
    });
  });

  it('passes on as it is a database error that is not about the address', async () => {
    const refused = await inHostContext((ctx) =>
      createInvitedAccount(
        ctx,
        organisationSource({ id: randomUUID() }),
        client('robin@example.test'),
        testClock(moment),
      ),
    ).catch((error: unknown) => error);

    expect(refused).not.toBeInstanceOf(EmailUnavailableError);
    expect(refused).toMatchObject({ cause: { code: '23503' } });
  });

  it.each([
    ['trimmed and lower-cased', '  Robin.Proef@Example.TEST ', 'robin.proef@example.test'],
    ['with a tag after a plus', 'robin+fysio@example.test', 'robin+fysio@example.test'],
    ['on a host without a dot', 'robin@localhost', 'robin@localhost'],
    [
      'on a host with a hyphen and a number',
      'robin@praktijk-1.example',
      'robin@praktijk-1.example',
    ],
    ['of 254 characters', `${'a'.repeat(241)}@example.test`, `${'a'.repeat(241)}@example.test`],
  ])('stores an address %s in its one form', async (_kind, email, stored) => {
    const [first] = await twoOrganisations();

    await inOrganisation(first, (ctx) =>
      createInvitedAccount(ctx, organisationSource(first), client(email), testClock(moment)),
    );

    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ email: stored }),
    ]);
  });

  it.each([
    ['no @', 'robin.example.test'],
    ['a line break', 'robin@example.test\nBcc: eve@example.test'],
    ['letters outside ASCII, a capital among them', 'Émile@voorbeeld.test'],
    ['a host outside ASCII', 'robin@bücher.test'],
    ['255 characters', `${'a'.repeat(242)}@example.test`],
    ['a dot at the start of the part before the @', '.robin@example.test'],
    ['a dot at the end of the part before the @', 'robin.@example.test'],
    ['two dots in a row before the @', 'robin..proef@example.test'],
    ['a dot at the end of the host', 'robin@example.test.'],
    ['two dots in a row in the host', 'robin@example..test'],
    ['a host of numbers alone', 'robin@192.0.2.7'],
    ['a host label that starts with a hyphen', 'robin@-example.test'],
    ['an underscore in the host', 'robin@exam_ple.test'],
  ])('refuses an address with %s as invalid_input, and stores nothing', async (_kind, email) => {
    const [first] = await twoOrganisations();

    const refused = inOrganisation(first, (ctx) =>
      createInvitedAccount(ctx, organisationSource(first), client(email), testClock(moment)),
    );

    await expect(refused).rejects.toBeInstanceOf(InvalidInputError);
    expect(await rowsOf(first)).toEqual(nothingStored);
  });

  it.each([
    ['100 letters', 'a'.repeat(100)],
    ['100 letters that each take two code units', '\u{1d49c}'.repeat(100)],
    ['a zero-width joiner between letters', 'Kim‍Proef'],
  ])('stores a name of %s', async (_kind, name) => {
    const [first] = await twoOrganisations();

    await inOrganisation(first, (ctx) =>
      createInvitedAccount(
        ctx,
        organisationSource(first),
        { ...client('robin@example.test'), name },
        testClock(moment),
      ),
    );

    expect(await ownerRows('accounts', first)).toEqual([expect.objectContaining({ name })]);
  });

  it.each([
    ['101 letters', 'a'.repeat(101)],
    ['101 letters that each take two code units', '\u{1d49c}'.repeat(101)],
    ['nothing', ''],
    ['spaces only', '   '],
    ['a zero-width space and no letter or digit', '​'],
    ['a soft hyphen and no letter or digit', '­'],
    ['a line break', 'Kim\nProef'],
    ['a NUL character', 'Kim\u0000Proef'],
    ['a control character of the second range', 'Kim\u0085Proef'],
    ['a line separator', 'Kim Proef'],
    ['a character that turns the direction of text', 'Kim‮Proef'],
    ['an Arabic letter mark', 'Kim؜Proef'],
    ['a direction isolate', 'Kim⁦Proef'],
  ])('refuses a name of %s as invalid_input, and stores nothing', async (_kind, name) => {
    const [first] = await twoOrganisations();

    const refused = inOrganisation(first, (ctx) =>
      createInvitedAccount(
        ctx,
        organisationSource(first),
        { ...client('robin@example.test'), name },
        testClock(moment),
      ),
    );

    await expect(refused).rejects.toBeInstanceOf(InvalidInputError);
    expect(await rowsOf(first)).toEqual(nothingStored);
  });
});

describe('createInvitedOwner', () => {
  it('makes under a host context an invited practitioner with the owner mark, and its first link', async () => {
    const [first, second] = await twoOrganisations();
    const before = await rowsOf(first);

    const made = await inHostContext((ctx) =>
      createInvitedOwner(
        ctx,
        organisationSource(second),
        practitioner('owner@example.test'),
        testClock(moment),
      ),
    );

    expect(await rowsOf(first)).toEqual(before);
    expect(await ownerRows('accounts', second)).toEqual([
      expect.objectContaining({
        id: made.accountId,
        organisation_id: second.id,
        role: 'practitioner',
        is_owner: true,
        state: 'invited',
      }),
    ]);
    expect(await ownerRows('invitations', second)).toEqual([
      expect.objectContaining({ account_id: made.accountId, token_hash: tokenHash(made.token) }),
    ]);
  });

  it('is refused by the compiler for an organisation context, and at run time for one cast to a host context: nothing is stored', async () => {
    const [first] = await twoOrganisations();
    const input = practitioner('owner@example.test');

    const refused = inOrganisation(first, async (ctx) => {
      const clock = testClock(moment);
      // @ts-expect-error -- an organisation context is not a host context
      const misuse = () => createInvitedOwner(ctx, organisationSource(first), input, clock);
      expect(misuse).toBeTypeOf('function');
      return createInvitedOwner(
        ctx as unknown as HostContext,
        organisationSource(first),
        input,
        clock,
      );
    });

    await expect(refused).rejects.toThrow('An owner is made only under a host context.');
    expect(await rowsOf(first)).toEqual(nothingStored);
  });
});

/**
 * The owner of `organisation`, whose last code was accepted at `moment`, and a practitioner of it,
 * with the scopes the two services invite under: the owner's for a change, the practitioner's own.
 */
async function invitingScopes(organisation: Organisation) {
  const clock = testClock(moment);
  const owner = actorOf(await signInAs(organisation, 'owner', { clock, secondStepAt: moment }));
  const colleague = actorOf(await signInAs(organisation, 'practitioner', { clock }));
  return {
    owner,
    ownerChange: authorise.ownerChange(owner, clock),
    practitioner: authorise.practitioner(colleague),
  };
}

const clientInput = (email: string) => ({ ...client(email), role: 'client' }) as const;

/**
 * What `work` threw in a transaction of the organisation, and what the database then answered a
 * further statement in that transaction with: the code of its refusal, or `went on`. The
 * transaction is rolled back.
 */
async function refusedThenTried(
  organisation: Row,
  work: (ctx: OrganisationContext) => Promise<unknown>,
): Promise<{ refused: unknown; after: unknown }> {
  const rolledBack = new Error('Rolled back on purpose.');
  let outcome: { refused: unknown; after: unknown } = { refused: undefined, after: undefined };
  await inOrganisation(organisation, async (ctx) => {
    const refused = await work(ctx).then(
      () => undefined,
      (error: unknown) => error,
    );
    const after = await refusal(ctx.tx.execute(sql`select 1`)).then(
      (answer) => answer.code,
      () => 'went on',
    );
    outcome = { refused, after };
    throw rolledBack;
  }).catch((error: unknown) => {
    if (error !== rolledBack) {
      throw error;
    }
  });
  return outcome;
}

/** The accounts and invitations the organisation's own transaction reads, every column. */
async function seenIn(ctx: OrganisationContext) {
  const accountRows = await ctx.tx.execute(sql`select * from accounts order by id`);
  const invitationRows = await ctx.tx.execute(sql`select * from invitations order by id`);
  return { accounts: accountRows.rows, invitations: invitationRows.rows };
}

/**
 * What `work` threw in a transaction of the organisation, with the rows that transaction itself
 * read before the call and after the refusal — while it was still open, so that a write made
 * before the refusal shows, which the rollback of a thrown error would have hidden.
 */
function refusedAndSeen(organisation: Row, work: (ctx: OrganisationContext) => Promise<unknown>) {
  return inOrganisation(organisation, async (ctx) => {
    const before = await seenIn(ctx);
    const refused = await work(ctx).then(
      () => undefined,
      (error: unknown) => error,
    );
    return { refused, before, after: await seenIn(ctx) };
  });
}

/** All that a caller can tell of a refusal: its class, code, message, cause and the transaction. */
function seenOf({ refused, after }: { refused: unknown; after: unknown }) {
  return {
    class: refused instanceof Error ? refused.constructor.name : String(refused),
    code: (refused as { code?: unknown } | undefined)?.code,
    message: refused instanceof Error ? refused.message : undefined,
    hasCause: typeof refused === 'object' && refused !== null && 'cause' in refused,
    after,
  };
}

describe('inviteAccount', () => {
  it("invites a new practitioner under the owner's change scope: an invited account and its first link, valid for 7 days, the account's id, the token and the recipient, and no NewClient; the second organisation as it was", async () => {
    const [first, second] = await twoOrganisations();
    const { ownerChange } = await invitingScopes(first);
    const before = await rowsOf(second);

    const invited = await inOrganisation(first, (ctx) =>
      inviteAccount(ctx, ownerChange, practitioner(' Kim@Example.test '), testClock(moment)),
    );

    expect(invited).toEqual({
      accountId: expect.any(String),
      token: expect.any(String),
      recipient: { email: 'kim@example.test', name: 'Kim Proef', language: 'en' },
    });
    expect(isTokenText(invited.token)).toBe(true);
    expect(
      (await ownerRows('accounts', first)).filter((row) => row.id === invited.accountId),
    ).toEqual([
      expect.objectContaining({
        organisation_id: first.id,
        email: 'kim@example.test',
        name: 'Kim Proef',
        role: 'practitioner',
        role_label: 'technique_analyst',
        language: 'en',
        is_owner: false,
        state: 'invited',
        password_hash: null,
      }),
    ]);
    expect(await ownerRows('invitations', first)).toEqual([
      expect.objectContaining({
        account_id: invited.accountId,
        token_hash: tokenHash(invited.token),
        expires_at: inSevenDays,
        used_at: null,
        ended_at: null,
      }),
    ]);
    expect(await rowsOf(second)).toEqual(before);
  });

  it("invites a new client under a practitioner's scope, and gives a NewClient of the client's id and the organisation's id, a new client in the transaction that created it", async () => {
    const [first, second] = await twoOrganisations();
    const scopes = await invitingScopes(first);
    const before = await rowsOf(second);

    const { invited, isNewHere } = await inOrganisation(first, async (ctx) => {
      const given = await inviteAccount(
        ctx,
        scopes.practitioner,
        clientInput('robin@example.test'),
        testClock(moment),
      );
      return { invited: given, isNewHere: isNewClient(given.newClient, ctx) };
    });

    expect(invited).toEqual({
      accountId: expect.any(String),
      token: expect.any(String),
      recipient: { email: 'robin@example.test', name: 'Robin Proef', language: 'nl' },
      newClient: expect.any(NewClient),
    });
    expect({ ...invited.newClient }).toEqual({
      clientId: invited.accountId,
      organisationId: first.id,
    });
    expect(Object.isFrozen(invited.newClient)).toBe(true);
    expect(isNewHere).toBe(true);
    expect(
      (await ownerRows('accounts', first)).filter((row) => row.id === invited.accountId),
    ).toEqual([expect.objectContaining({ role: 'client', role_label: null, state: 'invited' })]);
    expect(await ownerRows('invitations', first)).toEqual([
      expect.objectContaining({
        account_id: invited.accountId,
        token_hash: tokenHash(invited.token),
      }),
    ]);
    expect(await rowsOf(second)).toEqual(before);
  });

  it("reopens a withdrawn practitioner of the caller's organisation, invited again as a practitioner: invited, with the new name, role label and language, a new link, and the earlier links ended — an earlier one is no longer accepted", async () => {
    const [first, second] = await twoOrganisations();
    const { ownerChange } = await invitingScopes(first);
    const withdrawn = await makeAccount(first, {
      role: 'practitioner',
      email: 'kim@example.test',
      name: 'Kim Vroeger',
      roleLabel: 'physio',
      language: 'nl',
      state: 'withdrawn',
    });
    const earlierLink = await makeInvitation(withdrawn, { expiresAt: inAWeek });
    const before = await rowsOf(second);

    const invited = await inOrganisation(first, (ctx) =>
      inviteAccount(
        ctx,
        ownerChange,
        { ...practitioner(' KIM@example.test'), name: 'Kim Terug' },
        testClock(moment),
      ),
    );

    expect(invited).toEqual({
      accountId: withdrawn.id,
      token: expect.any(String),
      recipient: { email: 'kim@example.test', name: 'Kim Terug', language: 'en' },
    });
    expect(
      (await ownerRows('accounts', first)).filter((row) => row.email === 'kim@example.test'),
    ).toEqual([
      expect.objectContaining({
        id: withdrawn.id,
        name: 'Kim Terug',
        role_label: 'technique_analyst',
        language: 'en',
        state: 'invited',
      }),
    ]);
    expect(await ownerRows('invitations', first)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: earlierLink.id, ended_at: moment }),
        expect.objectContaining({
          account_id: withdrawn.id,
          token_hash: tokenHash(invited.token),
          expires_at: inSevenDays,
          ended_at: null,
        }),
      ]),
    );
    expect(await ownerRows('invitations', first)).toHaveLength(2);
    await expect(
      acceptInvitation(deps(), { token: earlierLink.token, password }, testClock(moment)),
    ).rejects.toBeInstanceOf(LinkInvalidError);
    expect(await inspectInvitation(deps(), invited.token, testClock(moment))).toEqual({
      name: 'Kim Terug',
      language: 'en',
    });
    expect(await rowsOf(second)).toEqual(before);
  });

  describe('for an address that has an account it does not reopen', () => {
    const taken = 'taken@example.test';
    const asPractitioner = 'as a practitioner';
    const asClient = 'as a client';

    const here = 0;
    const elsewhere = 1;

    it.each([
      ['a client of this organisation', asClient, here, { role: 'client' }],
      ['a client of this organisation', asPractitioner, here, { role: 'client' }],
      [
        'a withdrawn client of this organisation',
        asClient,
        here,
        { role: 'client', state: 'withdrawn' },
      ],
      [
        'a withdrawn client of this organisation',
        asPractitioner,
        here,
        { role: 'client', state: 'withdrawn' },
      ],
      [
        'an active practitioner of this organisation',
        asPractitioner,
        here,
        { role: 'practitioner' },
      ],
      [
        'an invited practitioner of this organisation',
        asPractitioner,
        here,
        { role: 'practitioner', state: 'invited' },
      ],
      [
        'a deactivated practitioner of this organisation',
        asPractitioner,
        here,
        { role: 'practitioner', state: 'deactivated' },
      ],
      ['the owner of this organisation', asPractitioner, here, 'the owner'],
      [
        'the owner of this organisation, were the owner ever withdrawn',
        asPractitioner,
        here,
        'the owner, withdrawn',
      ],
      [
        'a withdrawn practitioner of this organisation who holds a password',
        asPractitioner,
        here,
        { role: 'practitioner', state: 'withdrawn', password: 'een lang genoeg wachtwoord' },
      ],
      [
        'a withdrawn practitioner of this organisation who holds a second-step secret',
        asPractitioner,
        here,
        {
          role: 'practitioner',
          state: 'withdrawn',
          secondStep: { secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', confirmedAt: earlier },
        },
      ],
      [
        'a withdrawn practitioner of this organisation',
        asClient,
        here,
        { role: 'practitioner', state: 'withdrawn' },
      ],
      [
        'a withdrawn practitioner of another organisation',
        asPractitioner,
        elsewhere,
        { role: 'practitioner', state: 'withdrawn' },
      ],
      [
        'an active practitioner of another organisation',
        asPractitioner,
        elsewhere,
        { role: 'practitioner' },
      ],
      ['a client of another organisation', asClient, elsewhere, { role: 'client' }],
    ] as const)(
      'answers the address of %s, invited %s, with email_unavailable, alike in every case, the transaction ended as by a refused statement, and changes nothing',
      async (_holder, as, index, fields) => {
        const [first, second] = await twoOrganisations();
        const scopes = await invitingScopes(first);
        if (fields === 'the owner, withdrawn') {
          await workerOwnerPool().query("update accounts set state = 'withdrawn' where id = $1", [
            scopes.owner.account.id,
          ]);
        }
        const address =
          typeof fields === 'string'
            ? String((await ownerRow('accounts', scopes.owner.account.id))?.email)
            : (await makeAccount([first, second][index] as Row, { ...fields, email: taken })).email;
        const before = { first: await rowsOf(first), second: await rowsOf(second) };

        const outcome = await refusedThenTried(first, (ctx) =>
          as === asClient
            ? inviteAccount(ctx, scopes.practitioner, clientInput(address), testClock(moment))
            : inviteAccount(ctx, scopes.ownerChange, practitioner(address), testClock(moment)),
        );

        expect(outcome.refused).toBeInstanceOf(EmailUnavailableError);
        expect(seenOf(outcome)).toEqual({
          class: 'EmailUnavailableError',
          code: 'email_unavailable',
          message: 'The address is not available.',
          hasCause: false,
          after: '25P02',
        });
        expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
      },
    );
  });

  it.each([
    ['an address it would not store', { email: 'kim@example..test' }],
    ['a name it would not store', { name: 'Kim\nProef' }],
  ])(
    "refuses %s as invalid_input before any query, also for a withdrawn practitioner's address",
    async (_what, change) => {
      const [first] = await twoOrganisations();
      const { ownerChange } = await invitingScopes(first);
      await makeAccount(first, {
        role: 'practitioner',
        email: 'kim@example.test',
        state: 'withdrawn',
      });

      const refused = await refusedInAFailedTransaction(first, (ctx) =>
        inviteAccount(
          ctx,
          ownerChange,
          { ...practitioner('kim@example.test'), ...change },
          testClock(moment),
        ),
      );

      expect(refused).toBeInstanceOf(InvalidInputError);
    },
  );

  it("refuses, before any query, a scope that is not the real one its role is invited under: for a practitioner anything but the owner's change scope — a practitioner's own scope, a plain source, a copy of either scope, the owner's scope for reading — and for a client anything but a practitioner's scope", async () => {
    const [first] = await twoOrganisations();
    const scopes = await invitingScopes(first);
    const neither: unknown[] = [
      organisationSource(first),
      { ...scopes.practitioner },
      { ...scopes.ownerChange },
      authorise.owner(scopes.owner),
    ];
    const clock = testClock(moment);
    const refusals: unknown[] = [];

    for (const source of [scopes.practitioner, ...neither]) {
      refusals.push(
        await refusedInAFailedTransaction(first, (ctx) =>
          inviteAccount(ctx, source as OwnerChangeScope, practitioner('kim@example.test'), clock),
        ),
      );
    }
    for (const source of [scopes.ownerChange, ...neither]) {
      refusals.push(
        await refusedInAFailedTransaction(first, (ctx) =>
          inviteAccount(ctx, source as PractitionerScope, clientInput('robin@example.test'), clock),
        ),
      );
    }

    expect(
      refusals.map((refused) => (refused instanceof Error ? refused.message : 'answered')),
    ).toEqual(Array(10).fill('Not the scope this invitation is made under.'));
    await inOrganisation(first, async (ctx) => {
      const kim = practitioner('kim@example.test');
      const robin = clientInput('robin@example.test');
      // @ts-expect-error -- a practitioner is invited under the owner's change scope
      const asAPractitioner = () => inviteAccount(ctx, scopes.practitioner, kim, clock);
      // @ts-expect-error -- a client is invited under a practitioner's scope
      const asTheOwner = () => inviteAccount(ctx, scopes.ownerChange, robin, clock);
      expect([asAPractitioner, asTheOwner]).toHaveLength(2);
    });
  });

  it.each([
    ['a new account', 'invited'],
    ["a withdrawn practitioner's address", 'withdrawn'],
  ] as const)(
    "refuses, for %s, a scope of another organisation than the context's, and stores nothing in either",
    async (_what, state) => {
      const [first, second] = await twoOrganisations();
      const scopesOfSecond = await invitingScopes(second);
      if (state === 'withdrawn') {
        await makeAccount(first, { role: 'practitioner', email: 'kim@example.test', state });
      }
      const before = { first: await rowsOf(first), second: await rowsOf(second) };

      const outcome = await refusedThenTried(first, (ctx) =>
        inviteAccount(
          ctx,
          scopesOfSecond.ownerChange,
          practitioner('kim@example.test'),
          testClock(moment),
        ),
      );

      // The row-level policy's check refuses the row that names the other organisation.
      const database = await refusal(Promise.reject(outcome.refused));
      expect({ code: database.code, after: outcome.after }).toEqual({
        code: '42501',
        after: '25P02',
      });
      expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
    },
  );

  it('is refused by the compiler for a host context, and at run time, before any query, for one cast to an organisation context: nothing is stored', async () => {
    const [first, second] = await twoOrganisations();
    const { ownerChange } = await invitingScopes(first);
    const before = { first: await rowsOf(first), second: await rowsOf(second) };
    const input = practitioner('kim@example.test');
    const clock = testClock(moment);

    const refused = await refusedInAFailedHostTransaction((ctx) => {
      // @ts-expect-error -- a host context is not an organisation context
      const misuse = () => inviteAccount(ctx, ownerChange, input, clock);
      expect(misuse).toBeTypeOf('function');
      return inviteAccount(ctx as unknown as OrganisationContext, ownerChange, input, clock);
    });

    expect(refused).toBeInstanceOf(Error);
    expect((refused as Error).message).toBe(
      'An invitation is made only under an organisation context.',
    );
    expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
  });
});

describe('NewClient', () => {
  /** A client invited by a practitioner of the first of two organisations, in `ctx`. */
  async function newClientIn(ctx: OrganisationContext, scope: PractitionerScope, email: string) {
    const { newClient } = await inviteAccount(ctx, scope, clientInput(email), testClock(moment));
    return newClient;
  }

  it('is told from a copy and from an object with its fields, and cannot be made by constructing the class', async () => {
    const [first] = await twoOrganisations();
    const scopes = await invitingScopes(first);
    const refusalText = 'Only inviteAccount makes a new client.';

    await inOrganisation(first, async (ctx) => {
      const made = await newClientIn(ctx, scopes.practitioner, 'robin@example.test');
      const { clientId, organisationId } = made;

      expect(isNewClient(made, ctx)).toBe(true);
      expect(isNewClient({ ...made }, ctx)).toBe(false);
      expect(isNewClient({ clientId, organisationId }, ctx)).toBe(false);
      expect(isNewClient(Object.create(NewClient.prototype), ctx)).toBe(false);
      expect(isNewClient(scopes.practitioner, ctx)).toBe(false);
      expect(isNewClient(null, ctx)).toBe(false);
      expect(() => Reflect.construct(NewClient, [ctx.tx, clientId, organisationId])).toThrow(
        refusalText,
      );
      expect(() =>
        Reflect.construct(NewClient, [Symbol('inviteAccount'), ctx.tx, clientId, organisationId]),
      ).toThrow(refusalText);
      // @ts-expect-error -- an object with a new client's fields is not a NewClient
      const written: NewClient = { clientId, organisationId };
      expect(isNewClient(written, ctx)).toBe(false);
    });
  });

  it('is a new client only in the transaction that created the client: one kept from an earlier transaction, or given in another one still open, is refused', async () => {
    const [first] = await twoOrganisations();
    const scopes = await invitingScopes(first);
    const stale = await inOrganisation(first, (ctx) =>
      newClientIn(ctx, scopes.practitioner, 'robin@example.test'),
    );

    const [staleHere, ownHere, ownInTheOther] = await inOrganisation(first, async (ctx) => {
      const own = await newClientIn(ctx, scopes.practitioner, 'bo@example.test');
      const inTheOther = await inOrganisation(first, async (other) => isNewClient(own, other));
      return [isNewClient(stale, ctx), isNewClient(own, ctx), inTheOther] as const;
    });

    expect(staleHere).toBe(false);
    expect(ownHere).toBe(true);
    expect(ownInTheOther).toBe(false);
  });
});

describe('issueNewInvitation', () => {
  it.each(eitherContext)(
    "under %s, ends the account's open links, an expired one too, makes a new one in the account's organisation, valid for 7 days, and answers its token and the recipient",
    async (context) => {
      const [first, second] = await twoOrganisations();
      const account = await makeAccount(first, {
        state: 'invited',
        name: 'Robin Proef',
        language: 'en',
      });
      const open = await makeInvitation(account, { expiresAt: inAWeek });
      const expired = await makeInvitation(account, { expiresAt: earlier });
      const otherAccount = await makeAccount(second, { state: 'invited' });
      await makeInvitation(otherAccount, { expiresAt: inAWeek });
      const before = await rowsOf(second);

      const issued = await within[context](first, (ctx) =>
        issueNewInvitation(ctx, account.id, {}, testClock(moment)),
      );

      expect(issued).toEqual({
        token: expect.any(String),
        recipient: { email: account.email, name: 'Robin Proef', language: 'en' },
      });
      expect(await ownerRows('invitations', first)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: open.id, ended_at: moment }),
          expect.objectContaining({ id: expired.id, ended_at: moment }),
          expect.objectContaining({
            organisation_id: first.id,
            account_id: account.id,
            token_hash: tokenHash(issued.token),
            expires_at: inSevenDays,
            used_at: null,
            ended_at: null,
          }),
        ]),
      );
      expect(await ownerRows('invitations', first)).toHaveLength(3);
      expect(await ownerRows('accounts', first)).toEqual([
        expect.objectContaining({ id: account.id, email: account.email, state: 'invited' }),
      ]);
      expect(await rowsOf(second)).toEqual(before);
    },
  );

  it('changes the address to a corrected one, in its one form, beside the new link, and answers it as the recipient', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { state: 'invited', name: 'Robin Proef' });
    const open = await makeInvitation(account, { expiresAt: inAWeek });

    const issued = await inOrganisation(first, (ctx) =>
      issueNewInvitation(
        ctx,
        account.id,
        { correctedEmail: ' Corrected@Example.test ' },
        testClock(moment),
      ),
    );

    expect(issued.recipient).toEqual({
      email: 'corrected@example.test',
      name: 'Robin Proef',
      language: 'nl',
    });
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ id: account.id, email: 'corrected@example.test' }),
    ]);
    expect(await ownerRows('invitations', first)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: open.id, ended_at: moment }),
        expect.objectContaining({ token_hash: tokenHash(issued.token), ended_at: null }),
      ]),
    );
  });

  it.each([
    ['active', {}],
    ['active, with a corrected address', { correctedEmail: 'corrected@example.test' }],
    ['withdrawn', {}],
    ['deactivated', {}],
  ] as const)(
    'refuses an account that is %s as a conflict, and changes nothing',
    async (kind, options) => {
      const [first] = await twoOrganisations();
      const state = kind.startsWith('active') ? 'active' : (kind as 'withdrawn' | 'deactivated');
      const account = await makeAccount(first, { state });
      await makeInvitation(account, { expiresAt: inAWeek });
      const before = await rowsOf(first);

      const seen = await refusedAndSeen(first, (ctx) =>
        issueNewInvitation(ctx, account.id, options, testClock(moment)),
      );

      expect(seen.refused).toBeInstanceOf(ConflictError);
      expect(seen.after).toEqual(seen.before);
      expect(await rowsOf(first)).toEqual(before);
    },
  );

  it.each(eitherContext)(
    'under %s, answers email_unavailable for a corrected address another organisation has, and changes nothing',
    async (context) => {
      const [first, second] = await twoOrganisations();
      const account = await makeAccount(first, { state: 'invited' });
      await makeInvitation(account, { expiresAt: inAWeek });
      await makeAccount(second, { email: 'taken@example.test' });
      const before = { first: await rowsOf(first), second: await rowsOf(second) };

      const refused = await within[context](first, (ctx) =>
        issueNewInvitation(
          ctx,
          account.id,
          { correctedEmail: 'Taken@example.test' },
          testClock(moment),
        ),
      ).catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(EmailUnavailableError);
      expect(refused).not.toHaveProperty('cause');
      expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
    },
  );

  it.each([
    ['another account of this organisation', 0],
    ['an account of another organisation', 1],
  ])(
    'answers a corrected address that %s has with email_unavailable, alike in both cases, the transaction ended as by a refused statement, and changes nothing',
    async (_holder, index) => {
      const [first, second] = await twoOrganisations();
      const account = await makeAccount(first, { state: 'invited' });
      await makeInvitation(account, { expiresAt: inAWeek });
      await makeAccount([first, second][index] as Row, { email: 'taken@example.test' });
      const before = { first: await rowsOf(first), second: await rowsOf(second) };

      const outcome = await refusedThenTried(first, (ctx) =>
        issueNewInvitation(
          ctx,
          account.id,
          { correctedEmail: 'Taken@example.test' },
          testClock(moment),
        ),
      );

      expect(seenOf(outcome)).toEqual({
        class: 'EmailUnavailableError',
        code: 'email_unavailable',
        message: 'The address is not available.',
        hasCause: false,
        after: '25P02',
      });
      expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
    },
  );

  it('refuses a corrected address that is not one bare address as invalid_input, and changes nothing', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { state: 'invited' });
    await makeInvitation(account, { expiresAt: inAWeek });
    const before = await rowsOf(first);

    const seen = await refusedAndSeen(first, (ctx) =>
      issueNewInvitation(
        ctx,
        account.id,
        { correctedEmail: 'robin@example.test, eve@example.test' },
        testClock(moment),
      ),
    );

    expect(seen.refused).toBeInstanceOf(InvalidInputError);
    expect(seen.after).toEqual(seen.before);
    expect(await rowsOf(first)).toEqual(before);
  });

  it("answers not found through the organisation context for the other organisation's account, and changes nothing there", async () => {
    const [first, second] = await twoOrganisations();
    const other = await makeAccount(second, { state: 'invited' });
    await makeInvitation(other, { expiresAt: inAWeek });
    const before = await rowsOf(second);

    const seen = await refusedAndSeen(first, (ctx) =>
      issueNewInvitation(ctx, other.id, {}, testClock(moment)),
    );

    expect(seen.refused).toBeInstanceOf(NotFoundError);
    expect(seen.after).toEqual(seen.before);
    expect(await rowsOf(second)).toEqual(before);
    expect(await rowsOf(first)).toEqual(nothingStored);
  });
});

/** An invited account with one link, in the first of two organisations that each have one. */
async function invitedWithLink(
  fields: Parameters<typeof makeAccount>[1] = {},
  link: Partial<Parameters<typeof makeInvitation>[1]> = {},
) {
  const [first, second] = await twoOrganisations();
  const account = await makeAccount(first, {
    state: 'invited',
    name: 'Kim Proef',
    language: 'en',
    ...fields,
  });
  const invitation = await makeInvitation(account, { expiresAt: inAWeek, ...link });
  // The second organisation's invited account and link, which nothing here may reach.
  await makeInvitation(await makeAccount(second, { state: 'invited' }), { expiresAt: inAWeek });
  return { first, second, account, invitation };
}

describe('inspectInvitation', () => {
  it('answers the name and language alone for a usable link, and changes nothing', async () => {
    const { first, second, invitation } = await invitedWithLink();
    const before = { first: await rowsOf(first), second: await rowsOf(second) };

    const seen = await inspectInvitation(deps(), invitation.token, testClock(moment));

    expect(seen).toEqual({ name: 'Kim Proef', language: 'en' });
    expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
  });

  it.each([
    ['used', {}, { usedAt: earlier }],
    ['ended', {}, { endedAt: earlier }],
    ['expired at this very moment', {}, { expiresAt: moment }],
    ['expired before', {}, { expiresAt: earlier }],
    ['of an account that is active', { state: 'active' }, {}],
    ['of an account that is withdrawn', { state: 'withdrawn' }, {}],
    ['of an account that is deactivated', { state: 'deactivated' }, {}],
  ] as const)(
    'answers link_invalid for a link %s, and changes nothing',
    async (_kind, fields, link) => {
      const { first, invitation } = await invitedWithLink(fields, link);
      const before = await rowsOf(first);

      await expect(
        inspectInvitation(deps(), invitation.token, testClock(moment)),
      ).rejects.toBeInstanceOf(LinkInvalidError);
      expect(await rowsOf(first)).toEqual(before);
    },
  );

  it.each([
    ['a token no link has', newToken()],
    ['a token a character short', newToken().slice(1)],
  ])('answers link_invalid for %s', async (_kind, token) => {
    await expect(inspectInvitation(deps(), token, testClock(moment))).rejects.toBeInstanceOf(
      LinkInvalidError,
    );
  });
});

describe('acceptInvitation', () => {
  it("sets a client's password, uses the link, makes the account active and gives a full session, and leaves the other organisation as it was", async () => {
    const { first, second, account, invitation } = await invitedWithLink({ role: 'client' });
    const before = await rowsOf(second);

    const accepted = await acceptInvitation(
      deps(),
      { token: invitation.token, password },
      testClock(moment),
    );

    expect(accepted).toEqual({
      kind: 'full',
      email: account.email,
      session: {
        id: expect.any(String),
        token: expect.any(String),
        expiresAt: new Date('2027-03-11T09:00:00.000Z'),
      },
    });
    const [stored] = await ownerRows('accounts', first);
    expect(stored).toMatchObject({ id: account.id, state: 'active' });
    expect(await verify(String(stored?.password_hash), password)).toBe(true);
    expect(await ownerRows('invitations', first)).toEqual([
      expect.objectContaining({ id: invitation.id, used_at: moment, ended_at: null }),
    ]);
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({
        id: accepted.session.id,
        account_id: account.id,
        kind: 'full',
        token_hash: tokenHash(accepted.session.token),
      }),
    ]);
    expect(await rowsOf(second)).toEqual(before);
  });

  it('gives a practitioner a setup session and no full one', async () => {
    const { first, account, invitation } = await invitedWithLink({ role: 'practitioner' });

    const accepted = await acceptInvitation(
      deps(),
      { token: invitation.token, password },
      testClock(moment),
    );

    expect(accepted).toMatchObject({
      kind: 'setup',
      session: { expiresAt: new Date('2026-12-11T09:30:00.000Z') },
    });
    expect(await ownerRows('sessions', first)).toEqual([
      expect.objectContaining({ account_id: account.id, kind: 'setup' }),
    ]);
  });

  it.each([
    ['used', {}, { usedAt: earlier }],
    ['of an account that is active', { state: 'active' }, {}],
  ] as const)(
    'answers link_invalid for a link %s, and changes nothing',
    async (_kind, fields, link) => {
      const { first, invitation } = await invitedWithLink(fields, link);
      const before = await rowsOf(first);

      await expect(
        acceptInvitation(deps(), { token: invitation.token, password }, testClock(moment)),
      ).rejects.toBeInstanceOf(LinkInvalidError);
      expect(await rowsOf(first)).toEqual(before);
    },
  );

  describe('with every password slot taken, so that a hash would have to wait', () => {
    let freeSlots: () => void = () => {};

    afterEach(() => {
      freeSlots();
    });

    async function takeEverySlot(): Promise<void> {
      const held = new Promise<void>((resolve) => {
        freeSlots = resolve;
      });
      for (let slot = 0; slot < 4; slot += 1) {
        void passwordSlots.run(() => held);
      }
      expect(passwordSlots.inUse).toBe(4);
    }

    it('answers link_invalid for a token of the wrong shape at once, without hashing the password', async () => {
      await takeEverySlot();

      await expect(
        acceptInvitation(deps(), { token: 'not-a-token', password }, testClock(moment)),
      ).rejects.toBeInstanceOf(LinkInvalidError);
      expect(passwordSlots.waiting).toBe(0);
    });

    it('answers link_invalid for a used link at once, without hashing the password', async () => {
      const { invitation } = await invitedWithLink({}, { usedAt: earlier });
      await takeEverySlot();

      await expect(
        acceptInvitation(deps(), { token: invitation.token, password }, testClock(moment)),
      ).rejects.toBeInstanceOf(LinkInvalidError);
      expect(passwordSlots.waiting).toBe(0);
    });
  });

  it.each([
    ['too short', 'kort-wachtw', InvalidInputError],
    ['on the common-password list', 'Password1234', PasswordTooCommonError],
  ])(
    'refuses a new password that is %s, and leaves the link usable',
    async (_kind, refusedPassword, error) => {
      const { first, invitation } = await invitedWithLink();
      const before = await rowsOf(first);

      await expect(
        acceptInvitation(
          deps(),
          { token: invitation.token, password: refusedPassword },
          testClock(moment),
        ),
      ).rejects.toBeInstanceOf(error);
      expect(await rowsOf(first)).toEqual(before);
      await acceptInvitation(deps(), { token: invitation.token, password }, testClock(moment));
    },
  );

  it('succeeds once when the same link is accepted twice at once', async () => {
    const { first, invitation } = await invitedWithLink({ role: 'client' });

    const outcomes = await Promise.allSettled([
      acceptInvitation(deps(), { token: invitation.token, password }, testClock(moment)),
      acceptInvitation(
        deps(),
        { token: invitation.token, password: `${password}-2` },
        testClock(moment),
      ),
    ]);

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const [refusal] = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(refusal?.reason).toBeInstanceOf(LinkInvalidError);
    expect(await ownerRows('sessions', first)).toHaveLength(1);
    expect(await ownerRows('invitations', first)).toEqual([
      expect.objectContaining({ id: invitation.id, used_at: moment }),
    ]);
  });

  it('answers link_invalid, and sets no password, when the link is ended while the accept waits for the account, as a new invitation ends it', async () => {
    const { first, account, invitation } = await invitedWithLink({ role: 'client' });
    const elsewhere = await workerOwnerPool().connect();
    let settled = false;
    try {
      await elsewhere.query('begin');
      await elsewhere.query('select id from accounts where id = $1 for update', [account.id]);

      const accepting = acceptInvitation(
        deps(),
        { token: invitation.token, password },
        testClock(moment),
      )
        .catch((error: unknown) => error)
        .finally(() => {
          settled = true;
        });
      // The accept has found the link usable and hashed the password; now it waits for the row.
      await untilALockIsAwaited(() => settled);
      await elsewhere.query('update invitations set ended_at = $1 where id = $2', [
        earlier,
        invitation.id,
      ]);
      await elsewhere.query('commit');

      expect(await accepting).toBeInstanceOf(LinkInvalidError);
    } finally {
      await elsewhere.query('rollback');
      elsewhere.release();
    }
    expect(await rowsOf(first)).toEqual({
      accounts: [
        expect.objectContaining({ id: account.id, state: 'invited', password_hash: null }),
      ],
      invitations: [
        expect.objectContaining({ id: invitation.id, used_at: null, ended_at: earlier }),
      ],
      sessions: [],
    });
  });

  it('changes nothing when its last step fails: the link, the password, the state and the session are one transaction', async () => {
    const { first, invitation } = await invitedWithLink({ role: 'client' });
    const before = await rowsOf(first);
    const impatient = impatientDatabase();
    // Another transaction holds the sessions table so that no session can be stored: the
    // accept's last statement, after the link is used and the account made active.
    const holder = await workerOwnerPool().connect();
    try {
      await holder.query('begin');
      await holder.query('lock table sessions in share row exclusive mode');

      const failed = acceptInvitation(
        { db: impatient, identity: createIdentity(workerAppPool()) },
        { token: invitation.token, password },
        testClock(moment),
      );

      await expect(failed).rejects.toMatchObject({ cause: { code: '55P03' } });
    } finally {
      await holder.query('rollback');
      holder.release();
    }
    expect(await rowsOf(first)).toEqual(before);
  });

  it("leaves every address's failed sign-in attempts as they were: clearing them is the route's", async () => {
    const { invitation } = await invitedWithLink({ role: 'client' });
    for (const fill of [2, 7]) {
      await workerOwnerPool().query(
        'insert into sign_in_attempts (address_hash, failed_at) values ($1, $2)',
        [Buffer.alloc(32, fill), earlier],
      );
    }
    const attempts = async () =>
      (await workerOwnerPool().query('select * from sign_in_attempts order by id')).rows;
    const before = await attempts();

    await acceptInvitation(deps(), { token: invitation.token, password }, testClock(moment));

    expect(before).toHaveLength(2);
    expect(await attempts()).toEqual(before);
  });

  it('stores the password and the tokens only as hashes, and logs no address, password or token', async () => {
    const [first] = await twoOrganisations();
    const output = captureOutput();
    const made = await inOrganisation(first, (ctx) =>
      createInvitedAccount(
        ctx,
        organisationSource(first),
        client('robin@example.test'),
        testClock(moment),
      ),
    );
    const reissued = await inOrganisation(first, (ctx) =>
      issueNewInvitation(ctx, made.accountId, {}, testClock(moment)),
    );
    await inspectInvitation(deps(), reissued.token, testClock(moment));
    await expect(
      acceptInvitation(deps(), { token: made.token, password }, testClock(moment)),
    ).rejects.toBeInstanceOf(LinkInvalidError);
    const accepted = await acceptInvitation(
      deps(),
      { token: reissued.token, password },
      testClock(moment),
    );

    const stored = JSON.stringify(await rowsOf(first), (_key, value) =>
      value?.type === 'Buffer' ? Buffer.from(value.data).toString('utf8') : value,
    );
    for (const secret of [password, made.token, reissued.token, accepted.session.token]) {
      expect(stored).not.toContain(secret);
    }
    const written = output.text();
    for (const value of [
      'robin@example.test',
      password,
      made.token,
      reissued.token,
      accepted.session.token,
    ]) {
      expect(written).not.toContain(value);
    }
  });
});
