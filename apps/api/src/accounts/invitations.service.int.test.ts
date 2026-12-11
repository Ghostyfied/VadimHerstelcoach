import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inHostContext,
  inOrganisation,
  ownerRows,
  workerAppPool,
  workerDatabase,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import { makeAccount, makeInvitation, twoOrganisations } from '../../test-support/factories.ts';
import { isTokenText, newToken, tokenHash } from '../access/tokens.ts';
import { createIdentity } from '../db/identity.ts';
import {
  ConflictError,
  EmailUnavailableError,
  InvalidInputError,
  LinkInvalidError,
  NotFoundError,
  PasswordTooCommonError,
} from '../errors.ts';
import { addressHash } from './hashing.ts';
import {
  acceptInvitation,
  createInvitedAccount,
  type InvitedAccountInput,
  inspectInvitation,
  issueNewInvitation,
} from './invitations.service.ts';
import { passwordSlots, verify } from './passwords.ts';

const earlier = new Date('2026-12-11T08:00:00.000Z');
const moment = new Date('2026-12-11T09:00:00.000Z');
const inSevenDays = new Date('2026-12-18T09:00:00.000Z');
const inAWeek = inSevenDays;
const password = 'paars-konijn-zingt-41';

type Row = { readonly id: string };

const deps = () => ({ db: workerDatabase(), identity: createIdentity(workerAppPool()) });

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
      createInvitedAccount(ctx, first.id, practitioner('kim@example.test'), testClock(moment)),
    );

    expect(isTokenText(made.token)).toBe(true);
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({
        id: made.accountId,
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
      createInvitedAccount(ctx, first.id, client('robin@example.test'), testClock(moment)),
    );

    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ role: 'client', role_label: null, language: 'nl' }),
    ]);
  });

  it('stores the address in its one form, trimmed and lower-cased', async () => {
    const [first] = await twoOrganisations();

    await inOrganisation(first, (ctx) =>
      createInvitedAccount(ctx, first.id, client('  Robin.Proef@Example.TEST '), testClock(moment)),
    );

    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ email: 'robin.proef@example.test' }),
    ]);
  });

  it('makes under a host context, with two organisations present, the account in the organisation whose id it was given, with the owner mark when asked', async () => {
    const [first, second] = await twoOrganisations();
    const before = await rowsOf(first);

    const made = await inHostContext((ctx) =>
      createInvitedAccount(
        ctx,
        second.id,
        { ...practitioner('owner@example.test'), isOwner: true },
        testClock(moment),
      ),
    );

    expect(await rowsOf(first)).toEqual(before);
    expect(await ownerRows('accounts', second)).toEqual([
      expect.objectContaining({ id: made.accountId, organisation_id: second.id, is_owner: true }),
    ]);
    expect(await ownerRows('invitations', second)).toEqual([
      expect.objectContaining({ account_id: made.accountId, token_hash: tokenHash(made.token) }),
    ]);
  });

  it('refuses the owner mark under the organisation context, and stores nothing', async () => {
    const [first] = await twoOrganisations();

    const refused = inOrganisation(first, (ctx) =>
      createInvitedAccount(
        ctx,
        first.id,
        { ...practitioner('owner@example.test'), isOwner: true },
        testClock(moment),
      ),
    );

    await expect(refused).rejects.toThrow('The owner mark is given only under a host context.');
    expect(await rowsOf(first)).toEqual({ accounts: [], invitations: [], sessions: [] });
  });

  it('refuses through the organisation context an account for another organisation, and leaves that one as it was', async () => {
    const [first, second] = await twoOrganisations();
    const before = await rowsOf(second);

    const refused = inOrganisation(first, (ctx) =>
      createInvitedAccount(ctx, second.id, client('robin@example.test'), testClock(moment)),
    );

    await expect(refused).rejects.toMatchObject({ cause: { code: '42501' } });
    expect(await rowsOf(second)).toEqual(before);
    expect(await rowsOf(first)).toEqual({ accounts: [], invitations: [], sessions: [] });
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
          createInvitedAccount(ctx, first.id, client(' Taken@Example.test'), testClock(moment)),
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

    it.each([
      [
        'the organisation context',
        (organisation: Row, run: Parameters<typeof inOrganisation>[1]) =>
          inOrganisation(organisation, run),
      ],
      [
        'a host context',
        (_organisation: Row, run: Parameters<typeof inOrganisation>[1]) => inHostContext(run),
      ],
    ])(
      'under %s, holds neither the address nor any value of the failed statement in what it throws or logs',
      async (_kind, within) => {
        const [first, second] = await twoOrganisations();
        await makeAccount(second, { email: taken });
        const output = captureOutput();

        const refused = await within(first, (ctx) =>
          createInvitedAccount(
            ctx,
            first.id,
            { ...client(taken), name: 'Unieke Naam Proef' },
            testClock(moment),
          ),
        ).catch((error: unknown) => error);

        expect(refused).toBeInstanceOf(EmailUnavailableError);
        const carried = `${textsOf(refused)}\n${output.text()}`;
        for (const value of [
          taken,
          'Unieke Naam Proef',
          first.id,
          'accounts_email_unique',
          'insert',
        ]) {
          expect(carried).not.toContain(value);
        }
      },
    );
  });

  it('passes on as it is a database error that is not about the address', async () => {
    const refused = await inHostContext((ctx) =>
      createInvitedAccount(ctx, randomUUID(), client('robin@example.test'), testClock(moment)),
    ).catch((error: unknown) => error);

    expect(refused).not.toBeInstanceOf(EmailUnavailableError);
    expect(refused).toMatchObject({ cause: { code: '23503' } });
  });

  it.each([
    ['an empty address', ''],
    ['no @', 'robin.example.test'],
    ['two @', 'robin@proef@example.test'],
    ['a space inside', 'robin proef@example.test'],
    ['angle brackets', '<robin@example.test>'],
    ['a second address', 'robin@example.test,eve@example.test'],
    ['a line break', 'robin@example.test\nBcc: eve@example.test'],
    ['letters outside ASCII, a capital among them', 'Émile@voorbeeld.test'],
    ['a host outside ASCII', 'robin@bücher.test'],
  ])('refuses %s as invalid_input, and stores nothing', async (_kind, email) => {
    const [first] = await twoOrganisations();

    const refused = inOrganisation(first, (ctx) =>
      createInvitedAccount(ctx, first.id, client(email), testClock(moment)),
    );

    await expect(refused).rejects.toBeInstanceOf(InvalidInputError);
    expect(await rowsOf(first)).toEqual({ accounts: [], invitations: [], sessions: [] });
  });

  it.each([
    ['100 letters', 'a'.repeat(100)],
    ['100 characters that each take two code units', '😀'.repeat(100)],
    ['a zero-width joiner, which joins letters', 'Kim\u200dProef'],
  ])('stores a name of %s', async (_kind, name) => {
    const [first] = await twoOrganisations();

    await inOrganisation(first, (ctx) =>
      createInvitedAccount(
        ctx,
        first.id,
        { ...client('robin@example.test'), name },
        testClock(moment),
      ),
    );

    expect(await ownerRows('accounts', first)).toEqual([expect.objectContaining({ name })]);
  });

  it.each([
    ['101 letters', 'a'.repeat(101)],
    ['101 characters that each take two code units', '😀'.repeat(101)],
    ['nothing', ''],
    ['spaces only', '   '],
    ['a tab and a line break only', '\t\n'],
    ['a line break', 'Kim\nProef'],
    ['a NUL character', 'Kim\u0000Proef'],
    ['a control character of the second range', 'Kim\u0085Proef'],
    ['a line separator', 'Kim\u2028Proef'],
    ['a character that turns the direction of text', 'Kim\u202eProef'],
    ['an Arabic letter mark', 'Kim\u061cProef'],
    ['a direction isolate', 'Kim\u2066Proef'],
  ])('refuses a name of %s as invalid_input, and stores nothing', async (_kind, name) => {
    const [first] = await twoOrganisations();

    const refused = inOrganisation(first, (ctx) =>
      createInvitedAccount(
        ctx,
        first.id,
        { ...client('robin@example.test'), name },
        testClock(moment),
      ),
    );

    await expect(refused).rejects.toBeInstanceOf(InvalidInputError);
    expect(await rowsOf(first)).toEqual({ accounts: [], invitations: [], sessions: [] });
  });
});

