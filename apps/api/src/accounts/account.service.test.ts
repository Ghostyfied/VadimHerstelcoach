import { meResponseSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { currentAccount } from './account.service.ts';

describe('currentAccount', () => {
  it.each([
    ['a client', { role: 'client', isOwner: false, language: 'nl' }],
    ['a practitioner', { role: 'practitioner', isOwner: false, language: 'en' }],
    ['the owner', { role: 'practitioner', isOwner: true, language: 'nl' }],
  ] as const)(
    "answers %s's name, role, owner mark and language, and nothing else",
    (_who, fields) => {
      const account = { id: '6f1c2f0e-58a5-4a6e-9c53-0f6f8f1d2a10', name: 'Kim Proef', ...fields };

      const answer = currentAccount(account);

      expect(answer).toEqual({ name: 'Kim Proef', ...fields });
      expect(meResponseSchema.parse(answer)).toEqual(answer);
    },
  );

  it('copies no field beyond the four, whatever else the account it is handed carries', () => {
    const account = {
      id: '6f1c2f0e-58a5-4a6e-9c53-0f6f8f1d2a10',
      name: 'Kim Proef',
      role: 'client' as const,
      isOwner: false,
      language: 'nl' as const,
      email: 'kim@example.test',
    };

    expect(Object.keys(currentAccount(account)).sort()).toEqual([
      'isOwner',
      'language',
      'name',
      'role',
    ]);
  });
});
