import { z } from 'zod';

export const errorCodes = [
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
  'code_not_accepted',
  'current_password_wrong',
  'password_too_common',
  'video_too_long',
  'video_too_large',
  'not_a_video',
  'unexpected',
] as const;

export type ErrorCode = (typeof errorCodes)[number];

export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.enum(errorCodes),
    message: z.string(),
  }),
});

export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;
