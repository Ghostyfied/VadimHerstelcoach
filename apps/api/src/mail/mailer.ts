import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Language } from '@herstelcoach/shared';
import nodemailer from 'nodemailer';
import { bareAddressSchema, type MailConfig } from '../config.ts';
import { errorClass, errorCode, type Log } from '../log.ts';
import { buildEmail, type Email, oneLine, type TemplateName } from './templates.ts';

export type EmailRequest = {
  readonly to: string;
  /** The recipient's name as a person typed it; it goes into the body and the `To` header only. */
  readonly toName: string;
  readonly template: TemplateName;
  readonly language: Language;
  readonly link: string;
};

/** Sends one email; answers whether it was handed on, and never throws. */
export type Mailer = { send(request: EmailRequest): Promise<boolean> };

/** One line of the file outbox: the request and the email built from it. */
export type OutboxEmail = EmailRequest & Email;

export const OUTBOX_FILE = 'outbox.jsonl';

const TIMEOUT_MS = 10_000;
// The timeouts above each bound one wait; this bounds a whole send, so that a server answering a
// little at a time cannot hold one for ever.
const DEADLINE_MS = 30_000;

class AddressRefusedError extends Error {}

/**
 * The email for `request`. Throws when the recipient is not one bare address: a link is sent
 * only to an address of that shape. A name with nothing to show gives way to the address.
 */
function emailFor(request: EmailRequest): Email {
  if (!bareAddressSchema.safeParse(request.to).success) {
    throw new AddressRefusedError('The recipient is not one bare address.');
  }
  return buildEmail(request.template, request.language, {
    name: oneLine(request.toName) || request.to,
    link: request.link,
  });
}

/** The class and short code of a failed send; never its message, which can hold the address. */
function logNotSent(log: Log, template: TemplateName, error: unknown): void {
  const code = errorCode(error);
  log({
    event: 'email not sent',
    template,
    error: errorClass(error),
    ...(code === undefined ? {} : { code }),
  });
}

/**
 * A mailer for development and tests that appends each email to `<dir>/outbox.jsonl`. The file
 * holds links that work, so the folder and the file it makes are the user's alone.
 */
export function fileMailer(dir: string, log: Log): Mailer {
  return {
    async send(request) {
      try {
        const line: OutboxEmail = { ...request, ...emailFor(request) };
        await mkdir(dir, { recursive: true, mode: 0o700 });
        await appendFile(join(dir, OUTBOX_FILE), `${JSON.stringify(line)}\n`, { mode: 0o600 });
        return true;
      } catch (error) {
        logNotSent(log, request.template, error);
        return false;
      }
    },
  };
}

/** A mailer that sends a plain-text email through the SMTP server of the settings. */
export function smtpMailer(
  config: Extract<MailConfig, { transport: 'smtp' }>,
  log: Log,
  { deadlineMs = DEADLINE_MS }: { readonly deadlineMs?: number } = {},
): Mailer {
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: config.requireTls,
    ...(config.auth === undefined
      ? {}
      : { auth: { user: config.auth.user, pass: config.auth.password } }),
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  });
  return {
    async send(request) {
      try {
        const email = emailFor(request);
        await transport.sendMail({
          from: config.from,
          // Name and address apart, so that a typed name cannot add a recipient or a header.
          to: { name: request.toName, address: request.to },
          subject: email.subject,
          text: email.text,
          signal: AbortSignal.timeout(deadlineMs),
        });
        return true;
      } catch (error) {
        logNotSent(log, request.template, error);
        return false;
      }
    },
  };
}

/**
 * The mailer the settings choose: the SMTP server they name, or the file outbox. The server and
 * the host commands both make theirs here, so that the two cannot choose differently.
 */
export function mailerFor(mail: MailConfig, log: Log): Mailer {
  return mail.transport === 'smtp' ? smtpMailer(mail, log) : fileMailer(mail.outbox, log);
}
