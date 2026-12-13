import { z } from 'zod';
import { languages } from './languages.ts';
import { givenPasswordSchema, newPasswordSchema } from './passwords.ts';

/** `GET /api/me`; `id` is the account's id. */
export const meResponseSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  role: z.enum(['practitioner', 'client']),
  isOwner: z.boolean(),
  language: z.enum(languages),
});

export type MeResponse = z.infer<typeof meResponseSchema>;

/** `PUT /api/me/language`. */
export const languageChangeRequestSchema = z.strictObject({
  language: z.enum(languages),
});

export type LanguageChangeRequest = z.infer<typeof languageChangeRequestSchema>;

/** `POST /api/me/password`. */
export const passwordChangeRequestSchema = z.strictObject({
  current: givenPasswordSchema,
  next: newPasswordSchema,
});

export type PasswordChangeRequest = z.infer<typeof passwordChangeRequestSchema>;
