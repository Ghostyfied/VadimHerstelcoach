import { describe, expect, it } from 'vitest';
import { workerAppPool, workerDatabase, workerOwnerPool } from '../../test-support/databases.ts';
import {
  makeAccount,
  makeInvitation,
  makeOrganisation,
  makePasswordReset,
  makeSecondStepLink,
  makeSession,
} from '../../test-support/factories.ts';
import { APPLICATION_ROLE, OWNER_ROLE } from '../../test-support/local-settings.ts';
import { newToken, tokenHash } from '../access/tokens.ts';
import { createIdentity, type Identity } from './identity.ts';
import { OrganisationRef, organisationIdOf } from './organisation-ref.ts';
import type { AppPool } from './pool.ts';
import { accounts } from './schema.ts';
import { expectedSchema } from './schema-checks.expected.ts';

const madeAt = new Date('2026-12-11T08:00:00.000Z');
const confirmedAt = new Date('2026-12-11T08:05:00.000Z');
const usedAt = new Date('2026-12-11T08:10:00.000Z');
const endedAt = new Date('2026-12-11T08:20:00.000Z');
const secondStepAt = new Date('2026-12-11T08:30:00.000Z');
const expiresAt = new Date('2026-12-18T08:00:00.000Z');
// Long past on any day the tests run: a lookup returns a row whether or not it has expired.
const expiredAt = new Date('2020-01-01T08:00:00.000Z');
const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

/** One organisation with one account and one row of each table an identity function reads. */
async function makeSide(variant: 'first' | 'second') {
  const first = variant === 'first';
  const organisation = await makeOrganisation({
    name: first ? 'Praktijk Een' : 'Praktijk Twee',
  });
  const account = await makeAccount(organisation, {
    role: first ? 'practitioner' : 'client',
    isOwner: first,
    state: first ? 'active' : 'invited',
    language: first ? 'nl' : 'en',
    name: first ? 'Eva Proef' : 'Tom Proef',
    passwordHash: first ? '$argon2id$stored-hash-of-the-first' : null,
    ...(first ? { secondStep: { secret, confirmedAt, lastStep: 7 } } : {}),
  });
  const expires = first ? expiresAt : expiredAt;
  const session = await makeSession(account, {
    kind: first ? 'full' : 'setup',
    expiresAt: expires,
    endedAt: first ? null : endedAt,
    secondStepAt: first ? secondStepAt : null,
    failedChecks: 3,
  });
  const invitation = await makeInvitation(account, {
    expiresAt: expires,
    usedAt,
    endedAt: null,
  });
  const passwordReset = await makePasswordReset(account, {
    createdAt: madeAt,
    expiresAt: expires,
    endedAt,
  });
  const secondStepLink = await makeSecondStepLink(account, {
    createdAt: madeAt,
    expiresAt: expires,
    usedAt: first ? null : usedAt,
  });
  return { organisation, account, session, invitation, passwordReset, secondStepLink };
}

type Side = Awaited<ReturnType<typeof makeSide>>;
type Tokened = 'session' | 'invitation' | 'passwordReset' | 'secondStepLink';

type Lookup = {
  /** The function's name with its arguments, as PostgreSQL prints them. */
  signature: string;
  /** What `pg_get_function_result` prints: the columns the function returns. */
  returns: string;
  call(identity: Identity, key: unknown): Promise<unknown>;
  key(side: Side): string | Buffer;
  /** Everything the lookup returns for `side`'s key but the organisation. */
  expected(side: Side): Record<string, unknown>;
  /** Keys that must find nothing, given a side made with `makeSide`. */
  misses(side: Side): [string, string | Buffer][];
  /** Text or bytes, which the call refuses as a key of the other kind. */
  keyKind: 'text' | 'bytes';
};

const linkAccount = (account: Side['account']) => ({
  id: account.id,
  state: account.state,
  role: account.role,
  secondStepConfirmed: account.secondStepConfirmedAt !== null,
  name: account.name,
  language: account.language,
  email: account.email,
});

const tokenTables: Tokened[] = ['session', 'invitation', 'passwordReset', 'secondStepLink'];

