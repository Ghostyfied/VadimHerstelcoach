import { errorCodes } from '@herstelcoach/shared';
import { describe, expect, it } from 'vitest';
import {
  AppError,
  CodeNotAcceptedError,
  ConflictError,
  CurrentPasswordWrongError,
  EmailUnavailableError,
  InvalidInputError,
  LinkInvalidError,
  NotAllowedError,
  NotAVideoError,
  NotFoundError,
  NotSignedInError,
  PasswordTooCommonError,
  ProbeFailedError,
  SecondStepRequiredError,
  SignInFailedError,
  statusOf,
  TooManyAttemptsError,
  VideoTooLargeError,
  VideoTooLongError,
} from './errors.ts';

const expectedStatuses: Record<string, number> = {
  not_signed_in: 401,
  not_found: 404,
  not_allowed: 403,
  invalid_input: 400,
  conflict: 409,
  sign_in_failed: 401,
  too_many_attempts: 429,
  link_invalid: 400,
  email_unavailable: 409,
  second_step_required: 403,
  code_not_accepted: 400,
  current_password_wrong: 400,
  password_too_common: 400,
  video_too_long: 422,
  video_too_large: 413,
  not_a_video: 415,
  unexpected: 500,
};

describe('the error classes', () => {
  it.each([
    ['NotSignedInError', new NotSignedInError('No session.'), 'not_signed_in'],
    ['NotFoundError', new NotFoundError('No such client.'), 'not_found'],
    ['NotAllowedError', new NotAllowedError('Owner only.'), 'not_allowed'],
    ['InvalidInputError', new InvalidInputError('Body does not parse.'), 'invalid_input'],
    ['ConflictError', new ConflictError('Already a member.'), 'conflict'],
    ['SignInFailedError', new SignInFailedError('Sign-in failed.'), 'sign_in_failed'],
    ['TooManyAttemptsError', new TooManyAttemptsError('Address blocked.'), 'too_many_attempts'],
    ['LinkInvalidError', new LinkInvalidError('Link not usable.'), 'link_invalid'],
    ['EmailUnavailableError', new EmailUnavailableError('Address taken.'), 'email_unavailable'],
    [
      'SecondStepRequiredError',
      new SecondStepRequiredError('Code too old.'),
      'second_step_required',
    ],
    ['CodeNotAcceptedError', new CodeNotAcceptedError('Code refused.'), 'code_not_accepted'],
    [
      'CurrentPasswordWrongError',
      new CurrentPasswordWrongError('Current password wrong.'),
      'current_password_wrong',
    ],
    [
      'PasswordTooCommonError',
      new PasswordTooCommonError('Password on the list.'),
      'password_too_common',
    ],
  ])('%s carries its code and message', (_name, error, code) => {
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(code);
    expect(error.message).not.toBe('');
  });

  // An upload's refusals carry a fixed text of their own: nothing of the file goes into a message.
  it.each([
    ['VideoTooLongError', () => new VideoTooLongError(), 'video_too_long'],
    ['VideoTooLargeError', () => new VideoTooLargeError(), 'video_too_large'],
    ['NotAVideoError', () => new NotAVideoError(), 'not_a_video'],
  ])('%s carries its code and the same fixed message each time', (_name, create, code) => {
    const error = create();

    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(code);
    expect(error.message).not.toBe('');
    expect(create().message).toBe(error.message);
  });

  // A probe that gave no answer is the server's fault: it has no code of its own, so the app
  // answers it as unexpected, never as one of an upload's refusals.
  it('makes ProbeFailedError no AppError', () => {
    expect(new ProbeFailedError('The probe failed.')).not.toBeInstanceOf(AppError);
  });

  it('keeps the developer message it was given', () => {
    expect(new NotFoundError('No such client.').message).toBe('No such client.');
  });
});

describe('statusOf', () => {
  it('is tested for exactly the codes in errorCodes', () => {
    expect(Object.keys(expectedStatuses).sort()).toEqual([...errorCodes].sort());
  });

  it.each(errorCodes)('gives %s its status', (code) => {
    expect(statusOf(code)).toBe(expectedStatuses[code]);
  });
});
