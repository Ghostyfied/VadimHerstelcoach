import { describe, expect, it } from 'vitest';
import { attemptsFor } from '../../test-support/attempts.ts';
import { testClock } from '../../test-support/clock.ts';
import {
  inHostContext,
  ownerRows,
  workerAppPool,
  workerOwnerPool,
} from '../../test-support/databases.ts';
import {
  type Account,
  makeAccount,
  makeInvitation,
  makeOrganisation,
  makeRecoveryCode,
  makeSecondStepLink,
  makeSession,
  type Organisation,
} from '../../test-support/factories.ts';
import { tokenHash } from '../access/tokens.ts';
import { createAttemptStore } from '../db/attempts.ts';
import { AppError, EmailUnavailableError } from '../errors.ts';
import { errorClass } from '../log.ts';
import { addressHash } from './hashing.ts';
import {
  activeOwnerAddress,
  addressRefused,
  clearOwnerAttempts,
  createOrganisationWithOwner,
  nameRefused,
  noOrganisation,
  organisationExists,
  organisationNameRefused,
  ownerNotRecoverable,
  recoverOwner,
  type SetupInput,
  severalOrganisations,
} from './host.service.ts';

const moment = new Date('2026-12-12T09:00:00.000Z');
const earlier = new Date('2026-12-11T09:00:00.000Z');
const inSevenDays = new Date('2026-12-19T09:00:00.000Z');
const later = new Date('2026-12-30T09:00:00.000Z');
const addressHashKey = Buffer.alloc(32, 7);

const setup = (email = 'olga@example.test', name = 'Olga Eigenaar'): SetupInput => ({
  organisationName: 'Praktijk Een',
  owner: { email, name, role: 'practitioner', roleLabel: 'strength_trainer', language: 'en' },
});

type Rows = Record<string, Record<string, unknown>[]>;

/** Every organisation, through the owner role, oldest name first. */
async function allOrganisations(): Promise<Record<string, unknown>[]> {
  const { rows } = await workerOwnerPool().query('select * from organisations order by name');
  return rows;
}

/** Every row of every table an account has rows in, every column, for one organisation. */
async function rowsOf(organisation: { readonly id: string }): Promise<Rows> {
  return {
    accounts: await ownerRows('accounts', organisation),
    invitations: await ownerRows('invitations', organisation),
    sessions: await ownerRows('sessions', organisation),
    recovery_codes: await ownerRows('recovery_codes', organisation),
    second_step_links: await ownerRows('second_step_links', organisation),
    password_resets: await ownerRows('password_resets', organisation),
  };
}

/**
 * The refusal the promise rejects with: the fixed text of a refusal of the services, by which a
 * command tells them apart — or its code, for an address an account already has.
 */
async function refusalOf(work: Promise<unknown>): Promise<string> {
  return work.then(
    () => 'done',
    (error: unknown) => {
      if (error instanceof EmailUnavailableError) {
        return error.code;
      }
      return error instanceof AppError ? error.message : `no refusal: ${errorClass(error)}`;
    },
  );
}

