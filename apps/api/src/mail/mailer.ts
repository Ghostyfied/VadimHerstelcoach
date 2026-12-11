import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Language } from '@herstelcoach/shared';
import nodemailer from 'nodemailer';
import type { MailConfig } from '../config.ts';
import { errorClass, errorCode, type Log } from '../log.ts';
import { buildEmail, type Email, type TemplateName } from './templates.ts';

export type EmailRequest = {
  readonly to: string;
  /** The recipient's name as a person typed it; it goes into the body and the `To` header only. */
  readonly toName: string;
  readonly template: TemplateName;
  readonly language: Language;
  readonly link: string;
};

/** Sends one email; answers whether it was handed on, and never throws for a failed delivery. */
export type Mailer = { send(request: EmailRequest): Promise<boolean> };

/** One line of the file outbox: the request and the email built from it. */
export type OutboxEmail = EmailRequest & Email;

export const OUTBOX_FILE = 'outbox.jsonl';

const TIMEOUT_MS = 10_000;

function emailFor(request: EmailRequest): Email {
  return buildEmail(request.template, request.language, {
    name: request.toName,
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

/** A mailer for development and tests that appends each email to `<dir>/outbox.jsonl`. */
export function fileMailer(dir: string, log: Log): Mailer {
  return {
    async send(request) {
      const line: OutboxEmail = { ...request, ...emailFor(request) };
      try {
        await mkdir(dir, { recursive: true });
        await appendFile(join(dir, OUTBOX_FILE), `${JSON.stringify(line)}\n`);
        return true;
      } catch (error) {
        logNotSent(log, request.template, error);
        return false;
      }
    },
  };
}

/** A mailer that sends a plain-text email through the SMTP server of the settings. */
export function smtpMailer(config: Extract<MailConfig, { transport: 'smtp' }>, log: Log): Mailer {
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
      const email = emailFor(request);
      try {
        await transport.sendMail({
          from: config.from,
          // Name and address apart, so that a typed name cannot add a recipient or a header.
          to: { name: request.toName, address: request.to },
          subject: email.subject,
          text: email.text,
        });
        return true;
      } catch (error) {
        logNotSent(log, request.template, error);
        return false;
      }
    },
  };
}
