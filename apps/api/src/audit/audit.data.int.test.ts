import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  inOrganisation,
  ownerRows,
  refusal,
  refusedInAFailedTransaction,
} from '../../test-support/databases.ts';
import { makeAccount, type Organisation, twoOrganisations } from '../../test-support/factories.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type OwnerChangeScope } from '../access/authorise.ts';
import { appendAuditEntry } from './audit.data.ts';

const moment = new Date('2026-12-14T09:00:00.000Z');
// The time an entry is handed: not the clock's, so that an entry stamped by anything else shows.
const handed = new Date('2026-12-14T09:07:00.000Z');
const clock = testClock(moment);

/** The owner of `organisation`, their last code fresh, a client and a practitioner of it. */
async function people(organisation: Organisation) {
  const owner = actorOf(await signInAs(organisation, 'owner', { clock, secondStepAt: moment }));
  const client = await makeAccount(organisation, { role: 'client' });
  const practitioner = await makeAccount(organisation, { role: 'practitioner' });
  return { owner, scope: authorise.ownerChange(owner, clock), client, practitioner };
}

describe('appendAuditEntry', () => {
  it("writes one entry in the scope's organisation, the scope's owner as its actor, with the client, the subject, the action and the time it is handed, and nothing in the second organisation", async () => {
    const [first, second] = await twoOrganisations();
    const here = await people(first);
    await people(second);
    const beforeSecond = await ownerRows('audit_log', second);

    await inOrganisation(first, (ctx) =>
      appendAuditEntry(
        here.scope,
        ctx,
        {
          action: 'team_member_removed',
          clientId: here.client.id,
          subjectId: here.practitioner.id,
        },
        handed,
      ),
    );

    expect(await ownerRows('audit_log', first)).toEqual([
      {
        id: expect.any(String),
        organisation_id: first.id,
        action: 'team_member_removed',
        actor_account_id: here.owner.account.id,
        client_account_id: here.client.id,
        subject_account_id: here.practitioner.id,
        created_at: handed,
      },
    ]);
    expect(await ownerRows('audit_log', second)).toEqual(beforeSecond);
  });

  it('refuses, before any query, a value that is not a real OwnerChangeScope: a copy, an object with its fields, a cast object, the owner scope for reading, a practitioner scope', async () => {
    const [first] = await twoOrganisations();
    const here = await people(first);
    const scopes: unknown[] = [
      { ...here.scope },
      { organisation: here.scope.organisation, account: { id: here.scope.account.id } },
      Object.assign(Object.create(Object.getPrototypeOf(here.scope)), { ...here.scope }),
      authorise.owner(here.owner),
      authorise.practitioner(here.owner),
    ];
    const entry = {
      action: 'team_member_added',
      clientId: here.client.id,
      subjectId: here.practitioner.id,
    } as const;

    const refusals = [];
    for (const scope of scopes) {
      refusals.push(
        await refusedInAFailedTransaction(first, (ctx) =>
          appendAuditEntry(scope as OwnerChangeScope, ctx, entry, handed),
        ),
      );
    }

    expect(refusals).toEqual(Array(scopes.length).fill(new Error('Not an owner change scope.')));
    expect(await ownerRows('audit_log', first)).toEqual([]);
  });

  it("is refused by the database, writing nothing in either, for the second organisation's owner scope in the first organisation's context", async () => {
    const [first, second] = await twoOrganisations();
    await people(first);
    const elsewhere = await people(second);

    const refused = await refusal(
      inOrganisation(first, (ctx) =>
        appendAuditEntry(
          elsewhere.scope,
          ctx,
          {
            action: 'team_member_added',
            clientId: elsewhere.client.id,
            subjectId: elsewhere.practitioner.id,
          },
          handed,
        ),
      ),
    );

    // The row-level policy's check on a row of another organisation.
    expect(refused.code).toBe('42501');
    expect(await ownerRows('audit_log', first)).toEqual([]);
    expect(await ownerRows('audit_log', second)).toEqual([]);
  });

  it("is refused by the database, writing nothing in either, for a client or a subject of the second organisation named under the first organisation's scope", async () => {
    const [first, second] = await twoOrganisations();
    const here = await people(first);
    const elsewhere = await people(second);
    const entries = [
      { clientId: elsewhere.client.id, subjectId: here.practitioner.id },
      { clientId: here.client.id, subjectId: elsewhere.practitioner.id },
    ];

    const codes = [];
    for (const named of entries) {
      const refused = await refusal(
        inOrganisation(first, (ctx) =>
          appendAuditEntry(here.scope, ctx, { action: 'team_member_added', ...named }, handed),
        ),
      );
      codes.push(refused.code);
    }

    // The references carry the organisation: neither account is one of the first organisation.
    expect(codes).toEqual(['23503', '23503']);
    expect(await ownerRows('audit_log', first)).toEqual([]);
    expect(await ownerRows('audit_log', second)).toEqual([]);
  });
});
