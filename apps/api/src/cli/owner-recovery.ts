import {
  clearOwnerAttempts,
  type OwnerRecovery,
  recoverOwner,
  sendOwnerInvitation,
} from '../accounts/host.service.ts';
import { systemClock } from '../clock.ts';
import { openHostContext } from '../db/host-context.ts';
import { createOwnerPool } from '../db/owner-pool.ts';
import { mailerFor } from '../mail/mailer.ts';
import {
  classAndCode,
  DONE,
  FAILED,
  failureLine,
  hostSettings,
  notSentLog,
  type Output,
  ownerRecoveryUsage,
  processOutput,
  readOptions,
  WRONG_CALL,
} from './command-io.ts';

/** What a call of `owner-recovery` asks for: a corrected address, or none; undefined for a wrong call. */
export function parseOwnerRecoveryArguments(
  args: readonly string[],
): { readonly correctedEmail?: string } | undefined {
  const options = readOptions(args, ['email']);
  if (options === undefined) {
    return undefined;
  }
  return options.email === undefined ? {} : { correctedEmail: options.email };
}

/**
 * The owner-recovery command: in one host transaction, a new invitation for an invited owner or
 * a reset of an active owner's second step; then, outside it, the email, or the clearing of the
 * owner's failed attempts through the owner pool. Prints one or two lines, never a link, a token
 * or what was typed, and answers the exit status: 0 only when everything was done.
 */
export async function runOwnerRecovery(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  output: Output = processOutput,
): Promise<number> {
  const asked = parseOwnerRecoveryArguments(args);
  if (asked === undefined) {
    output.stderr(ownerRecoveryUsage);
    return WRONG_CALL;
  }
  const config = hostSettings(env, output);
  if (config === undefined) {
    return FAILED;
  }
  const ownerPool = createOwnerPool(config.migrationDatabaseUrl);
  try {
    let recovery: OwnerRecovery;
    try {
      recovery = await openHostContext(ownerPool, (ctx) => recoverOwner(ctx, asked, systemClock));
    } catch (error) {
      output.stderr(failureLine(error));
      return FAILED;
    }
    if (recovery.done === 'invitation') {
      const mail = notSentLog();
      const sent = await sendOwnerInvitation(
        { mailer: mailerFor(config.mail, mail.log), publicBaseUrl: config.publicBaseUrl },
        recovery.invitation,
      );
      const made = recovery.corrected
        ? "Corrected the owner's email address and made a new invitation"
        : 'Made the owner a new invitation';
      if (!sent) {
        output.stdout(`${made}; the earlier link no longer works.`);
        output.stderr(
          `Invitation email not sent${mail.reason()}: run owner-recovery again to send a new invitation.`,
        );
        return FAILED;
      }
      output.stdout(`${made} and sent it by email; the earlier link no longer works.`);
      return DONE;
    }
    output.stdout(
      "Reset the owner's second step and ended their sessions. Their next sign-in sends a setup link by email; if none arrives, one was made in the last 5 minutes: sign in again after that.",
    );
    try {
      await clearOwnerAttempts(ownerPool, recovery.email, config.addressHashKey);
    } catch (error) {
      output.stderr(
        `Failed sign-in attempts not cleared (${classAndCode(error)}); the reset stands. They lapse within 15 minutes; run owner-recovery again only while the owner has not signed in since, as it resets the second step again.`,
      );
      return FAILED;
    }
    output.stdout("Cleared the failed sign-in attempts for the owner's address.");
    return DONE;
  } finally {
    await ownerPool.end();
  }
}
