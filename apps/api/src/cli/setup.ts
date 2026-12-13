import { languages } from '@herstelcoach/shared';
import {
  createOrganisationWithOwner,
  type OwnerInvitation,
  type SetupInput,
  sendOwnerInvitation,
} from '../accounts/host.service.ts';
import { systemClock } from '../clock.ts';
import { openHostContext } from '../db/host-context.ts';
import { createOwnerPool } from '../db/owner-pool.ts';
import { mailerFor } from '../mail/mailer.ts';
import {
  DONE,
  FAILED,
  failureLine,
  hostSettings,
  notSentLog,
  type Output,
  processOutput,
  readOptions,
  setupUsage,
  WRONG_CALL,
} from './command-io.ts';

type RoleLabel = SetupInput['owner']['roleLabel'];

const roleLabels: readonly RoleLabel[] = ['physio', 'strength_trainer', 'technique_analyst'];

function isRoleLabel(value: string | undefined): value is RoleLabel {
  return roleLabels.some((label) => label === value);
}

function isLanguage(value: string | undefined): value is SetupInput['owner']['language'] {
  return languages.some((language) => language === value);
}

/**
 * What a call of `setup` asks for: the organisation's name, and the owner — name, address, role
 * label and language — as typed, for the service to judge; undefined for a wrong call.
 */
export function parseSetupArguments(args: readonly string[]): SetupInput | undefined {
  const options = readOptions(args, ['org', 'name', 'email', 'role', 'language']);
  if (options === undefined) {
    return undefined;
  }
  const { org, name, email, role, language } = options;
  if (
    org === undefined ||
    name === undefined ||
    email === undefined ||
    !isRoleLabel(role) ||
    !isLanguage(language)
  ) {
    return undefined;
  }
  return {
    organisationName: org,
    owner: { email, name, role: 'practitioner', roleLabel: role, language },
  };
}

/**
 * The setup command: makes the first organisation and its owner in one host transaction, then
 * sends the owner an invitation. Prints one or two lines, never a link, a token or what was
 * typed, and answers the exit status: 0 only when the email was sent too.
 */
export async function runSetup(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  output: Output = processOutput,
): Promise<number> {
  const input = parseSetupArguments(args);
  if (input === undefined) {
    output.stderr(setupUsage);
    return WRONG_CALL;
  }
  const config = hostSettings(env, output);
  if (config === undefined) {
    return FAILED;
  }
  const ownerPool = createOwnerPool(config.migrationDatabaseUrl);
  let invitation: OwnerInvitation;
  try {
    invitation = await openHostContext(ownerPool, (ctx) =>
      createOrganisationWithOwner(ctx, input, systemClock),
    );
  } catch (error) {
    output.stderr(failureLine(error));
    return FAILED;
  } finally {
    await ownerPool.end();
  }
  const mail = notSentLog();
  const sent = await sendOwnerInvitation(
    { mailer: mailerFor(config.mail, mail.log), publicBaseUrl: config.publicBaseUrl },
    invitation,
  );
  if (!sent) {
    output.stdout('Created the organisation and its owner; the invitation is stored.');
    output.stderr(
      `Invitation email not sent${mail.reason()}: run owner-recovery to send a new invitation.`,
    );
    return FAILED;
  }
  output.stdout('Created the organisation and its owner, and sent the owner an invitation email.');
  return DONE;
}