describe('createOrganisationWithOwner', () => {
  it('makes the organisation and its owner — an invited practitioner with the owner mark, the role label and language — and the first link, and answers what the email needs', async () => {
    const answer = await inHostContext((ctx) =>
      createOrganisationWithOwner(ctx, setup(' Olga@Example.TEST '), testClock(moment)),
    );

    const [organisation] = await allOrganisations();
    expect(await allOrganisations()).toEqual([
      {
        id: expect.any(String),
        name: 'Praktijk Een',
        time_zone: 'Europe/Amsterdam',
        inactivity_days: 7,
      },
    ]);
    const id = String(organisation?.id);
    const [owner] = await ownerRows('accounts', { id });
    expect(await ownerRows('accounts', { id })).toEqual([
      expect.objectContaining({
        organisation_id: id,
        email: 'olga@example.test',
        name: 'Olga Eigenaar',
        role: 'practitioner',
        is_owner: true,
        role_label: 'strength_trainer',
        language: 'en',
        state: 'invited',
        password_hash: null,
        second_step_secret: null,
      }),
    ]);
    expect(await ownerRows('invitations', { id })).toEqual([
      expect.objectContaining({
        account_id: owner?.id,
        token_hash: tokenHash(answer.token),
        expires_at: inSevenDays,
        used_at: null,
        ended_at: null,
      }),
    ]);
    // The address as stored, never as typed.
    expect(answer).toEqual({
      to: 'olga@example.test',
      toName: 'Olga Eigenaar',
      language: 'en',
      token: answer.token,
    });
  });

  it('refuses when an organisation exists, and changes nothing', async () => {
    const existing = await makeOrganisation({ name: 'Praktijk Bestaand' });
    await makeAccount(existing, { role: 'practitioner', isOwner: true });
    const before = { organisations: await allOrganisations(), rows: await rowsOf(existing) };

    const refusal = await refusalOf(
      inHostContext((ctx) => createOrganisationWithOwner(ctx, setup(), testClock(moment))),
    );

    expect(refusal).toBe(organisationExists);
    expect({ organisations: await allOrganisations(), rows: await rowsOf(existing) }).toEqual(
      before,
    );
  });

  it.each([
    ['an address with a letter outside ASCII', 'olgä@example.test'],
    ['an address on a host of numbers', 'olga@192.168.0.1'],
    ['an address with a dot at the end of its host', 'olga@example.test.'],
    ['a text that is no address', 'olga'],
  ])('refuses %s as the address, and keeps no organisation', async (_what, email) => {
    const refusal = await refusalOf(
      inHostContext((ctx) => createOrganisationWithOwner(ctx, setup(email), testClock(moment))),
    );

    expect(refusal).toBe(addressRefused);
    expect(await allOrganisations()).toEqual([]);
  });

  it.each([
    ['a name without a letter or digit', '-- ..'],
    ['a blank name', '   '],
    ['a name of 101 characters', 'a'.repeat(101)],
    ['a name with a line break', 'Olga\nEigenaar'],
  ])('refuses %s, and keeps no organisation', async (_what, name) => {
    const refusal = await refusalOf(
      inHostContext((ctx) =>
        createOrganisationWithOwner(ctx, setup('olga@example.test', name), testClock(moment)),
      ),
    );

    expect(refusal).toBe(nameRefused);
    expect(await allOrganisations()).toEqual([]);
  });

  it.each([
    ['without a letter or digit', '.. ..'],
    ['that is blank', '   '],
    ['of 101 characters', 'a'.repeat(101)],
    ['with a line break', 'Praktijk\nEen'],
  ])("refuses an organisation's name %s, before anything is read or made", async (_what, name) => {
    const refusal = await refusalOf(
      inHostContext((ctx) =>
        createOrganisationWithOwner(ctx, { ...setup(), organisationName: name }, testClock(moment)),
      ),
    );

    expect(refusal).toBe(organisationNameRefused);
    expect(await allOrganisations()).toEqual([]);
  });

  it('passes on a refusal of the owner by a rule of the table, and keeps no organisation', async () => {
    // A rule the services cannot know of, added for this test alone: the owner's insert fails as
    // it would on the one-owner rule, after the organisation was inserted.
    // Dropped first as well, in case a run that was stopped left it behind.
    await workerOwnerPool().query(
      'alter table accounts drop constraint if exists accounts_test_refusal',
    );
    await workerOwnerPool().query(
      "alter table accounts add constraint accounts_test_refusal check (email <> 'olga@example.test') not valid",
    );
    try {
      const outcome = inHostContext((ctx) =>
        createOrganisationWithOwner(ctx, setup(), testClock(moment)),
      );

      await expect(outcome).rejects.toSatisfy(
        (error: unknown) =>
          !(error instanceof AppError) &&
          error instanceof Error &&
          (error.cause as { code?: unknown } | undefined)?.code === '23514',
      );
      expect(await allOrganisations()).toEqual([]);
    } finally {
      await workerOwnerPool().query('alter table accounts drop constraint accounts_test_refusal');
    }
  });
});

type OwnerOptions = Parameters<typeof makeAccount>[1];

/** An organisation with an owner in `state`, and a practitioner beside them. */
async function organisationWithOwner(
  name: string,
  owner: OwnerOptions = {},
): Promise<{ organisation: Organisation; owner: Account; colleague: Account }> {
  const organisation = await makeOrganisation({ name });
  return {
    organisation,
    owner: await makeAccount(organisation, {
      role: 'practitioner',
      isOwner: true,
      name: 'Olga Eigenaar',
      language: 'nl',
      ...owner,
    }),
    colleague: await makeAccount(organisation, { role: 'practitioner' }),
  };
}

const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

