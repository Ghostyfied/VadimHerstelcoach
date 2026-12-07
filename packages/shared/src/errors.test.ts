import { describe, expect, it } from 'vitest';
import { errorCodes, errorEnvelopeSchema } from './errors.ts';

const expectedCodes = [
  'not_signed_in',
  'not_found',
  'not_allowed',
  'invalid_input',
  'conflict',
  'sign_in_failed',
  'too_many_attempts',
  'link_invalid',
  'email_unavailable',
  'second_step_required',
  'unexpected',
];

describe('errorCodes', () => {
  it('holds exactly the eleven shared codes', () => {
    expect([...errorCodes].sort()).toEqual([...expectedCodes].sort());
  });
});

describe('errorEnvelopeSchema', () => {
  it.each(expectedCodes)('accepts the code %s', (code) => {
    const envelope = { error: { code, message: 'Something happened.' } };

    expect(errorEnvelopeSchema.safeParse(envelope).success).toBe(true);
  });

  it('rejects an unknown code', () => {
    const envelope = { error: { code: 'teapot', message: 'Something happened.' } };

    expect(errorEnvelopeSchema.safeParse(envelope).success).toBe(false);
  });

  it('rejects an envelope without a message', () => {
    const envelope = { error: { code: 'not_found' } };

    expect(errorEnvelopeSchema.safeParse(envelope).success).toBe(false);
  });
});