function tokenMisses(own: Tokened) {
  return (side: Side): [string, Buffer][] => {
    const hash = tokenHash(side[own].token);
    return [
      ['the hash of another token', tokenHash(newToken())],
      ['% as bytes', Buffer.from('%')],
      ['_ as bytes', Buffer.from('_')],
      ['an empty byte string', Buffer.alloc(0)],
      ['the first 31 bytes of the hash', hash.subarray(0, 31)],
      ['the hash with a 33rd byte', Buffer.concat([hash, Buffer.from([0])])],
      ['the hash of the token as text', Buffer.from(side[own].token)],
      ...tokenTables
        .filter((table) => table !== own)
        .map((table): [string, Buffer] => [
          `the hash of the ${table} token`,
          tokenHash(side[table].token),
        ]),
    ];
  };
}

const linkReturns = (withCreatedAt: boolean) =>
  `TABLE(organisation_id uuid, link_id uuid, ${withCreatedAt ? 'created_at timestamp with time zone, ' : ''}expires_at timestamp with time zone, used_at timestamp with time zone, ended_at timestamp with time zone, account_id uuid, state text, role text, second_step_confirmed boolean, name text, language text, email text)`;

const lookups: Record<string, Lookup> = {
  accountByEmail: {
    signature: 'account_by_email(text)',
    returns:
      'TABLE(organisation_id uuid, account_id uuid, role text, state text, password_hash text, second_step_confirmed boolean, name text, language text, email text)',
    call: (identity, key) => identity.accountByEmail(key as string),
    key: (side) => side.account.email,
    keyKind: 'text',
    expected: ({ account }) => ({
      account: {
        id: account.id,
        role: account.role,
        state: account.state,
        passwordHash: account.passwordHash,
        secondStepConfirmed: account.secondStepConfirmedAt !== null,
        name: account.name,
        language: account.language,
        email: account.email,
      },
    }),
    misses: ({ account }) => [
      ['another address', 'nobody@example.test'],
      ['%', '%'],
      ['_', '_'],
      ['% in place of the part before @', `%${account.email.slice(account.email.indexOf('@'))}`],
      ['an empty string', ''],
      ['the address without its last character', account.email.slice(0, -1)],
      ['the address in capitals', account.email.toUpperCase()],
      ['the address with a space around it', ` ${account.email} `],
      ['a string that looks like a hash', tokenHash(account.email).toString('hex')],
      ["the account's id", account.id],
      ['the address with a NUL character in it', account.email.replace('@', '\u0000@')],
      ['the address followed by a NUL character', `${account.email}\u0000`],
    ],
  },
  sessionByTokenHash: {
    signature: 'session_by_token_hash(bytea)',
    returns:
      'TABLE(organisation_id uuid, session_id uuid, kind text, expires_at timestamp with time zone, ended_at timestamp with time zone, second_step_at timestamp with time zone, account_id uuid, role text, is_owner boolean, state text, name text, language text, email text)',
    call: (identity, key) => identity.sessionByTokenHash(key as Buffer),
    key: (side) => tokenHash(side.session.token),
    keyKind: 'bytes',
    expected: ({ session, account }) => ({
      session: {
        id: session.id,
        kind: session.kind,
        expiresAt: session.expiresAt,
        endedAt: session.endedAt,
        secondStepAt: session.secondStepAt,
      },
      account: {
        id: account.id,
        role: account.role,
        isOwner: account.isOwner,
        state: account.state,
        name: account.name,
        language: account.language,
        email: account.email,
      },
    }),
    misses: tokenMisses('session'),
  },
  invitationByTokenHash: {
    signature: 'invitation_by_token_hash(bytea)',
    returns: linkReturns(false),
    call: (identity, key) => identity.invitationByTokenHash(key as Buffer),
    key: (side) => tokenHash(side.invitation.token),
    keyKind: 'bytes',
    expected: ({ invitation, account }) => ({
      link: {
        id: invitation.id,
        expiresAt: invitation.expiresAt,
        usedAt: invitation.usedAt,
        endedAt: invitation.endedAt,
      },
      account: linkAccount(account),
    }),
    misses: tokenMisses('invitation'),
  },
  passwordResetByTokenHash: {
    signature: 'password_reset_by_token_hash(bytea)',
    returns: linkReturns(true),
    call: (identity, key) => identity.passwordResetByTokenHash(key as Buffer),
    key: (side) => tokenHash(side.passwordReset.token),
    keyKind: 'bytes',
    expected: ({ passwordReset, account }) => ({
      link: {
        id: passwordReset.id,
        createdAt: passwordReset.createdAt,
        expiresAt: passwordReset.expiresAt,
        usedAt: passwordReset.usedAt,
        endedAt: passwordReset.endedAt,
      },
      account: linkAccount(account),
    }),
    misses: tokenMisses('passwordReset'),
  },
  secondStepLinkByTokenHash: {
    signature: 'second_step_link_by_token_hash(bytea)',
    returns: linkReturns(true),
    call: (identity, key) => identity.secondStepLinkByTokenHash(key as Buffer),
    key: (side) => tokenHash(side.secondStepLink.token),
    keyKind: 'bytes',
    expected: ({ secondStepLink, account }) => ({
      link: {
        id: secondStepLink.id,
        createdAt: secondStepLink.createdAt,
        expiresAt: secondStepLink.expiresAt,
        usedAt: secondStepLink.usedAt,
        endedAt: secondStepLink.endedAt,
      },
      account: linkAccount(account),
    }),
    misses: tokenMisses('secondStepLink'),
  },
};