/** Gives `account` the open things a reset must end, and the colleague the same. */
async function withOpenThings(...people: Account[]): Promise<void> {
  for (const person of people) {
    await makeSession(person, { expiresAt: later });
    await makeSession(person, { kind: 'second_step', expiresAt: later });
    await makeRecoveryCode(person);
    await makeSecondStepLink(person, { createdAt: earlier, expiresAt: later });
  }
}

describe('recoverOwner, for an invited owner', () => {
  it('ends the earlier link, expired ones too, makes a new one, and answers what the email needs', async () => {
    const { organisation, owner, colleague } = await organisationWithOwner('Praktijk Een', {
      state: 'invited',
      email: 'olga@example.test',
    });
    const open = await makeInvitation(owner, { expiresAt: later });
    const expired = await makeInvitation(owner, { expiresAt: earlier });
    await makeInvitation(colleague, { expiresAt: later });
    const ofColleague = async () =>
      (await ownerRows('invitations', organisation)).filter(
        (row) => row.account_id === colleague.id,
      );
    const colleagueBefore = await ofColleague();
    const accountsBefore = await ownerRows('accounts', organisation);

    const answer = await inHostContext((ctx) => recoverOwner(ctx, {}, testClock(moment)));

    expect(answer).toEqual({
      done: 'invitation',
      corrected: false,
      invitation: {
        to: 'olga@example.test',
        toName: 'Olga Eigenaar',
        language: 'nl',
        token: expect.any(String),
      },
    });
    const invitations = await ownerRows('invitations', organisation);
    expect(invitations.find((row) => row.id === open.id)?.ended_at).toEqual(moment);
    expect(invitations.find((row) => row.id === expired.id)?.ended_at).toEqual(moment);
    if (answer.done !== 'invitation') {
      throw new Error('Not an invitation.');
    }
    expect(
      invitations.filter((row) => row.account_id === owner.id && row.ended_at === null),
    ).toEqual([
      expect.objectContaining({
        token_hash: tokenHash(answer.invitation.token),
        expires_at: inSevenDays,
        used_at: null,
      }),
    ]);
    expect(await ofColleague()).toEqual(colleagueBefore);
    expect(await ownerRows('accounts', organisation)).toEqual(accountsBefore);
  });

  it('stores a corrected address in its one form, and answers it as the address to send to', async () => {
    const { organisation, owner } = await organisationWithOwner('Praktijk Een', {
      state: 'invited',
    });
    await makeInvitation(owner, { expiresAt: later });

    const answer = await inHostContext((ctx) =>
      recoverOwner(ctx, { correctedEmail: ' Olga.Nieuw@Example.TEST ' }, testClock(moment)),
    );

    expect(answer).toEqual({
      done: 'invitation',
      corrected: true,
      invitation: expect.objectContaining({ to: 'olga.nieuw@example.test' }),
    });
    expect((await ownerRows('accounts', organisation)).find((row) => row.id === owner.id)).toEqual(
      expect.objectContaining({ email: 'olga.nieuw@example.test', state: 'invited' }),
    );
  });

  it.each([
    ['an address the service refuses', 'olgä@example.test', addressRefused],
    ["the colleague's address", 'colleague', 'email_unavailable'],
  ])('refuses %s as the corrected address, and changes nothing', async (_what, email, named) => {
    const { organisation, owner, colleague } = await organisationWithOwner('Praktijk Een', {
      state: 'invited',
    });
    await makeInvitation(owner, { expiresAt: later });
    const before = await rowsOf(organisation);

    const refusal = await refusalOf(
      inHostContext((ctx) =>
        recoverOwner(
          ctx,
          { correctedEmail: email === 'colleague' ? colleague.email : email },
          testClock(moment),
        ),
      ),
    );

    expect(refusal).toBe(named);
    expect(await rowsOf(organisation)).toEqual(before);
  });
});

