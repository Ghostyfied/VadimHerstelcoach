import { z } from 'zod';
import { languages } from './languages.ts';
import { givenPasswordSchema, newPasswordSchema } from './passwords.ts';

/** `POST /api/auth/sign-in`. */
export const signInRequestSchema = z.strictObject({
  email: z.string(),
  password: givenPasswordSchema,
});

export type SignInRequest = z.infer<typeof signInRequestSchema>;

export const signInResponseSchema = z.strictObject({
  next: z.enum(['home', 'second-step', 'setup-link-sent']),
});

export type SignInResponse = z.infer<typeof signInResponseSchema>;

/** `POST /api/auth/second-step`, `POST /api/auth/setup/confirm` and `POST /api/me/reconfirm`. */
export const codeRequestSchema = z.strictObject({
  code: z.string(),
});

export type CodeRequest = z.infer<typeof codeRequestSchema>;

export const secondStepResponseSchema = z.strictObject({
  next: z.literal('home'),
});

export type SecondStepResponse = z.infer<typeof secondStepResponseSchema>;

/** `POST /api/auth/setup/start`, which takes no body. */
export const setupStartResponseSchema = z.strictObject({
  uri: z.string(),
  key: z.string(),
});

export type SetupStartResponse = z.infer<typeof setupStartResponseSchema>;

export const setupConfirmResponseSchema = z.strictObject({
  recoveryCodes: z.array(z.string()),
});

export type SetupConfirmResponse = z.infer<typeof setupConfirmResponseSchema>;

/** `GET /api/auth/session`. */
export const sessionResponseSchema = z.strictObject({
  kind: z.enum(['full', 'second-step', 'setup']),
});

export type SessionResponse = z.infer<typeof sessionResponseSchema>;

/** `POST /api/links/invitation/inspect` and `POST /api/links/setup/open`. */
export const tokenRequestSchema = z.strictObject({
  token: z.string(),
});

export type TokenRequest = z.infer<typeof tokenRequestSchema>;

export const invitationInspectResponseSchema = z.strictObject({
  name: z.string(),
  language: z.enum(languages),
});

export type InvitationInspectResponse = z.infer<typeof invitationInspectResponseSchema>;

/** `POST /api/links/invitation/accept` and `POST /api/links/password-reset/complete`. */
export const tokenPasswordRequestSchema = z.strictObject({
  token: z.string(),
  password: newPasswordSchema,
});

export type TokenPasswordRequest = z.infer<typeof tokenPasswordRequestSchema>;

export const invitationAcceptResponseSchema = z.strictObject({
  next: z.enum(['home', 'setup']),
});

export type InvitationAcceptResponse = z.infer<typeof invitationAcceptResponseSchema>;

export const setupLinkOpenResponseSchema = z.strictObject({
  next: z.literal('setup'),
});

export type SetupLinkOpenResponse = z.infer<typeof setupLinkOpenResponseSchema>;

/**
 * `POST /api/password-resets`. No stored address is longer than 254 characters, so a longer text
 * names no account and is refused before any work is queued for it.
 */
export const emailRequestSchema = z.strictObject({
  email: z.string().max(254),
});

export type EmailRequest = z.infer<typeof emailRequestSchema>;
