import { describe, expect, it } from 'vitest';
import { isUsableLink } from './links.rules.ts';

const now = new Date('2026-12-11T09:00:00.000Z');
const open = { usedAt: null, endedAt: null, expiresAt: new Date('2026-12-18T09:00:00.000Z') };
const invited = { state: 'invited' } as const;

describe('isUsableLink', () => {
  it('takes a link that is not used, not ended and not expired, of an account in the state needed', () => {
    expect(isUsableLink(open, invited, now, 'invited')).toBe(true);
    expect(isUsableLink(open, { state: 'active' }, now, 'active')).toBe(true);
  });

  it('takes a link one millisecond before its expiry and refuses it at the expiry itself', () => {
    const expiring = (expiresAt: string) => ({ ...open, expiresAt: new Date(expiresAt) });

    expect(isUsableLink(expiring('2026-12-11T09:00:00.001Z'), invited, now, 'invited')).toBe(true);
    expect(isUsableLink(expiring('2026-12-11T09:00:00.000Z'), invited, now, 'invited')).toBe(false);
    expect(isUsableLink(expiring('2026-12-11T08:59:59.999Z'), invited, now, 'invited')).toBe(false);
  });

  it.each([
    ['used', { usedAt: new Date('2026-12-11T08:00:00.000Z') }],
    ['used at a time still to come', { usedAt: new Date('2026-12-12T08:00:00.000Z') }],
    ['ended', { endedAt: new Date('2026-12-11T08:00:00.000Z') }],
    ['without a time for its expiry', { expiresAt: new Date(Number.NaN) }],
  ])('refuses a link that is %s', (_kind, change) => {
    expect(isUsableLink({ ...open, ...change }, invited, now, 'invited')).toBe(false);
  });

  it.each(['active', 'withdrawn', 'deactivated'] as const)(
    'refuses a link of an account that is %s where an invited one is needed',
    (state) => {
      expect(isUsableLink(open, { state }, now, 'invited')).toBe(false);
    },
  );

  it('refuses a link of an invited account where an active one is needed', () => {
    expect(isUsableLink(open, invited, now, 'active')).toBe(false);
  });
});
