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

export class ConflictError extends AppError {
  constructor(message: string) {
    super('conflict', message);
  }
}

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
  unexpected: 500,
} as const satisfies Record<ErrorCode, number>;

export type ErrorStatus = (typeof statuses)[ErrorCode];

export function statusOf(code: ErrorCode): ErrorStatus {
  return statuses[code];
}
