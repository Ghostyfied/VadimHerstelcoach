import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import { InvalidInputError, PasswordTooCommonError, TooManyAttemptsError } from '../errors.ts';
import { checkNewPassword, passwordForm } from './passwords.rules.ts';

export type SlotOptions = { readonly size: number; readonly waitMs: number };

/** A limit on how much work runs at once; work that finds no slot within `waitMs` is refused. */
export type Slots = {
  readonly inUse: number;
  readonly waiting: number;
  run<T>(work: () => Promise<T>): Promise<T>;
};

export function createSlots({ size, waitMs }: SlotOptions): Slots {
  let inUse = 0;
  // Each waiting piece of work is given its slot by calling its entry.
  const waiters: (() => void)[] = [];

  const acquire = (): Promise<void> => {
    if (inUse < size) {
      inUse += 1;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const grant = (): void => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        waiters.splice(waiters.indexOf(grant), 1);
        reject(new TooManyAttemptsError('Too many attempts. Try again later.'));
      }, waitMs);
      waiters.push(grant);
    });
  };

  // A freed slot passes straight to the longest-waiting work, so `inUse` stays the same.
  const release = (): void => {
    const next = waiters.shift();
    if (next === undefined) {
      inUse -= 1;
    } else {
      next();
    }
  };

  return {
    get inUse() {
      return inUse;
    },
    get waiting() {
      return waiters.length;
    },
    async run(work) {
      await acquire();
      try {
        return await work();
      } finally {
        release();
      }
    },
  };
}

/** Every password hash and check runs in one of these slots. */
export const passwordSlots = createSlots({ size: 4, waitMs: 2000 });

// Set for the work that runs inside `withSlot`, so that it can be told from work that holds no
// slot: four pieces of work that each held one slot and waited for a second would wait for ever.
const slotHeld = new AsyncLocalStorage<true>();

function refuseASecondSlot(): void {
  if (slotHeld.getStore() === true) {
    throw new Error('This work already holds a password slot: it checks with checkWithinSlot.');
  }
}

/**
 * Runs `fn` in one password slot, held for as long as `fn` runs, after waiting at most 2 seconds
 * for one; otherwise rejects with `TooManyAttemptsError` without running it. Work inside `fn`
 * checks a password with `checkWithinSlot`; `verify` and `hash`, which take a slot of their own,
 * refuse to run there.
 */
export async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  refuseASecondSlot();
  return passwordSlots.run(() => slotHeld.run(true, fn));
}

/** The common-password list, lower-cased. */
export const commonPasswords: ReadonlySet<string> = new Set(
  readFileSync(new URL('./common-passwords.txt', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line !== ''),
);

// Checked in place of a stored hash when there is none, so that both paths take as long.
const dummyHash = await argon2Hash(randomBytes(32).toString('base64'));

/** The stored form of `password`: Argon2id with the library's defaults. */
export async function hash(password: string): Promise<string> {
  const form = passwordForm(password);
  if (form === undefined) {
    throw new InvalidInputError('A password must be well-formed Unicode.');
  }
  refuseASecondSlot();
  return passwordSlots.run(() => argon2Hash(form));
}

/**
 * The stored form of a new password, once it has passed the rules: one on the common list is
 * `password_too_common`; a length outside 12 to 128 and a text that is not well-formed Unicode
 * are `invalid_input`. A password the rules refuse is refused before any slot is waited for.
 * The caller judges whatever gives the right to set a password — a link, a current password —
 * before it calls this. The services that consume a link call it before they open their
 * transaction.
 */
export async function hashNewPassword(password: string): Promise<string> {
  const verdict = checkNewPassword(password, commonPasswords);
  if (verdict === 'too_common') {
    throw new PasswordTooCommonError('The password is too common.');
  }
  if (verdict !== 'ok') {
    throw new InvalidInputError('The password does not meet the rules.');
  }
  return hash(password);
}

/**
 * Whether `password` matches `stored`, checked in a slot of its own. With no stored hash the
 * dummy hash is checked and the answer is false. A stored string that is not a hash this server
 * makes is a wrong password. Rejects with `TooManyAttemptsError` when no slot frees in time, and
 * with the library's own error when it fails for another reason than a malformed stored string.
 */
export async function verify(stored: string | null, password: string): Promise<boolean> {
  refuseASecondSlot();
  return passwordSlots.run(() => matchesStored(stored, password));
}

/**
 * `verify` without a slot of its own, for work that holds one through `withSlot`, and for no
 * other: called anywhere else it throws, since a check outside a slot is not bounded.
 */
export async function checkWithinSlot(stored: string | null, password: string): Promise<boolean> {
  if (slotHeld.getStore() !== true) {
    throw new Error('checkWithinSlot is for work that holds a slot through withSlot.');
  }
  return matchesStored(stored, password);
}

async function matchesStored(stored: string | null, password: string): Promise<boolean> {
  const form = passwordForm(password);
  if (form === undefined) {
    return false;
  }
  if (stored === null) {
    await matches(dummyHash, form);
    return false;
  }
  return matches(stored, form);
}

// What every hash this server makes starts with. The library runs a check at the cost the stored
// string names, and a string naming an enormous cost would never finish and never free its slot.
const storedPrefix = '$argon2id$v=19$m=19456,t=2,p=1$';

async function matches(stored: string, form: string): Promise<boolean> {
  if (!stored.startsWith(storedPrefix)) {
    return false;
  }
  try {
    return await argon2Verify(stored, form);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'InvalidArg') {
      return false;
    }
    throw error;
  }
}
