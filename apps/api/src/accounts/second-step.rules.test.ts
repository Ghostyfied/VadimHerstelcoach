import { describe, expect, it } from 'vitest';
import { givesCodes, mayReconfirm, needsSetup } from './second-step.rules.ts';

const states = ['invited', 'active', 'withdrawn', 'deactivated'] as const;
const roles = ['client', 'practitioner'] as const;

/** Every account there can be, by state, role and whether its second step is confirmed. */
const everyAccount = states.flatMap((state) =>
  roles.flatMap((role) =>
    [false, true].map((secondStepConfirmed) => ({ state, role, secondStepConfirmed })),
  ),
);

describe('needsSetup', () => {
  it('is true for an active practitioner whose second step is not confirmed', () => {
    expect(needsSetup({ state: 'active', role: 'practitioner', secondStepConfirmed: false })).toBe(
      true,
    );
  });

  it('is false for every other account: any other state, a client, a confirmed second step', () => {
    const others = everyAccount.filter(
      (account) =>
        !(account.state === 'active' && account.role === 'practitioner') ||
        account.secondStepConfirmed,
    );

    expect(others).toHaveLength(15);
    expect(others.filter(needsSetup)).toEqual([]);
  });
});

describe('givesCodes', () => {
  it('is true for an active practitioner whose second step is confirmed', () => {
    expect(givesCodes({ state: 'active', role: 'practitioner', secondStepConfirmed: true })).toBe(
      true,
    );
  });

  it('is false for every other account: any other state, a client, an unconfirmed second step', () => {
    const others = everyAccount.filter(
      (account) =>
        !(account.state === 'active' && account.role === 'practitioner') ||
        !account.secondStepConfirmed,
    );

    expect(others).toHaveLength(15);
    expect(others.filter(givesCodes)).toEqual([]);
  });
});

describe('mayReconfirm', () => {
  /** Every account there can be, by state, role, owner mark and whether its second step is confirmed. */
  const everyAccountWithOwnerMark = everyAccount.flatMap((account) =>
    [false, true].map((isOwner) => ({ ...account, isOwner })),
  );

  it('is true for an active owner, a practitioner, whose second step is confirmed', () => {
    expect(
      mayReconfirm({
        state: 'active',
        role: 'practitioner',
        isOwner: true,
        secondStepConfirmed: true,
      }),
    ).toBe(true);
  });

  it('is false for every other account: any other state, a client, no owner mark, an unconfirmed second step', () => {
    const others = everyAccountWithOwnerMark.filter(
      (account) =>
        !(
          account.state === 'active' &&
          account.role === 'practitioner' &&
          account.isOwner &&
          account.secondStepConfirmed
        ),
    );

    expect(others).toHaveLength(31);
    expect(others.filter(mayReconfirm)).toEqual([]);
  });
});
