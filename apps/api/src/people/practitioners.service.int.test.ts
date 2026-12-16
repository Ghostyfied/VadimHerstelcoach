import { describe, expect, it } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import {
  organisationSource,
  ownerRows,
  refusedInAFailedTransaction,
} from '../../test-support/databases.ts';
import { makeAccount, makeInvitation, twoOrganisations } from '../../test-support/factories.ts';
import { actorOf, signInAs } from '../../test-support/sign-in.ts';
import { authorise, type OwnerChangeScope, type OwnerScope } from '../access/authorise.ts';
import type { OrganisationContext } from '../db/database.ts';
import {
  deactivate,
  invite,
  list,
  reactivate,
  resendInvitation,
  resetSecondStep,
  withdraw,
} from './practitioners.service.ts';

const moment = new Date('2026-12-14T09:00:00.000Z');
const inAWeek = new Date(moment.getTime() + 7 * 24 * 60 * 60_000);

/** The owner of the first of two organisations, signed in with a fresh code, and their two scopes. */
async function owner() {
  const clock = testClock(moment);
  const [first, second] = await twoOrganisations();
  const signedIn = await signInAs(first, 'owner', { clock, secondStepAt: moment });
  const actor = actorOf(signedIn);
  const target = await makeAccount(first, { role: 'practitioner', state: 'invited' });
  await makeInvitation(target, { expiresAt: inAWeek });
  return {
    clock,
    first,
    second,
    account: signedIn.account,
    target,
    read: authorise.owner(actor),
    change: authorise.ownerChange(actor, clock),
  };
}

type Owner = Awaited<ReturnType<typeof owner>>;

/** Each function of the service that changes something, called with `scope` on the target. */
const changes: readonly (readonly [
  string,
  (ctx: OrganisationContext, scope: OwnerChangeScope, o: Owner) => Promise<unknown>,
])[] = [
  [
    'invite',
    (ctx, scope, o) =>
      invite(
        ctx,
        scope,
        { name: 'Noor Nieuw', email: 'noor@example.test', roleLabel: 'physio', language: 'en' },
        o.clock,
      ),
  ],
  ['resendInvitation', (ctx, scope, o) => resendInvitation(ctx, scope, o.target.id, {}, o.clock)],
  ['withdraw', (ctx, scope, o) => withdraw(ctx, scope, o.target.id, o.clock)],
  ['deactivate', (ctx, scope, o) => deactivate(ctx, scope, o.target.id, o.clock)],
  ['reactivate', (ctx, scope, o) => reactivate(ctx, scope, o.target.id, o.clock)],
  ['resetSecondStep', (ctx, scope, o) => resetSecondStep(ctx, scope, o.target.id, o.clock)],
];

describe('the practitioners service, on the scope it is handed', () => {
  it.each(changes)(
    '%s refuses a copy of the owner change scope and an owner scope for reading, before any statement',
    async (_name, call) => {
      const o = await owner();
      const copy = {
        ...organisationSource(o.first),
        account: { id: o.account.id },
      } as unknown as OwnerChangeScope;
      const before = await ownerRows('accounts', o.first);

      for (const scope of [copy, o.read as unknown as OwnerChangeScope]) {
        const refused = await refusedInAFailedTransaction(o.first, (ctx) => call(ctx, scope, o));
        expect(refused).toEqual(new Error('Not an owner change scope.'));
      }
      expect(await ownerRows('accounts', o.first)).toEqual(before);
    },
  );

  it('list refuses a copy of the owner scope before any statement', async () => {
    const o = await owner();
    const copy = {
      ...organisationSource(o.first),
      account: { id: o.account.id },
    } as unknown as OwnerScope;

    const refused = await refusedInAFailedTransaction(o.first, (ctx) => list(ctx, copy));

    expect(refused).toEqual(new Error('Not an owner scope.'));
  });
});