describe('recoverOwner, for an active owner', () => {
  it("clears the second step, removes the recovery codes, ends every session and open setup link, and leaves the colleague's rows as they were", async () => {
    const { organisation, owner, colleague } = await organisationWithOwner('Praktijk Een', {
      email: 'olga@example.test',
      password: 'paars-konijn-zingt-41',
      secondStep: { secret, confirmedAt: earlier, lastStep: 12 },
    });
    await withOpenThings(owner, colleague);
    const before = await rowsOf(organisation);
    const ofColleague = (rows: Rows) =>
      Object.fromEntries(
        Object.entries(rows).map(([table, list]) => [
          table,
          list.filter((row) => row.id === colleague.id || row.account_id === colleague.id),
        ]),
      );

    const answer = await inHostContext((ctx) => recoverOwner(ctx, {}, testClock(moment)));

    expect(answer).toEqual({ done: 'second-step-reset', email: 'olga@example.test' });
    const after = await rowsOf(organisation);
    expect(after.accounts?.find((row) => row.id === owner.id)).toEqual(
      expect.objectContaining({
        state: 'active',
        password_hash: before.accounts?.find((row) => row.id === owner.id)?.password_hash,
        second_step_secret: null,
        second_step_key_id: null,
        second_step_confirmed_at: null,
        second_step_last_counter: null,
      }),
    );
    const owners = (table: string) =>
      (after[table] ?? []).filter((row) => row.account_id === owner.id);
    expect(owners('recovery_codes')).toEqual([]);
    expect(owners('sessions').map((row) => row.ended_at)).toEqual([moment, moment]);
    expect(owners('second_step_links').map((row) => row.ended_at)).toEqual([moment]);
    expect(ofColleague(after)).toEqual(ofColleague(before));
  });

  it('refuses a corrected address, and changes nothing', async () => {
    const { organisation, owner } = await organisationWithOwner('Praktijk Een', {
      secondStep: { secret, confirmedAt: earlier },
    });
    await withOpenThings(owner);
    const before = await rowsOf(organisation);

    const refusal = await refusalOf(
      inHostContext((ctx) =>
        recoverOwner(ctx, { correctedEmail: 'olga.nieuw@example.test' }, testClock(moment)),
      ),
    );

    expect(refusal).toBe(activeOwnerAddress);
    expect(await rowsOf(organisation)).toEqual(before);
  });
});

describe('recoverOwner, refusing', () => {
  it('refuses when no organisation exists', async () => {
    expect(await refusalOf(inHostContext((ctx) => recoverOwner(ctx, {}, testClock(moment))))).toBe(
      noOrganisation,
    );
  });

  it.each(['invited', 'active'] as const)(
    'refuses with two organisations, each with an %s owner, and changes no row of either',
    async (state) => {
      const one = await organisationWithOwner('Praktijk Een', { state });
      const two = await organisationWithOwner('Praktijk Twee', { state });
      for (const { owner } of [one, two]) {
        await makeInvitation(owner, { expiresAt: later });
        await withOpenThings(owner);
      }
      const before = [await rowsOf(one.organisation), await rowsOf(two.organisation)];

      const refusal = await refusalOf(
        inHostContext((ctx) => recoverOwner(ctx, {}, testClock(moment))),
      );

      expect(refusal).toBe(severalOrganisations);
      expect([await rowsOf(one.organisation), await rowsOf(two.organisation)]).toEqual(before);
    },
  );

  it.each(['withdrawn', 'deactivated'] as const)(
    'refuses an owner who is %s, and changes nothing',
    async (state) => {
      const { organisation, owner } = await organisationWithOwner('Praktijk Een', { state });
      await makeInvitation(owner, { expiresAt: later });
      const before = await rowsOf(organisation);

      const refusal = await refusalOf(
        inHostContext((ctx) => recoverOwner(ctx, {}, testClock(moment))),
      );

      expect(refusal).toBe(ownerNotRecoverable);
      expect(await rowsOf(organisation)).toEqual(before);
    },
  );

  it('refuses an organisation without an owner, and leaves its practitioner as they were', async () => {
    const organisation = await makeOrganisation();
    const practitioner = await makeAccount(organisation, {
      role: 'practitioner',
      state: 'invited',
    });
    await makeInvitation(practitioner, { expiresAt: later });
    const before = await rowsOf(organisation);

    const refusal = await refusalOf(
      inHostContext((ctx) => recoverOwner(ctx, {}, testClock(moment))),
    );

    expect(refusal).toBe(ownerNotRecoverable);
    expect(await rowsOf(organisation)).toEqual(before);
  });
});

describe('clearOwnerAttempts', () => {
  it("removes, through the pool it is given, every failed attempt of the owner's address in whatever spelling, and no other address's", async () => {
    const store = createAttemptStore(workerAppPool());
    for (const email of ['olga@example.test', 'OLGA@example.test', 'other@example.test']) {
      await store.recordFirst(addressHash(email, addressHashKey), moment);
    }

    await clearOwnerAttempts(workerOwnerPool(), ' Olga@Example.test ', addressHashKey);

    expect(await attemptsFor('olga@example.test', addressHashKey)).toEqual([]);
    expect(await attemptsFor('other@example.test', addressHashKey)).toHaveLength(1);
  });
});
