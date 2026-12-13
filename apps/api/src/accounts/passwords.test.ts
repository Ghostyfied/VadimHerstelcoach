import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hash as argon2Hash } from '@node-rs/argon2';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvalidInputError, PasswordTooCommonError, TooManyAttemptsError } from '../errors.ts';
import { checkNewPassword } from './passwords.rules.ts';
import {
  checkWithinSlot,
  commonPasswords,
  createSlots,
  hash,
  hashNewPassword,
  passwordSlots,
  type Slots,
  verify,
  withSlot,
} from './passwords.ts';

const repositoryRoot = join(import.meta.dirname, '..', '..', '..', '..');
const listPath = join(import.meta.dirname, 'common-passwords.txt');

const password = 'Paarse-olifant-op-de-fiets';
const phcFormat = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/;

/** A promise and the function that settles it, for work a test holds open. */
function held(): { promise: Promise<void>; release: () => void } {
  let release = (): void => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** Takes every slot of `slots` with work that runs until the returned function is called. */
function fill(slots: Slots, count: number): () => Promise<void> {
  const holds = Array.from({ length: count }, () => held());
  const runs = holds.map((hold) => slots.run(() => hold.promise));
  return async () => {
    for (const hold of holds) {
      hold.release();
    }
    await Promise.all(runs);
  };
}

/** Lets promise callbacks that are already due run. */
async function settle(): Promise<void> {
  for (let round = 0; round < 10; round += 1) {
    await Promise.resolve();
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe('hash', () => {
  it('stores Argon2id with 19456 KiB, 2 passes and parallelism 1', async () => {
    expect(await hash(password)).toMatch(phcFormat);
  });

  it('gives two hashes of one password different salts', async () => {
    expect(await hash(password)).not.toBe(await hash(password));
  });

  it('refuses a password that is not well-formed, without naming it', async () => {
    const text = 'geheim-wachtwoord\uD800';

    const refusal = await hash(text).then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(refusal).toBeInstanceOf(InvalidInputError);
    expect((refusal as Error).message).not.toContain('geheim');
  });
});

describe('verify', () => {
  it('accepts the password a hash was made from', async () => {
    expect(await verify(await hash(password), password)).toBe(true);
  });

  it('refuses another password', async () => {
    expect(await verify(await hash(password), 'Paarse-olifant-op-de-fietz')).toBe(false);
  });

  it('refuses the same password in other capitals', async () => {
    expect(await verify(await hash(password), password.toUpperCase())).toBe(false);
  });

  it('accepts a password typed in another Unicode form than the one it was set in', async () => {
    const stored = await hash('Koffie-café-ochtend');

    expect(await verify(stored, 'Koffie-café-ochtend')).toBe(true);
    expect(await verify(stored, 'Ｋｏｆｆｉｅ－ｃａｆé－ｏｃｈｔｅｎｄ')).toBe(true);
  });

  it('refuses a given password that is not well-formed, even against a hash of its replacement character', async () => {
    const stored = await hash('geheim-wachtwoord�');

    await expect(verify(stored, 'geheim-wachtwoord\uD800')).resolves.toBe(false);
    await expect(verify(stored, 'geheim-wachtwoord�')).resolves.toBe(true);
  });

  it('refuses a password against no stored hash, the path for an unknown or inactive account', async () => {
    await expect(verify(null, password)).resolves.toBe(false);
  });

  it.each([
    ['an empty string', ''],
    ['text that is no hash', 'geen hash'],
    ['a hash without its digest', '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0c2FsdA'],
    ['a digest that is not base64', '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0c2FsdA$!!!!'],
    ['a memory cost below the minimum', '$argon2id$v=19$m=1,t=2,p=1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaA'],
    ['an unknown version', '$argon2id$v=99$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaA'],
  ])(
    'answers a stored string that is %s as a wrong password, without throwing',
    async (_what, stored) => {
      await expect(verify(stored, password)).resolves.toBe(false);
    },
  );

  it('spends as long on the path without a hash as on a wrong password against a real hash', async () => {
    // The margin: the medians of 15 runs of each path, taken in turn, differ by no more than 30%
    // of the real path's median. A path that checked nothing, or a cheaper dummy, falls far outside.
    const stored = await hash(password);
    const real: number[] = [];
    const dummy: number[] = [];
    const timed = async (run: () => Promise<boolean>): Promise<number> => {
      const start = performance.now();
      await run();
      return performance.now() - start;
    };
    for (let run = 0; run < 15; run += 1) {
      real.push(await timed(() => verify(stored, 'Een-ander-wachtwoord')));
      dummy.push(await timed(() => verify(null, 'Een-ander-wachtwoord')));
    }
    const median = (times: number[]): number => times.sort((a, b) => a - b)[7] ?? 0;

    expect(median(real)).toBeGreaterThan(1);
    expect(Math.abs(median(dummy) - median(real))).toBeLessThanOrEqual(median(real) * 0.3);
  });
});

describe('createSlots', () => {
  it('runs as many pieces of work at once as it has slots, and the next when one frees', async () => {
    const slots = createSlots({ size: 4, waitMs: 1000 });
    const holds = Array.from({ length: 6 }, () => held());
    let running = 0;
    let most = 0;
    const runs = holds.map((hold) =>
      slots.run(async () => {
        running += 1;
        most = Math.max(most, running);
        await hold.promise;
        running -= 1;
      }),
    );
    await settle();

    expect(running).toBe(4);
    expect(slots.inUse).toBe(4);
    expect(slots.waiting).toBe(2);

    holds[0]?.release();
    await settle();

    expect(running).toBe(4);
    expect(slots.waiting).toBe(1);

    for (const hold of holds) {
      hold.release();
    }
    await Promise.all(runs);

    expect(most).toBe(4);
    expect(slots.inUse).toBe(0);
  });

  it('refuses work that found no free slot within its wait, and never runs it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const slots = createSlots({ size: 4, waitMs: 100 });
    const releaseAll = fill(slots, 4);
    const fifth = vi.fn(async () => 'ran');
    const outcome = slots.run(fifth).then(
      () => 'ran',
      (error: unknown) => error,
    );

    await vi.advanceTimersByTimeAsync(99);
    expect(slots.waiting).toBe(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toBeInstanceOf(TooManyAttemptsError);
    expect(fifth).not.toHaveBeenCalled();
    expect(slots.waiting).toBe(0);

    await releaseAll();
    expect(slots.inUse).toBe(0);
    expect(fifth).not.toHaveBeenCalled();
  });

  it('runs waiting work that gets a slot before its wait ends, and does not refuse it later', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const slots = createSlots({ size: 1, waitMs: 100 });
    const first = held();
    const firstRun = slots.run(() => first.promise);
    const second = slots.run(async () => 'second ran');

    await vi.advanceTimersByTimeAsync(50);
    first.release();
    await firstRun;

    expect(await second).toBe('second ran');
    await vi.advanceTimersByTimeAsync(100);
    expect(slots.inUse).toBe(0);
  });

  it('frees the slot of work that throws', async () => {
    const slots = createSlots({ size: 1, waitMs: 100 });

    await expect(
      slots.run(async () => {
        throw new Error('work failed');
      }),
    ).rejects.toThrow('work failed');
    expect(slots.inUse).toBe(0);
    expect(await slots.run(async () => 'next')).toBe('next');
  });
});

describe('the password slots', () => {
  it('hold every hash and every check, the check without a hash included', async () => {
    const stored = await hash(password);
    const releaseAll = fill(passwordSlots, 4);
    await settle();
    const checks = [hash(password), verify(stored, password), verify(null, password)];
    await settle();

    expect(passwordSlots.waiting).toBe(3);

    await releaseAll();
    const [newHash, right, none] = await Promise.all(checks);

    expect(newHash).toMatch(phcFormat);
    expect(right).toBe(true);
    expect(none).toBe(false);
    expect(passwordSlots.inUse).toBe(0);
  });

  it('let no more than four checks run at once and refuse a fifth after 2 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const stored = await hash(password);
    const releaseAll = fill(passwordSlots, 4);
    await settle();
    const fifth = verify(stored, password).then(
      () => 'checked',
      (error: unknown) => error,
    );

    await vi.advanceTimersByTimeAsync(1999);
    expect(passwordSlots.waiting).toBe(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(await fifth).toBeInstanceOf(TooManyAttemptsError);

    await releaseAll();
    expect(passwordSlots.inUse).toBe(0);
  });
});

describe('the common-password list', () => {
  const text = readFileSync(listPath, 'utf8');
  const lines = text.split('\n').slice(0, -1);

  it('holds the 46,146 entries, one per line, each line ending in a line feed', () => {
    expect(text.endsWith('\n')).toBe(true);
    expect(text).not.toContain('\r');
    expect(lines).toHaveLength(46146);
  });

  it('holds each entry once, lower-cased, of 12 or more characters', () => {
    expect(new Set(lines).size).toBe(lines.length);
    expect(lines.filter((line) => line !== line.toLowerCase())).toEqual([]);
    expect(lines.filter((line) => [...line].length < 12)).toEqual([]);
  });

  it('is the file built from the pinned source, unchanged', () => {
    expect(createHash('sha256').update(text).digest('hex')).toBe(
      '463363d6be260dec0b2bb9cbad7a808811cfadc55436afb245312f3c336528a1',
    );
  });

  it('is loaded into the set the server checks new passwords against', () => {
    expect(commonPasswords.size).toBe(46146);
    expect(commonPasswords.has(lines[0] ?? '')).toBe(true);
  });

  it('makes a listed password in capitals too common', () => {
    expect(checkNewPassword('123QWEASDZXC', commonPasswords)).toBe('too_common');
  });

  it('names its origin, commit and licence in THIRD-PARTY-NOTICES.md', () => {
    const notices = readFileSync(join(repositoryRoot, 'THIRD-PARTY-NOTICES.md'), 'utf8');

    expect(notices).toContain('apps/api/src/accounts/common-passwords.txt');
    expect(notices).toContain(
      'Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt',
    );
    expect(notices).toContain('ceb2223e60b15733ce9c91f05338f934cc73ded2');
    expect(notices).toContain('Copyright (c) 2018 Daniel Miessler');
    expect(notices).toContain('Permission is hereby granted, free of charge');
  });
});

describe('hash, on the form of a password', () => {
  it('stores one hash for a password typed as a letter and an accent and as one character', async () => {
    const composed = 'Koffie-café-ochtend';
    const decomposed = 'Koffie-café-ochtend';
    expect(decomposed).not.toBe(composed);

    expect(await verify(await hash(decomposed), composed)).toBe(true);
  });

  it('stores one hash for a password typed in full-width letters and in plain ones', async () => {
    const fullWidth = 'Ｐａａｒｓｅ-olifant-op-de-fiets';
    expect(fullWidth).not.toBe(password);

    expect(await verify(await hash(fullWidth), password)).toBe(true);
  });
});

describe('withSlot', () => {
  it('runs its work in one password slot, frees it when the work ends, and answers what the work answered', async () => {
    const hold = held();
    const running = withSlot(async () => {
      await hold.promise;
      return 'done';
    });
    await settle();

    expect(passwordSlots.inUse).toBe(1);
    hold.release();
    expect(await running).toBe('done');
    expect(passwordSlots.inUse).toBe(0);
  });

  it('refuses its work after 2 seconds when every slot is taken, and never runs it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const releaseAll = fill(passwordSlots, 4);
    try {
      await settle();
      let ran = false;
      const refused = withSlot(async () => {
        ran = true;
      }).catch((error: unknown) => error);

      await vi.advanceTimersByTimeAsync(1999);
      expect(passwordSlots.waiting).toBe(1);
      await vi.advanceTimersByTimeAsync(1);

      expect(await refused).toBeInstanceOf(TooManyAttemptsError);
      expect(ran).toBe(false);
    } finally {
      await releaseAll();
    }
  });

  it('lets four pieces of work at once each check a password with checkWithinSlot inside it, and answers all four', async () => {
    const stored = await hash(password);
    const started = performance.now();

    const answers = await Promise.all(
      [password, password, 'een-ander-wachtwoord', password].map((given) =>
        withSlot(() => checkWithinSlot(stored, given)),
      ),
    );

    expect(answers).toEqual([true, true, false, true]);
    // A slot taken inside the slot would have left all four waiting until each was refused.
    expect(performance.now() - started).toBeLessThan(2000);
    expect(passwordSlots.inUse).toBe(0);
  });
});

describe('checkWithinSlot', () => {
  it('answers inside withSlot without taking a slot of its own', async () => {
    const stored = await hash(password);

    const seen = await withSlot(async () => ({
      right: await checkWithinSlot(stored, password),
      wrong: await checkWithinSlot(stored, 'een-ander-wachtwoord'),
      noHash: await checkWithinSlot(null, password),
      inUse: passwordSlots.inUse,
      waiting: passwordSlots.waiting,
    }));

    expect(seen).toEqual({ right: true, wrong: false, noHash: false, inUse: 1, waiting: 0 });
    expect(passwordSlots.inUse).toBe(0);
  });

  it('refuses to run outside withSlot, where a check would not be bounded', async () => {
    const stored = await hash(password);

    await expect(checkWithinSlot(stored, password)).rejects.toThrow(
      'checkWithinSlot is for work that holds a slot through withSlot.',
    );
  });
});

describe('work that holds a slot through withSlot', () => {
  it.each([
    ['verify', () => verify(null, password)],
    ['hash', () => hash(password)],
    ['a second withSlot', () => withSlot(async () => 'never run')],
  ])('is refused %s, which would wait for a second slot', async (_what, nested) => {
    const outcome = await withSlot(() => nested().catch((error: unknown) => error));

    expect(outcome).toBeInstanceOf(Error);
    expect((outcome as Error).message).toBe(
      'This work already holds a password slot: it checks with checkWithinSlot.',
    );
    expect(passwordSlots.inUse).toBe(0);
  });

  it('leaves work outside it free to verify and hash as before', async () => {
    await withSlot(async () => 'done');

    expect(await verify(await hash(password), password)).toBe(true);
  });
});

describe('hashNewPassword', () => {
  it('answers the stored form of a password that meets the rules: one verify accepts', async () => {
    const stored = await hashNewPassword(password);

    expect(stored).toMatch(phcFormat);
    expect(await verify(stored, password)).toBe(true);
  });

  it.each([
    ['of 11 characters', 'kort-wachtw'],
    ['of 129 characters', 'a'.repeat(129)],
    ['that is not well-formed Unicode: a lone surrogate', `${password}\ud800`],
  ])('refuses a password %s as invalid_input', async (_what, refused) => {
    await expect(hashNewPassword(refused)).rejects.toBeInstanceOf(InvalidInputError);
  });

  it('refuses a password on the common list, in capitals too, as password_too_common', async () => {
    await expect(hashNewPassword('Password1234')).rejects.toBeInstanceOf(PasswordTooCommonError);
  });

  it('refuses a password the rules refuse without waiting for a slot: with every slot taken, at once', async () => {
    const releaseAll = fill(passwordSlots, 4);
    try {
      await settle();

      await expect(hashNewPassword('Password1234')).rejects.toBeInstanceOf(PasswordTooCommonError);
      await expect(hashNewPassword('kort-wachtw')).rejects.toBeInstanceOf(InvalidInputError);
      expect(passwordSlots.waiting).toBe(0);
    } finally {
      await releaseAll();
    }
  });
});

describe('verify, on a stored hash with other cost settings', () => {
  it.each([
    ['more memory', { memoryCost: 32768 }],
    ['more passes', { timeCost: 3 }],
    ['more lanes', { parallelism: 2 }],
    ['less memory', { memoryCost: 8192 }],
    ['a number of lanes that begins like the right one', { parallelism: 16 }],
  ])('does not accept a hash made with %s, even for the right password', async (_what, options) => {
    const stored = await argon2Hash(password, options);

    expect(await verify(stored, password)).toBe(false);
  });

  it('answers for a stored hash that names all the memory there is, and runs no such check', async () => {
    const stored = (await hash(password)).replace('m=19456', 'm=4294967295');

    expect(await verify(stored, password)).toBe(false);
  });
});

describe('createSlots, on who is served', () => {
  it('serves waiting work in the order it came', async () => {
    const slots = createSlots({ size: 1, waitMs: 1000 });
    const first = held();
    const started: string[] = [];
    const holding = slots.run(() => first.promise);
    const runs = ['A', 'B', 'C'].map((name) =>
      slots.run(async () => {
        started.push(name);
      }),
    );
    await settle();
    expect(slots.waiting).toBe(3);

    first.release();
    await Promise.all([holding, ...runs]);

    expect(started).toEqual(['A', 'B', 'C']);
    expect(slots.inUse).toBe(0);
  });

  it('takes out the work whose wait ended and still serves the work that came after it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const slots = createSlots({ size: 1, waitMs: 100 });
    const first = held();
    const holding = slots.run(() => first.promise);
    const early = slots.run(async () => 'early');
    const earlyRefused = expect(early).rejects.toBeInstanceOf(TooManyAttemptsError);
    await vi.advanceTimersByTimeAsync(60);
    let lateRan = false;
    const late = slots.run(async () => {
      lateRan = true;
    });
    await settle();
    expect(slots.waiting).toBe(2);

    await vi.advanceTimersByTimeAsync(40);
    await earlyRefused;

    expect(slots.waiting).toBe(1);
    expect(lateRan).toBe(false);
    first.release();
    await holding;
    await late;
    expect(lateRan).toBe(true);
    expect(slots.inUse).toBe(0);
  });
});