const cases = Object.entries(lookups);

/** The lookups on the application pool, which no organisation is set on outside `inOrganisation`. */
function identity(): Identity {
  return createIdentity(workerAppPool());
}

/** Splits a result into its organisation's id and the rest, failing on anything but an object. */
function parts(result: unknown): { organisationId: string; rest: Record<string, unknown> } {
  expect(result).toBeTypeOf('object');
  expect(result).not.toBeNull();
  const { organisation, ...rest } = result as { organisation: unknown };
  expect(organisation).toBeInstanceOf(OrganisationRef);
  return { organisationId: organisationIdOf(organisation), rest };
}

describe('the application pool the lookups run on', () => {
  it('has no organisation set, and sees no account through the table itself', async () => {
    await makeSide('first');

    const { rows } = await workerAppPool().query<{ organisation: string | null; seen: number }>(
      `select nullif(current_setting('app.organisation_id', true), '') as organisation,
              (select count(*) from public.accounts)::int as seen`,
    );

    expect(rows).toEqual([{ organisation: null, seen: 0 }]);
  });
});

describe.each(cases)('identity.%s', (_name, lookup) => {
  it("finds each organisation's row by its own exact key, with that organisation and only the listed columns", async () => {
    const first = await makeSide('first');
    const second = await makeSide('second');

    for (const side of [first, second]) {
      const { organisationId, rest } = parts(await lookup.call(identity(), lookup.key(side)));

      expect(organisationId).toBe(side.organisation.id);
      expect(rest).toStrictEqual(lookup.expected(side));
    }
  });

  it('answers the result as a source for inOrganisation, which then reads its own organisation alone', async () => {
    const first = await makeSide('first');
    const second = await makeSide('second');

    for (const [side, other] of [
      [first, second],
      [second, first],
    ] as const) {
      const result = (await lookup.call(identity(), lookup.key(side))) as {
        organisation: OrganisationRef;
      };
      const seen = await workerDatabase().inOrganisation(result, ({ tx }) =>
        tx.select({ id: accounts.id }).from(accounts),
      );

      expect(seen).toEqual([{ id: side.account.id }]);
      expect(seen).not.toContainEqual({ id: other.account.id });
    }
  });

  it('returns no second-step secret, key id or last step, no token hash, and no bytes at all', async () => {
    const first = await makeSide('first');
    expect(first.account.secondStepSecret).toBeInstanceOf(Buffer);

    const result = await lookup.call(identity(), lookup.key(first));
    const values = Object.values(parts(result).rest).flatMap((group) =>
      Object.entries(group as Record<string, unknown>),
    );

    expect(values.length).toBeGreaterThan(0);
    for (const [key, value] of values) {
      expect(key).not.toMatch(/secret|keyId|counter|lastStep|tokenHash/i);
      expect(value).not.toBeInstanceOf(Buffer);
      expect(value).not.toBe(first.account.secondStepKeyId);
      expect(value).not.toBe(first.account.secondStepLastCounter);
    }
  });

  it('answers null for every key that is not exactly a stored one', async () => {
    const first = await makeSide('first');
    await makeSide('second');

    for (const [what, key] of lookup.misses(first)) {
      await expect(lookup.call(identity(), key), what).resolves.toBeNull();
    }
  });

  it('answers null, without asking the database, for a key that is not of its kind', async () => {
    let queries = 0;
    const counting = {
      query: () => {
        queries += 1;
        throw new Error('The lookup asked the database.');
      },
    } as unknown as AppPool;
    const wrongKind = lookup.keyKind === 'text' ? Buffer.from('a@example.test') : 'a@example.test';
    // A text the database cannot hold; it is of no use as a key of bytes either.
    const withNul = 'a\u0000@example.test';

    for (const key of [null, undefined, 42, {}, [], wrongKind, new Uint8Array(32), withNul]) {
      await expect(lookup.call(createIdentity(counting), key)).resolves.toBeNull();
    }
    expect(queries).toBe(0);
  });

  it('passes a failure of the database on as it is, and does not answer null for it', async () => {
    const first = await makeSide('first');
    const failure = new Error('The database could not be reached.');
    const failing = { query: () => Promise.reject(failure) } as unknown as AppPool;

    await expect(lookup.call(createIdentity(failing), lookup.key(first))).rejects.toBe(failure);
  });
});

