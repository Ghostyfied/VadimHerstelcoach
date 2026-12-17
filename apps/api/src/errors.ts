import type { ErrorCode } from '@herstelcoach/shared';

export class AppError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export class NotSignedInError extends AppError {
  constructor(message: string) {
    super('not_signed_in', message);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string) {
    super('not_found', message);
  }
}

export class NotAllowedError extends AppError {
  constructor(message: string) {
    super('not_allowed', message);
  }
}

export class InvalidInputError extends AppError {
  constructor(message: string) {
    super('invalid_input', message);
  }
}

/**
 * A request body that had not all arrived in the time a request has for it: answered as invalid
 * input, and the connection closed with the answer, so that no more of the body is read.
 */
export class BodyTooSlowError extends InvalidInputError {}

export class ConflictError extends AppError {
  constructor(message: string) {
    super('conflict', message);
  }
}

export class SignInFailedError extends AppError {
  constructor(message: string) {
    super('sign_in_failed', message);
  }
}

export class TooManyAttemptsError extends AppError {
  constructor(message: string) {
    super('too_many_attempts', message);
  }
}

export class LinkInvalidError extends AppError {
  constructor(message: string) {
    super('link_invalid', message);
  }
}

export class EmailUnavailableError extends AppError {
  constructor(message: string) {
    super('email_unavailable', message);
  }
}

export class SecondStepRequiredError extends AppError {
  constructor(message: string) {
    super('second_step_required', message);
  }
}

export class CodeNotAcceptedError extends AppError {
  constructor(message: string) {
    super('code_not_accepted', message);
  }
}

export class CurrentPasswordWrongError extends AppError {
  constructor(message: string) {
    super('current_password_wrong', message);
  }
}

export class PasswordTooCommonError extends AppError {
  constructor(message: string) {
    super('password_too_common', message);
  }
}

// An upload's three refusals, told apart for the practitioner. Each message is a fixed text: none
// carries anything read from the file.

export class VideoTooLongError extends AppError {
  constructor() {
    super('video_too_long', 'The video is longer than 60 seconds.');
  }
}

export class VideoTooLargeError extends AppError {
  constructor() {
    super(
      'video_too_large',
      'The video is larger than 500 megabytes, its picture beyond 4K or its frame rate beyond 240 frames a second.',
    );
  }
}

export class NotAVideoError extends AppError {
  constructor() {
    super('not_a_video', 'The file is not an MP4 or MOV video.');
  }
}

/**
 * A probe of an upload that gave no answer about the file — timed out, not started, cancelled,
 * killed, its output broken off: the server's fault, answered as unexpected, never `not_a_video`.
 */
export class ProbeFailedError extends Error {}

const statuses = {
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
} as const satisfies Record<ErrorCode, number>;

export type ErrorStatus = (typeof statuses)[ErrorCode];

export function statusOf(code: ErrorCode): ErrorStatus {
  return statuses[code];
}
