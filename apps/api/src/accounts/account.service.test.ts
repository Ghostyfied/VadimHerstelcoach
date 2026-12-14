import { meResponseSchema } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import { TooManyAttemptsError } from '../errors.ts';
import { currentAccount, onePasswordChangeAtATime } from './account.service.ts';

describe('currentAccount', () => {
  it.each([
    ['a client', { role: 'client', isOwner: false, language: 'nl' }],
    ['a practitioner', { role: 'practitioner', isOwner: false, language: 'en' }],
    ['the owner', { role: 'practitioner', isOwner: true, language: 'nl' }],
  ] as const)(
    "answers %s's id, name, role, owner mark and language, and nothing else",
    (_who, fields) => {
      const account = { id: '6f1c2f0e-58a5-4a6e-9c53-0f6f8f1d2a10', name: 'Kim Proef', ...fields };

      const answer = currentAccount(account);

      expect(answer).toEqual({
        id: '6f1c2f0e-58a5-4a6e-9c53-0f6f8f1d2a10',
        name: 'Kim Proef',
        ...fields,
      });
      expect(meResponseSchema.parse(answer)).toEqual(answer);
    },
  );

  it('copies no field beyond the five, whatever else the account it is handed carries', () => {
    const account = {
      id: '6f1c2f0e-58a5-4a6e-9c53-0f6f8f1d2a10',
      name: 'Kim Proef',
      role: 'client' as const,
      isOwner: false,
      language: 'nl' as const,
      email: 'kim@example.test',
    };

    expect(Object.keys(currentAccount(account)).sort()).toEqual([
      'id',
      'isOwner',
      'language',
      'name',
      'role',
    ]);
  });
});

describe('onePasswordChangeAtATime', () => {
  const account = '6f1c2f0e-58a5-4a6e-9c53-0f6f8f1d2a10';
  const another = '0b9d2f53-7a4c-4d36-8a1e-6a0e6b3f4c21';

  /** A change that runs until the test lets it end. */
  function heldChange() {
    let end = (): void => {};
    const held = new Promise<void>((resolve) => {
      end = resolve;
    });
    let started = false;
    const change = async (): Promise<'done'> => {
      started = true;
      await held;
      return 'done';
    };
    return { change, end, started: () => started };
  }

  it('runs a change and answers what it answered', async () => {
    expect(await onePasswordChangeAtATime(account, async () => 'changed')).toBe('changed');
  });

  it('refuses a second change of the same account while the first runs, as too many attempts, and never runs it', async () => {
    const first = heldChange();
    const second = heldChange();
    const running = onePasswordChangeAtATime(account, first.change);

    await expect(onePasswordChangeAtATime(account, second.change)).rejects.toBeInstanceOf(
      TooManyAttemptsError,
    );
    expect(second.started()).toBe(false);

    first.end();
    expect(await running).toBe('done');
  });

  it("lets another account's change run meanwhile", async () => {
    const first = heldChange();
    const running = onePasswordChangeAtATime(account, first.change);

    expect(await onePasswordChangeAtATime(another, async () => 'changed')).toBe('changed');

    first.end();
    await running;
  });

  it('lets the next change of the account run once the first has ended, also when it failed', async () => {
    await onePasswordChangeAtATime(account, async () => 'changed');
    const failed = onePasswordChangeAtATime(account, () => Promise.reject(new Error('It failed.')));
    await expect(failed).rejects.toThrow('It failed.');

    expect(await onePasswordChangeAtATime(account, async () => 'changed again')).toBe(
      'changed again',
    );
  });
});