describe('a text with a NUL character', () => {
  it('is refused by the database itself, which is why the address lookup does not ask it', async () => {
    await expect(
      workerAppPool().query('select $1::text', ['a\u0000@example.test']),
    ).rejects.toMatchObject({ code: '22021' });
  });
});

describe.each(cases)('public.%s, the database function', (_name, lookup) => {
  const fn = `public.${lookup.signature.slice(0, lookup.signature.indexOf('('))}`;

  it('returns no row for SQL null, called as the application role', async () => {
    await makeSide('first');

    const { rows } = await workerAppPool().query(`select * from ${fn}(null)`);

    expect(rows).toEqual([]);
  });

  it('returns one row for its exact key, called as the application role', async () => {
    const first = await makeSide('first');
    await makeSide('second');
    const cast = lookup.keyKind === 'text' ? 'text' : 'bytea';

    const { rows } = await workerAppPool().query<{ organisation_id: string }>(
      `select * from ${fn}($1::${cast})`,
      [lookup.key(first)],
    );

    expect(rows.map((row) => row.organisation_id)).toEqual([first.organisation.id]);
  });

  it('is SQL, stable, strict and SECURITY DEFINER, owned by the owner role, with the fixed search path alone, and returns the listed columns', async () => {
    const { rows } = await workerOwnerPool().query(
      `select pg_get_userbyid(p.proowner)::text as owner,
              l.lanname::text as language,
              p.provolatile::text as volatility,
              p.proisstrict as strict,
              p.prosecdef as "securityDefiner",
              p.proconfig as settings,
              pg_get_function_result(p.oid) as returns
         from pg_proc p
         join pg_language l on l.oid = p.prolang
        where p.oid = $1::regprocedure`,
      [`public.${lookup.signature}`],
    );

    expect(rows).toEqual([
      {
        owner: OWNER_ROLE,
        language: 'sql',
        volatility: 's',
        strict: true,
        securityDefiner: true,
        settings: ['search_path=pg_catalog, pg_temp'],
        returns: lookup.returns,
      },
    ]);
  });

  it('may be executed by the application role, and is not granted to everyone', async () => {
    const { rows } = await workerOwnerPool().query(
      `select has_function_privilege($2, $1::regprocedure, 'EXECUTE') as application,
              has_function_privilege('public', $1::regprocedure, 'EXECUTE') as everyone`,
      [`public.${lookup.signature}`, APPLICATION_ROLE],
    );

    expect(rows).toEqual([{ application: true, everyone: false }]);
  });
});

describe("the schema checks' list of functions", () => {
  it('names the five identity functions, each SECURITY DEFINER and executable by the application role alone, and besides them only the trigger functions of team_memberships, trajectories and handled_marks, which are neither', () => {
    expect(expectedSchema.functions).toEqual([
      { signature: 'team_membership_end_is_final()', securityDefiner: false, executableBy: [] },
      { signature: 'trajectory_end_is_final()', securityDefiner: false, executableBy: [] },
      { signature: 'handled_mark_undo_is_final()', securityDefiner: false, executableBy: [] },
      ...Object.values(lookups).map((lookup) => ({
        signature: lookup.signature,
        securityDefiner: true,
        executableBy: [APPLICATION_ROLE],
      })),
    ]);
  });
});
