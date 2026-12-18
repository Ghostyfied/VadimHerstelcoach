import { z } from 'zod';
import { languages } from './languages.ts';
import { clientRowOverviewSchema } from './overview.ts';

// A name and an address are texts here with no limit of their own: the invitation service judges
// both and refuses what it cannot store as `invalid_input`.

export const roleLabels = ['physio', 'strength_trainer', 'technique_analyst'] as const;

export type RoleLabel = (typeof roleLabels)[number];

export const accountStates = ['invited', 'active', 'withdrawn', 'deactivated'] as const;

export type AccountState = (typeof accountStates)[number];

/** A practitioner on a client's team; `id` is the practitioner's account id. */
const teamMemberSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  roleLabel: z.enum(roleLabels),
  active: z.boolean(),
});

export type TeamMember = z.infer<typeof teamMemberSchema>;

/** `GET /api/clients`; `id` is the client's account id, `overview` what the list shows beside the name. */
export const clientListResponseSchema = z.strictObject({
  clients: z.array(
    z.strictObject({
      id: z.string(),
      name: z.string(),
      state: z.enum(accountStates),
      overview: clientRowOverviewSchema,
    }),
  ),
});

export type ClientListResponse = z.infer<typeof clientListResponseSchema>;

/** `POST /api/clients`. */
export const clientCreateRequestSchema = z.strictObject({
  name: z.string(),
  email: z.string(),
  language: z.enum(languages),
});

export type ClientCreateRequest = z.infer<typeof clientCreateRequestSchema>;

export const clientCreateResponseSchema = z.strictObject({
  id: z.string(),
  emailSent: z.boolean(),
});

export type ClientCreateResponse = z.infer<typeof clientCreateResponseSchema>;

/** `GET /api/clients/:clientId`, the same for the client's team and for the client. */
export const clientSummaryResponseSchema = z.strictObject({
  name: z.string(),
  state: z.enum(accountStates),
  team: z.array(teamMemberSchema),
});

export type ClientSummaryResponse = z.infer<typeof clientSummaryResponseSchema>;

/** `POST /api/clients/:clientId/invitation` and `POST /api/practitioners/:id/invitation`. */
export const invitationResendRequestSchema = z.strictObject({
  correctedEmail: z.string().optional(),
});

export type InvitationResendRequest = z.infer<typeof invitationResendRequestSchema>;

export const clientInvitationResendResponseSchema = z.strictObject({
  emailSent: z.boolean(),
});

export type ClientInvitationResendResponse = z.infer<typeof clientInvitationResendResponseSchema>;

/** `POST /api/clients/:clientId/team-members` and `POST /api/team-overview/:clientId/members`. */
export const teamMemberAddRequestSchema = z.strictObject({
  practitionerId: z.string(),
});

export type TeamMemberAddRequest = z.infer<typeof teamMemberAddRequestSchema>;

/** `GET /api/active-practitioners`. */
export const activePractitionerListResponseSchema = z.strictObject({
  practitioners: z.array(
    z.strictObject({
      id: z.string(),
      name: z.string(),
      roleLabel: z.enum(roleLabels),
    }),
  ),
});

export type ActivePractitionerListResponse = z.infer<typeof activePractitionerListResponseSchema>;

/** `GET /api/practitioners`. */
export const practitionerListResponseSchema = z.strictObject({
  practitioners: z.array(
    z.strictObject({
      id: z.string(),
      name: z.string(),
      roleLabel: z.enum(roleLabels),
      email: z.string(),
      state: z.enum(accountStates),
      isOwner: z.boolean(),
    }),
  ),
});

export type PractitionerListResponse = z.infer<typeof practitionerListResponseSchema>;

/** `POST /api/practitioners`. */
export const practitionerInviteRequestSchema = z.strictObject({
  name: z.string(),
  email: z.string(),
  roleLabel: z.enum(roleLabels),
  language: z.enum(languages),
});

export type PractitionerInviteRequest = z.infer<typeof practitionerInviteRequestSchema>;

export const practitionerInviteResponseSchema = z.strictObject({
  id: z.string(),
  emailSent: z.boolean(),
});

export type PractitionerInviteResponse = z.infer<typeof practitionerInviteResponseSchema>;

/** `POST /api/practitioners/:id/invitation`; its body is `invitationResendRequestSchema`. */
export const practitionerInvitationResendResponseSchema = z.strictObject({
  emailSent: z.boolean(),
});

export type PractitionerInvitationResendResponse = z.infer<
  typeof practitionerInvitationResendResponseSchema
>;

/** `GET /api/team-overview`: each client's name and treatment team, and nothing else. */
export const teamOverviewResponseSchema = z.strictObject({
  clients: z.array(
    z.strictObject({
      id: z.string(),
      name: z.string(),
      team: z.array(teamMemberSchema),
      noActiveMember: z.boolean(),
    }),
  ),
});

export type TeamOverviewResponse = z.infer<typeof teamOverviewResponseSchema>;
