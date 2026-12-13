// First, so that it holds before any schema below is made.
import './zod-settings.ts';

export {
  type LanguageChangeRequest,
  languageChangeRequestSchema,
  type MeResponse,
  meResponseSchema,
  type PasswordChangeRequest,
  passwordChangeRequestSchema,
} from './account.ts';
export {
  type CodeRequest,
  codeRequestSchema,
  type EmailRequest,
  emailRequestSchema,
  type InvitationAcceptResponse,
  type InvitationInspectResponse,
  invitationAcceptResponseSchema,
  invitationInspectResponseSchema,
  type SecondStepResponse,
  type SessionResponse,
  type SetupConfirmResponse,
  type SetupLinkOpenResponse,
  type SetupStartResponse,
  type SignInRequest,
  type SignInResponse,
  secondStepResponseSchema,
  sessionResponseSchema,
  setupConfirmResponseSchema,
  setupLinkOpenResponseSchema,
  setupStartResponseSchema,
  signInRequestSchema,
  signInResponseSchema,
  type TokenPasswordRequest,
  type TokenRequest,
  tokenPasswordRequestSchema,
  tokenRequestSchema,
} from './auth.ts';
export { type ErrorCode, type ErrorEnvelope, errorCodes, errorEnvelopeSchema } from './errors.ts';
export { type HealthResponse, healthResponseSchema } from './health.ts';
export { type Language, languages } from './languages.ts';
export {
  givenPasswordSchema,
  newPasswordSchema,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type PasswordLength,
  passwordLengthOf,
} from './passwords.ts';
export { createTranslator } from './translator.ts';