describe('issueNewInvitation', () => {
  it("ends the account's open links, an expired one too, and makes a new one valid for 7 days", async () => {
    const [first, second] = await twoOrganisations();
    const account = await makeAccount(first, { state: 'invited' });
    const open = await makeInvitation(account, { expiresAt: inAWeek });
    const expired = await makeInvitation(account, { expiresAt: earlier });
    const otherAccount = await makeAccount(second, { state: 'invited' });
    await makeInvitation(otherAccount, { expiresAt: inAWeek });
    const before = await rowsOf(second);

    const issued = await inOrganisation(first, (ctx) =>
      issueNewInvitation(ctx, first.id, account.id, {}, testClock(moment)),
    );

    expect(await ownerRows('invitations', first)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: open.id, ended_at: moment }),
        expect.objectContaining({ id: expired.id, ended_at: moment }),
        expect.objectContaining({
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
  });

  it('changes the address to a corrected one, in its one form, beside the new link', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { state: 'invited' });
    const open = await makeInvitation(account, { expiresAt: inAWeek });

    const issued = await inOrganisation(first, (ctx) =>
      issueNewInvitation(
        ctx,
        first.id,
        account.id,
        { correctedEmail: ' Corrected@Example.test ' },
        testClock(moment),
      ),
    );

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

      const refused = inOrganisation(first, (ctx) =>
        issueNewInvitation(ctx, first.id, account.id, options, testClock(moment)),
      );

      await expect(refused).rejects.toBeInstanceOf(ConflictError);
      expect(await rowsOf(first)).toEqual(before);
    },
  );

  it.each([
    ['the organisation context', 'org'],
    ['a host context', 'host'],
  ] as const)(
    'under %s, answers email_unavailable for a corrected address another organisation has, and changes nothing',
    async (_kind, context) => {
      const [first, second] = await twoOrganisations();
      const account = await makeAccount(first, { state: 'invited' });
      await makeInvitation(account, { expiresAt: inAWeek });
      await makeAccount(second, { email: 'taken@example.test' });
      const before = { first: await rowsOf(first), second: await rowsOf(second) };
      const output = captureOutput();
      const run = (ctx: Parameters<Parameters<typeof inOrganisation>[1]>[0]) =>
        issueNewInvitation(
          ctx,
          first.id,
          account.id,
          { correctedEmail: 'Taken@example.test' },
          testClock(moment),
        );

      const refused = await (context === 'org'
        ? inOrganisation(first, run)
        : inHostContext(run)
      ).catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(EmailUnavailableError);
      expect(refused).toMatchObject({ message: 'The address is not available.' });
      expect(refused).not.toHaveProperty('cause');
      expect(`${textsOf(refused)}\n${output.text()}`).not.toContain('taken@example.test');
      expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
    },
  );

  it('refuses a corrected address that is not one bare ASCII address as invalid_input, and changes nothing', async () => {
    const [first] = await twoOrganisations();
    const account = await makeAccount(first, { state: 'invited' });
    await makeInvitation(account, { expiresAt: inAWeek });
    const before = await rowsOf(first);

    const refused = inOrganisation(first, (ctx) =>
      issueNewInvitation(
        ctx,
        first.id,
        account.id,
        { correctedEmail: 'robin@example.test, eve@example.test' },
        testClock(moment),
      ),
    );

    await expect(refused).rejects.toBeInstanceOf(InvalidInputError);
    expect(await rowsOf(first)).toEqual(before);
  });

  it("answers not found through the organisation context for the other organisation's account, and changes nothing there", async () => {
    const [first, second] = await twoOrganisations();
    const other = await makeAccount(second, { state: 'invited' });
    await makeInvitation(other, { expiresAt: inAWeek });
    const before = await rowsOf(second);

    const refused = inOrganisation(first, (ctx) =>
      issueNewInvitation(ctx, first.id, other.id, {}, testClock(moment)),
    );

    await expect(refused).rejects.toBeInstanceOf(NotFoundError);
    expect(await rowsOf(second)).toEqual(before);
    expect(await rowsOf(first)).toEqual({ accounts: [], invitations: [], sessions: [] });
  });

  it("works under a host context on the account of the organisation named, and leaves the other organisation's rows as they were", async () => {
    const [first, second] = await twoOrganisations();
    const account = await makeAccount(first, { state: 'invited' });
    const open = await makeInvitation(account, { expiresAt: inAWeek });
    const other = await makeAccount(second, { state: 'invited' });
    await makeInvitation(other, { expiresAt: inAWeek });
    const before = await rowsOf(second);

    const issued = await inHostContext((ctx) =>
      issueNewInvitation(
        ctx,
        first.id,
        account.id,
        { correctedEmail: 'corrected@example.test' },
        testClock(moment),
      ),
    );

    expect(await rowsOf(second)).toEqual(before);
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ id: account.id, email: 'corrected@example.test' }),
    ]);
    expect(await ownerRows('invitations', first)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: open.id, ended_at: moment }),
        expect.objectContaining({
          organisation_id: first.id,
          account_id: account.id,
          token_hash: tokenHash(issued.token),
        }),
      ]),
    );
  });

  it('answers not found under a host context for an account of another organisation than the one named, and changes nothing', async () => {
    const [first, second] = await twoOrganisations();
    const other = await makeAccount(second, { state: 'invited' });
    await makeInvitation(other, { expiresAt: inAWeek });
    const before = { first: await rowsOf(first), second: await rowsOf(second) };

    const refused = inHostContext((ctx) =>
      issueNewInvitation(ctx, first.id, other.id, {}, testClock(moment)),
    );

    await expect(refused).rejects.toBeInstanceOf(NotFoundError);
    expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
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

const unusable = [
  ['used', {}, { usedAt: earlier }],
  ['ended', {}, { endedAt: earlier }],
  ['expired at this very moment', {}, { expiresAt: moment }],
  ['expired before', {}, { expiresAt: earlier }],
  ['of an account that is active', { state: 'active' }, {}],
  ['of an account that is withdrawn', { state: 'withdrawn' }, {}],
  ['of an account that is deactivated', { state: 'deactivated' }, {}],
] as const;

describe('inspectInvitation', () => {
  it('answers the name and language alone for a usable link, and changes nothing', async () => {
    const { first, second, invitation } = await invitedWithLink();
    const before = { first: await rowsOf(first), second: await rowsOf(second) };

    const seen = await inspectInvitation(deps(), invitation.token, testClock(moment));

    expect(seen).toEqual({ name: 'Kim Proef', language: 'en' });
    expect({ first: await rowsOf(first), second: await rowsOf(second) }).toEqual(before);
  });

  it('answers for a link one millisecond before its expiry', async () => {
    const { invitation } = await invitedWithLink({}, { expiresAt: new Date(moment.getTime() + 1) });

    await expect(inspectInvitation(deps(), invitation.token, testClock(moment))).resolves.toEqual({
      name: 'Kim Proef',
      language: 'en',
    });
  });

  it.each(unusable)(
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
    ['an empty token', ''],
    ['a token a character short', newToken().slice(1)],
    ['a token with a character outside its alphabet', `${newToken().slice(1)}+`],
  ])('answers link_invalid for %s', async (_kind, token) => {
    await expect(inspectInvitation(deps(), token, testClock(moment))).rejects.toBeInstanceOf(
      LinkInvalidError,
    );
  });
});

describe('acceptInvitation', () => {
  it("sets a client's password, uses the link, makes the account active and gives a full session", async () => {
    const { first, account, invitation } = await invitedWithLink({ role: 'client' });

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

  it('accepts a link one millisecond before its expiry', async () => {
    const { first, invitation } = await invitedWithLink(
      {},
      { expiresAt: new Date(moment.getTime() + 1) },
    );

    await acceptInvitation(deps(), { token: invitation.token, password }, testClock(moment));

    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ state: 'active' }),
    ]);
  });

  it.each(unusable)(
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

    it.each([
      ['no token at all', ''],
      ['a token of the wrong shape', 'not-a-token'],
      ['a token no link has', newToken()],
    ])(
      'answers link_invalid for %s at once, without hashing the password',
      async (_kind, token) => {
        await takeEverySlot();

        await expect(
          acceptInvitation(deps(), { token, password }, testClock(moment)),
        ).rejects.toBeInstanceOf(LinkInvalidError);
        expect(passwordSlots.waiting).toBe(0);
      },
    );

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
    ['too long', 'a'.repeat(129), InvalidInputError],
    ['not well-formed Unicode', `${'a'.repeat(12)}\ud800`, InvalidInputError],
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

  it("leaves the other organisation's rows as they were", async () => {
    const { first, second, invitation } = await invitedWithLink();
    const before = await rowsOf(second);

    await acceptInvitation(deps(), { token: invitation.token, password }, testClock(moment));

    expect(await rowsOf(second)).toEqual(before);
    expect(await ownerRows('accounts', first)).toEqual([
      expect.objectContaining({ state: 'active' }),
    ]);
  });

  it("leaves the address's failed sign-in attempts to the route that called it", async () => {
    const { account, invitation } = await invitedWithLink({ role: 'client' });
    const hashed = addressHash(account.email, Buffer.alloc(32, 7));
    await workerOwnerPool().query(
      'insert into sign_in_attempts (address_hash, failed_at) values ($1, $2)',
      [hashed, earlier],
    );

    await acceptInvitation(deps(), { token: invitation.token, password }, testClock(moment));

    const { rows } = await workerOwnerPool().query('select 1 from sign_in_attempts');
    expect(rows).toHaveLength(1);
  });

  it('stores the password and the tokens only as hashes, and logs no address, password or token', async () => {
    const [first] = await twoOrganisations();
    const output = captureOutput();
    const made = await inOrganisation(first, (ctx) =>
      createInvitedAccount(ctx, first.id, client('robin@example.test'), testClock(moment)),
    );
    const reissued = await inOrganisation(first, (ctx) =>
      issueNewInvitation(ctx, first.id, made.accountId, {}, testClock(moment)),
    );
    await inspectInvitation(deps(), reissued.token, testClock(moment));
    await acceptInvitation(deps(), { token: made.token, password }, testClock(moment)).catch(
      () => undefined,
    );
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
