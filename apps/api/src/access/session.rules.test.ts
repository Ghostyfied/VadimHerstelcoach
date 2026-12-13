import { describe, expect, it } from 'vitest';
import type { SessionLookup } from '../db/identity.ts';
import { isUsable, lifetimeOf } from './session.rules.ts';

describe('lifetimeOf', () => {
  it.each([
    ['full', 'client', 7_776_000_000, '90 days'],
    ['full', 'practitioner', 2_592_000_000, '30 days'],
    ['second_step', 'practitioner', 600_000, '10 minutes'],
    ['second_step', 'client', 600_000, '10 minutes'],
    ['setup', 'practitioner', 1_800_000, '30 minutes'],
    ['setup', 'client', 1_800_000, '30 minutes'],
  ] as const)('gives a %s session of a %s %i milliseconds (%s)', (kind, role, ms, _label) => {
    expect(lifetimeOf(kind, role)).toBe(ms);
  });
});

describe('isUsable', () => {
  const expiresAt = new Date('2026-12-11T10:00:00.000Z');
  // What `identity.sessionByTokenHash` returns for a session and its account.
  const session: SessionLookup['session'] = {
    id: '6f1d6c4e-2b8a-4c55-9a51-0e7b1f3c2d10',
    kind: 'full',
    expiresAt,
    endedAt: null,
    secondStepAt: null,
  };
  const account: SessionLookup['account'] = {
    id: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
    role: 'practitioner',
    isOwner: false,
    state: 'active',
    name: 'Sam Proef',
    language: 'nl',
    email: 'sam@example.test',
  };

  it('takes a session with no end, before its expiry, of an active account', () => {
    expect(isUsable(session, account, new Date('2026-12-11T09:00:00.000Z'))).toBe(true);
  });

  it('takes a session one millisecond before its expiry and refuses it at the expiry itself', () => {
    expect(isUsable(session, account, new Date('2026-12-11T09:59:59.999Z'))).toBe(true);
    expect(isUsable(session, account, new Date('2026-12-11T10:00:00.000Z'))).toBe(false);
    expect(isUsable(session, account, new Date('2026-12-11T10:00:00.001Z'))).toBe(false);
  });

  it('refuses a session that has an end, also one later than the time given', () => {
    const now = new Date('2026-12-11T09:00:00.000Z');

    for (const endedAt of [
      new Date('2026-12-11T08:59:59.999Z'),
      new Date('2026-12-11T09:00:00.000Z'),
      new Date('2026-12-11T09:00:00.001Z'),
    ]) {
      expect(isUsable({ ...session, endedAt }, account, now)).toBe(false);
    }
  });

  it('refuses a session when the time given, or its expiry, is no time at all', () => {
    const noTime = new Date(Number.NaN);

    expect(isUsable(session, account, noTime)).toBe(false);
    expect(isUsable({ ...session, expiresAt: noTime }, account, new Date(0))).toBe(false);
  });

  it.each(['invited', 'withdrawn', 'deactivated'] as const)(
    'refuses a session whose account is %s',
    (state) => {
      const now = new Date('2026-12-11T09:00:00.000Z');

      expect(isUsable(session, { ...account, state }, now)).toBe(false);
    },
  );
});
