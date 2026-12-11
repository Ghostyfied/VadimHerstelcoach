import { generateSecret, ScureBase32Plugin, verify } from 'otplib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testClock } from '../../test-support/clock.ts';
import { codeFor } from '../../test-support/codes.ts';
import { checkAuthenticatorCode } from './authenticator.ts';

const second = 1000;
const step = 30 * second;

describe('checkAuthenticatorCode against RFC 6238, Appendix B', () => {
  // RFC 6238, Appendix B: the seed for HMAC-SHA1 is the ASCII text "12345678901234567890", and the
  // table lists 8-digit TOTP values. This app uses 6 digits; the RFC's truncation is the value
  // modulo 10^digits, so a 6-digit code is the last six digits of the 8-digit one.
  const rfcSeed = '12345678901234567890';
  const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  const sha1Rows = [
    { time: 59, totp: '94287082' },
    { time: 1111111109, totp: '07081804' },
    { time: 1111111111, totp: '14050471' },
    { time: 1234567890, totp: '89005924' },
    { time: 2000000000, totp: '69279037' },
  ];
  const sixDigits = (totp: string): string => totp.slice(-6);

  it('writes the RFC seed in base32 as the secret', () => {
    expect(Buffer.from(new ScureBase32Plugin().decode(rfcSecret)).toString('ascii')).toBe(rfcSeed);
  });

  it.each(sha1Rows)('accepts the RFC value at time $time, in its step', async ({ time, totp }) => {
    const result = await checkAuthenticatorCode({
      secret: rfcSecret,
      code: sixDigits(totp),
      at: new Date(time * second),
      lastStep: null,
    });

    expect(result).toEqual({ accepted: true, step: Math.floor(time / 30) });
  });

  it.each(sha1Rows)('produces the RFC value at time $time in codeFor', ({ time, totp }) => {
    expect(codeFor(rfcSecret, new Date(time * second))).toBe(sixDigits(totp));
  });

  it.each(sha1Rows)(
    'refuses the RFC value at time $time with a digit changed',
    async ({ time, totp }) => {
      const code = sixDigits(totp);
      const changed = `${code.slice(0, 5)}${(Number(code.slice(5)) + 1) % 10}`;

      const result = await checkAuthenticatorCode({
        secret: rfcSecret,
        code: changed,
        at: new Date(time * second),
        lastStep: null,
      });

      expect(result).toEqual({ accepted: false });
    },
  );
});

describe('checkAuthenticatorCode', () => {
  const secret = generateSecret({ length: 20 });
  // Halfway through a step.
  const start = new Date(1_765_400_000_000 + 15 * second);
  const startStep = Math.floor(start.getTime() / step);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts the current code and returns its step', async () => {
    const clock = testClock(start);

    const result = await checkAuthenticatorCode({
      secret,
      code: codeFor(secret, clock.now()),
      at: clock.now(),
      lastStep: null,
    });

    expect(result).toEqual({ accepted: true, step: startStep });
  });

  it.each([-1, 1])('accepts a code %i step away, with its own step', async (offset) => {
    const clock = testClock(start);
    const code = codeFor(secret, new Date(start.getTime() + offset * step));

    const result = await checkAuthenticatorCode({ secret, code, at: clock.now(), lastStep: null });

    expect(result).toEqual({ accepted: true, step: startStep + offset });
  });

  it.each([-2, 2])('refuses a code %i steps away', async (offset) => {
    const clock = testClock(start);
    const code = codeFor(secret, new Date(start.getTime() + offset * step));

    const result = await checkAuthenticatorCode({ secret, code, at: clock.now(), lastStep: null });

    expect(result).toEqual({ accepted: false });
  });

  it('accepts a code shown a step ago, and refuses it once the clock has moved two steps on', async () => {
    const clock = testClock(start);
    const code = codeFor(secret, clock.now());

    clock.advance(step);
    const oneStepLater = await checkAuthenticatorCode({
      secret,
      code,
      at: clock.now(),
      lastStep: null,
    });
    clock.advance(step);
    const twoStepsLater = await checkAuthenticatorCode({
      secret,
      code,
      at: clock.now(),
      lastStep: null,
    });

    expect(oneStepLater).toEqual({ accepted: true, step: startStep });
    expect(twoStepsLater).toEqual({ accepted: false });
  });

  it('refuses a code whose step is the last accepted one', async () => {
    const clock = testClock(start);

    const result = await checkAuthenticatorCode({
      secret,
      code: codeFor(secret, clock.now()),
      at: clock.now(),
      lastStep: startStep,
    });

    expect(result).toEqual({ accepted: false });
  });

  it('refuses a code whose step is before the last accepted one', async () => {
    const clock = testClock(start);

    const result = await checkAuthenticatorCode({
      secret,
      code: codeFor(secret, new Date(start.getTime() - step)),
      at: clock.now(),
      lastStep: startStep,
    });

    expect(result).toEqual({ accepted: false });
  });

  it('accepts a code whose step is after the last accepted one', async () => {
    const clock = testClock(start);

    const result = await checkAuthenticatorCode({
      secret,
      code: codeFor(secret, clock.now()),
      at: clock.now(),
      lastStep: startStep - 1,
    });

    expect(result).toEqual({ accepted: true, step: startStep });
  });

  it('refuses, without throwing, when the last accepted step is beyond the window', async () => {
    const clock = testClock(start);
    const code = codeFor(secret, clock.now());
    const lastStep = startStep + 5;
    // The library itself throws for this; the check turns it into a refusal.
    await expect(
      verify({
        secret,
        token: code,
        epoch: Math.floor(clock.now().getTime() / second),
        epochTolerance: 30,
        afterTimeStep: lastStep,
      }),
    ).rejects.toMatchObject({ name: 'AfterTimeStepRangeExceededError' });

    const result = await checkAuthenticatorCode({ secret, code, at: clock.now(), lastStep });

    expect(result).toEqual({ accepted: false });
  });

  it.each([
    ['TokenLengthError', '12345'],
    ['TokenLengthError', '1234567'],
    ['TokenLengthError', ''],
    ['TokenFormatError', '12345a'],
    ['TokenFormatError', '12 456'],
  ])('refuses, without throwing, a code the library rejects with %s: %j', async (name, code) => {
    const clock = testClock(start);
    await expect(
      verify({ secret, token: code, epoch: Math.floor(clock.now().getTime() / second) }),
    ).rejects.toMatchObject({ name });

    const result = await checkAuthenticatorCode({ secret, code, at: clock.now(), lastStep: null });

    expect(result).toEqual({ accepted: false });
  });

  it('lets an error that is not a rejection of the code through', async () => {
    const clock = testClock(start);

    await expect(
      checkAuthenticatorCode({
        secret: 'not base32 at all!',
        code: '123456',
        at: clock.now(),
        lastStep: null,
      }),
    ).rejects.toThrow();
  });

  it('checks against the time it is given, not the system clock', async () => {
    const clock = testClock(start);
    const code = codeFor(secret, clock.now());
    vi.spyOn(Date, 'now').mockImplementation(() => {
      throw new Error('the system clock was read');
    });

    const result = await checkAuthenticatorCode({ secret, code, at: clock.now(), lastStep: null });

    expect(result).toEqual({ accepted: true, step: startStep });
  });
});
