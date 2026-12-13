import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { codeFor } from '../../test-support/codes.ts';
import { captureLog } from '../../test-support/log-capture.ts';
import { checkStoredCode } from './second-step.service.ts';
import { encryptSecret } from './second-step-secret.ts';

const moment = new Date('2026-12-11T09:00:00.000Z');
const step = 30_000;
const stepOf = (time: Date): number => Math.floor(time.getTime() / step);
const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const accountId = '6f1c2f0e-58a5-4a6e-9c53-0f6f8f1d2a10';
const secondStepKey = { id: 'key-1', key: Buffer.alloc(32, 5) };

/** The account's second step as its row stores it, the secret encrypted under the key. */
function stored(fields: { lastStep?: number | null; keyId?: string; forAccount?: string } = {}) {
  return {
    secondStepSecret: encryptSecret(secret, secondStepKey.key, fields.forAccount ?? accountId),
    secondStepKeyId: fields.keyId ?? secondStepKey.id,
    secondStepLastCounter: fields.lastStep ?? null,
  };
}

function check(
  second: Parameters<typeof checkStoredCode>[2],
  code: string,
  at: Date = moment,
  key = secondStepKey,
) {
  const capture = captureLog();
  const checking = checkStoredCode(
    { secondStepKey: key, log: capture.log },
    accountId,
    second,
    code,
    at,
  );
  return { capture, checking };
}

describe('checkStoredCode', () => {
  it("accepts the secret's code of the time given, answers its step, and logs nothing", async () => {
    const { capture, checking } = check(stored(), codeFor(secret, moment));

    expect(await checking).toEqual({ accepted: true, step: stepOf(moment) });
    expect(capture.entries).toEqual([]);
  });

  it('refuses a wrong code, and a code of the step already accepted, logging nothing', async () => {
    const wrong = check(stored(), codeFor(secret, new Date(moment.getTime() + 2 * step)));
    const again = check(stored({ lastStep: stepOf(moment) }), codeFor(secret, moment));

    expect(await wrong.checking).toEqual({ accepted: false, clockBehind: false });
    expect(await again.checking).toEqual({ accepted: false, clockBehind: false });
    expect([...wrong.capture.entries, ...again.capture.entries]).toEqual([]);
  });

  it.each([
    ['no secret', { secondStepSecret: null, secondStepKeyId: null, secondStepLastCounter: null }],
    ['a secret without a key id', { ...stored(), secondStepKeyId: null }],
  ])('refuses any code against %s, logging nothing', async (_what, second) => {
    const { capture, checking } = check(second, codeFor(secret, moment));

    expect(await checking).toEqual({ accepted: false, clockBehind: false });
    expect(capture.entries).toEqual([]);
  });

  it('refuses a right code when the stored key id is not the key it was given, and logs one fixed line', async () => {
    const { capture, checking } = check(stored({ keyId: 'retired-1' }), codeFor(secret, moment));

    expect(await checking).toEqual({ accepted: false, clockBehind: false });
    expect(capture.entries).toEqual([{ event: 'second-step key not found' }]);
  });

  it.each([
    ['a secret encrypted for another account', stored({ forAccount: randomUUID() }), secondStepKey],
    ['a secret the key does not decrypt', stored(), { id: 'key-1', key: Buffer.alloc(32, 6) }],
  ])(
    "refuses a right code against %s, and logs the failure's class alone",
    async (_what, second, key) => {
      const { capture, checking } = check(second, codeFor(secret, moment), moment, key);

      expect(await checking).toEqual({ accepted: false, clockBehind: false });
      expect(capture.entries).toEqual([{ event: 'second-step code not checked', error: 'Error' }]);
    },
  );

  it('refuses a code while the last accepted step is two steps ahead of the time given, and logs one fixed line', async () => {
    const { capture, checking } = check(
      stored({ lastStep: stepOf(moment) + 2 }),
      codeFor(secret, moment),
    );

    expect(await checking).toEqual({ accepted: false, clockBehind: true });
    expect(capture.entries).toEqual([{ event: 'second-step clock behind' }]);
  });

  it('writes no code, secret, key or account id to the log, whatever the refusal', async () => {
    const code = codeFor(secret, moment);
    const logged = [
      check(stored({ keyId: 'retired-1' }), code),
      check(stored({ forAccount: randomUUID() }), code),
      check(stored({ lastStep: stepOf(moment) + 2 }), code),
    ];
    await Promise.all(logged.map(({ checking }) => checking));

    const text = JSON.stringify(logged.flatMap(({ capture }) => capture.entries));
    for (const value of [code, secret, accountId, secondStepKey.key.toString('base64')]) {
      expect(text).not.toContain(value);
    }
  });
});
