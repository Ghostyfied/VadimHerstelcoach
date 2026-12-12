import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import nodemailer, { type SMTPTransportOptions } from 'nodemailer';
import addressparser from 'nodemailer/lib/addressparser';
import {
  SMTPServer,
  type SMTPServerAddress,
  type SMTPServerOptions,
  type SMTPServerSession,
} from 'smtp-server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureLog } from '../../test-support/log-capture.ts';
import { readOutbox } from '../../test-support/outbox.ts';
import type { MailConfig } from '../config.ts';
import { type EmailRequest, fileMailer, mailerFor, OUTBOX_FILE, smtpMailer } from './mailer.ts';
import { buildEmail } from './templates.ts';

const request: EmailRequest = {
  to: 'anna@example.test',
  toName: 'Anna de Vries',
  template: 'invitation',
  language: 'nl',
  link: 'https://app.example.test/invitation#a-token-of-the-test',
};

// Each would reach, or name, more than the one mailbox a link is meant for.
const addressesNotBare = [
  ['a second address after a comma', 'anna@example.test, other@example.test'],
  ['a second @', 'anna@example.test@other.example.test'],
  ['a line break and a command', 'anna@example.test\r\nRCPT TO:<other@example.test>'],
  ['a name and angle brackets', 'Anna <anna@example.test>'],
  ['no @', 'anna.example.test'],
  ['nothing', ''],
] as const;

describe('fileMailer', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'herstelcoach-outbox-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('appends one object per email to outbox.jsonl, which readOutbox reads back', async () => {
    const { log, entries } = captureLog();
    const mailer = fileMailer(dir, log);
    const second: EmailRequest = {
      to: 'bram@example.test',
      toName: 'Bram Jansen',
      template: 'password-reset',
      language: 'en',
      link: 'https://app.example.test/reset-password#another-token',
    };

    expect(await mailer.send(request)).toBe(true);
    expect(await mailer.send(second)).toBe(true);

    expect(await readdir(dir)).toEqual(['outbox.jsonl']);
    const lines = (await readFile(join(dir, 'outbox.jsonl'), 'utf8')).split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toBe('');
    expect(await readOutbox(dir)).toEqual([
      {
        ...request,
        ...buildEmail('invitation', 'nl', { name: request.toName, link: request.link }),
      },
      {
        ...second,
        ...buildEmail('password-reset', 'en', { name: second.toName, link: second.link }),
      },
    ]);
    expect(entries).toEqual([]);
  });

  it('keeps an email with a line break in the name on one line', async () => {
    const mailer = fileMailer(dir, captureLog().log);
    const typed = { ...request, toName: 'Eve\r\nSecond line' };

    expect(await mailer.send(typed)).toBe(true);

    const text = await readFile(join(dir, 'outbox.jsonl'), 'utf8');
    expect(text.split('\n')).toHaveLength(2);
    expect((await readOutbox(dir))[0]?.toName).toBe('Eve\r\nSecond line');
  });

  it('makes the folder when it is absent', async () => {
    const nested = join(dir, 'not', 'yet');

    expect(await fileMailer(nested, captureLog().log).send(request)).toBe(true);

    expect(await readOutbox(nested)).toHaveLength(1);
  });

  it('makes the folder and the file for the user alone', async () => {
    const nested = join(dir, 'outbox');

    expect(await fileMailer(nested, captureLog().log).send(request)).toBe(true);

    expect((await stat(nested)).mode & 0o077).toBe(0);
    expect((await stat(join(nested, OUTBOX_FILE))).mode & 0o077).toBe(0);
  });

  it('puts the address where a name shows nothing', async () => {
    const mailer = fileMailer(dir, captureLog().log);

    expect(await mailer.send({ ...request, toName: ' \r\n\u202e ' })).toBe(true);

    expect((await readOutbox(dir))[0]?.text).toBe(
      buildEmail('invitation', 'nl', { name: request.to, link: request.link }).text,
    );
  });

  it.each(addressesNotBare)('writes nothing for an address with %s', async (_case, to) => {
    const { log, entries } = captureLog();

    expect(await fileMailer(dir, log).send({ ...request, to })).toBe(false);

    expect(await readOutbox(dir)).toEqual([]);
    expect(entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'AddressRefusedError' },
    ]);
  });

  it('answers false, without throwing, for a template that does not exist', async () => {
    const { log, entries } = captureLog();
    const forged = { ...request, template: 'not-a-template' } as unknown as EmailRequest;

    expect(await fileMailer(dir, log).send(forged)).toBe(false);

    expect(await readOutbox(dir)).toEqual([]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ event: 'email not sent', template: 'not-a-template' });
    expect(JSON.stringify(entries)).not.toMatch(/anna|vries|example\.test|token/i);
  });

  it('answers false, and logs no address, name or link, when it cannot write', async () => {
    const { log, entries } = captureLog();
    const blocked = join(dir, 'a-file');
    await writeFile(blocked, '');

    expect(await fileMailer(blocked, log).send(request)).toBe(false);

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ event: 'email not sent', template: 'invitation' });
    expect(JSON.stringify(entries)).not.toMatch(/anna|vries|example\.test|token/i);
  });
});

describe('readOutbox', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'herstelcoach-outbox-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const line = {
    ...request,
    ...buildEmail('invitation', 'nl', { name: request.toName, link: request.link }),
  };

  it('gives an empty list when nothing has been sent', async () => {
    expect(await readOutbox(dir)).toEqual([]);
    expect(await readOutbox(join(dir, 'absent'))).toEqual([]);
  });

  it('gives an empty list for an empty file', async () => {
    await writeFile(join(dir, OUTBOX_FILE), '');

    expect(await readOutbox(dir)).toEqual([]);
  });

  it.each([
    ['is not JSON', 'not json'],
    ['is cut off', JSON.stringify(line).slice(0, -10)],
    ['holds a field the mailer does not write', JSON.stringify({ ...line, extra: 'x' })],
    ['names a template that does not exist', JSON.stringify({ ...line, template: 'other' })],
    ['lacks the link', JSON.stringify({ ...line, link: undefined })],
  ])('fails for a line that %s, also after a good one', async (_case, bad) => {
    await writeFile(join(dir, OUTBOX_FILE), `${JSON.stringify(line)}\n${bad}\n`);

    await expect(readOutbox(dir)).rejects.toThrow();
  });

  it('fails when the outbox cannot be read for another reason than its absence', async () => {
    const aFile = join(dir, 'a-file');
    await writeFile(aFile, '');

    await expect(readOutbox(aFile)).rejects.toMatchObject({ code: 'ENOTDIR' });
  });
});

type Received = {
  readonly from: string | undefined;
  readonly recipients: readonly string[];
  readonly raw: string;
  readonly user: unknown;
};

type TestSmtpServer = {
  readonly port: number;
  readonly received: Received[];
  /** How many senders the server was told, delivered or not. */
  readonly mailFromCount: () => number;
  readonly close: () => Promise<void>;
};

/** An SMTP server on 127.0.0.1 at a port the system picks; it keeps every message it receives. */
async function startSmtpServer(options: SMTPServerOptions): Promise<TestSmtpServer> {
  const received: Received[] = [];
  let mailFromCount = 0;
  const server = new SMTPServer({
    logger: false,
    authOptional: true,
    onMailFrom(_address: SMTPServerAddress, _session: SMTPServerSession, callback) {
      mailFromCount += 1;
      callback();
    },
    onData(stream, session, callback) {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => {
        received.push({
          from: session.envelope.mailFrom === false ? undefined : session.envelope.mailFrom.address,
          recipients: session.envelope.rcptTo.map((recipient) => recipient.address),
          raw: Buffer.concat(chunks).toString('utf8'),
          user: session.user,
        });
        callback();
      });
    },
    ...options,
  });
  // A connection the client gives up on can make the server emit an error; the test reads the
  // client's answer instead.
  server.on('error', () => {});
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The test SMTP server has no port');
  }
  return {
    port: address.port,
    received,
    mailFromCount: () => mailFromCount,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(resolve);
      }),
  };
}

/** A port on 127.0.0.1 that nothing listens on: the system gave it out, and it was closed. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  if (address === null || typeof address === 'string') {
    throw new Error('No port was given out');
  }
  return address.port;
}

type SmtpConfig = Extract<MailConfig, { transport: 'smtp' }>;

function development(port: number): SmtpConfig {
  return {
    transport: 'smtp',
    host: '127.0.0.1',
    port,
    secure: false,
    requireTls: false,
    from: 'herstelcoach@localhost',
  };
}

/** The headers of a raw message, unfolded, as name (lower case) and value. */
function headersOf(raw: string): { name: string; value: string }[] {
  const head = raw.slice(0, raw.indexOf('\r\n\r\n'));
  return head
    .replace(/\r\n[ \t]+/g, ' ')
    .split('\r\n')
    .map((line) => {
      const colon = line.indexOf(':');
      return { name: line.slice(0, colon).toLowerCase(), value: line.slice(colon + 1).trim() };
    });
}

function bodyOf(raw: string): string {
  const headers = headersOf(raw);
  const encoding = headers.find((header) => header.name === 'content-transfer-encoding')?.value;
  const body = raw.slice(raw.indexOf('\r\n\r\n') + 4);
  if (encoding === 'quoted-printable') {
    const unfolded = body.replace(/=\r\n/g, '');
    const bytes: number[] = [];
    for (let index = 0; index < unfolded.length; index += 1) {
      if (unfolded[index] === '=') {
        bytes.push(Number.parseInt(unfolded.slice(index + 1, index + 3), 16));
        index += 2;
      } else {
        bytes.push(unfolded.charCodeAt(index));
      }
    }
    return Buffer.from(bytes).toString('utf8');
  }
  if (encoding === 'base64') {
    return Buffer.from(body.replace(/\s/g, ''), 'base64').toString('utf8');
  }
  return body;
}

// The header lines nodemailer writes for a plain-text message with a sender, one recipient and a
// subject: anything beyond them came from a value the mailer was given.
const expectedHeaders = [
  'content-transfer-encoding',
  'content-type',
  'date',
  'from',
  'message-id',
  'mime-version',
  'subject',
  'to',
];

/** The message of the error nodemailer itself fails with when it sends `request` with `options`. */
async function libraryFailure(options: SMTPTransportOptions): Promise<string> {
  const transport = nodemailer.createTransport(options);
  try {
    await transport.sendMail({
      from: 'herstelcoach@localhost',
      to: request.to,
      subject: 's',
      text: 't',
    });
  } catch (error) {
    return String(error);
  }
  throw new Error('The library delivered the message');
}

// The codes these tests expect in a log line are nodemailer's own (https://nodemailer.com/errors):
// ESOCKET for a connection that cannot be made — nothing listening, as in the research findings
// of the phase's spec, or a certificate that cannot be verified — ETLS for a STARTTLS the server
// does not give, EENVELOPE for a refused recipient and EABORT for a send that was aborted. Each
// was observed against nodemailer 10.6.4 and an in-process smtp-server 3.21.11.
describe('smtpMailer', () => {
  const servers: TestSmtpServer[] = [];

  async function server(options: SMTPServerOptions): Promise<TestSmtpServer> {
    const started = await startSmtpServer(options);
    servers.push(started);
    return started;
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(servers.splice(0).map((started) => started.close()));
  });

  it('hands nodemailer the settings, 10-second timeouts, and nothing else', () => {
    const createTransport = vi.spyOn(nodemailer, 'createTransport');
    const config: SmtpConfig = {
      transport: 'smtp',
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      requireTls: true,
      from: 'herstelcoach@example.test',
      auth: { user: 'mailer', password: 'a-mail-password' },
    };

    smtpMailer(config, captureLog().log);

    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(createTransport.mock.calls[0]?.[0]).toEqual({
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: 'mailer', pass: 'a-mail-password' },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 10_000,
    });
  });

  it('hands nodemailer a connection that starts with TLS when the settings say secure', () => {
    const createTransport = vi.spyOn(nodemailer, 'createTransport');

    smtpMailer({ ...development(465), secure: true }, captureLog().log);

    expect(createTransport.mock.calls[0]?.[0]).toEqual({
      host: '127.0.0.1',
      port: 465,
      secure: true,
      requireTLS: false,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 10_000,
    });
  });

  it('delivers a single-part plain-text message to a plain server in development', async () => {
    const smtp = await server({ disabledCommands: ['STARTTLS', 'AUTH'] });
    const { log, entries } = captureLog();

    expect(await smtpMailer(development(smtp.port), log).send(request)).toBe(true);

    expect(smtp.received).toHaveLength(1);
    const message = smtp.received[0];
    expect(message?.from).toBe('herstelcoach@localhost');
    expect(message?.recipients).toEqual(['anna@example.test']);
    const raw = message?.raw ?? '';
    const headers = headersOf(raw);
    expect(headers.map((header) => header.name).sort()).toEqual(expectedHeaders);
    expect(headers.find((header) => header.name === 'content-type')?.value).toBe(
      'text/plain; charset=utf-8',
    );
    expect(raw).not.toMatch(/multipart|text\/html|attachment/i);
    const email = buildEmail('invitation', 'nl', { name: request.toName, link: request.link });
    expect(bodyOf(raw)).toBe(`${email.text.replaceAll('\n', '\r\n')}`);
    expect(entries).toEqual([]);
  });

  it('logs in with the user and password of the settings', async () => {
    const logins: { username: string | undefined; password: string | null | undefined }[] = [];
    const smtp = await server({
      disabledCommands: ['STARTTLS'],
      authOptional: false,
      allowInsecureAuth: true,
      onAuth(auth, _session, callback) {
        logins.push({ username: auth.username, password: auth.password });
        callback(null, { user: auth.username });
      },
    });
    const config: SmtpConfig = {
      ...development(smtp.port),
      auth: { user: 'mailer', password: 'a-mail-password' },
    };

    expect(await smtpMailer(config, captureLog().log).send(request)).toBe(true);

    expect(logins).toEqual([{ username: 'mailer', password: 'a-mail-password' }]);
    expect(smtp.received.map((message) => message.user)).toEqual(['mailer']);
  });

  it.each([
    ['a line break and a header', 'Eve\r\nBcc: other@example.test'],
    ['a bare line feed and a header', 'Eve\nCc: other@example.test'],
    ['a comma', 'Doe, Jane'],
    ['quotes', 'Jane "the" Doe'],
    ['an address of its own', 'Jane <other@example.test>'],
    ['all of them', '"x", Jane <other@example.test>,\r\nTo: other@example.test'],
  ])('keeps a name with %s inside the one recipient', async (_case, toName) => {
    const smtp = await server({ disabledCommands: ['STARTTLS', 'AUTH'] });

    expect(
      await smtpMailer(development(smtp.port), captureLog().log).send({ ...request, toName }),
    ).toBe(true);

    const message = smtp.received[0];
    expect(message?.recipients).toEqual(['anna@example.test']);
    const headers = headersOf(message?.raw ?? '');
    expect(headers.map((header) => header.name).sort()).toEqual(expectedHeaders);
    const to = headers.find((header) => header.name === 'to')?.value ?? '';
    expect(addressparser(to, { flatten: true }).map((entry) => entry.address)).toEqual([
      'anna@example.test',
    ]);
    const subject = headers.find((header) => header.name === 'subject')?.value;
    expect(subject).toBe(buildEmail('invitation', 'nl', { name: '', link: '' }).subject);
  });

  it('keeps a name that tries to end the message and start another inside the one body', async () => {
    const smtp = await server({ disabledCommands: ['STARTTLS', 'AUTH'] });
    const toName =
      'Eve\r\n.\r\nMAIL FROM:<a@example.test>\r\nRCPT TO:<other@example.test>\r\nDATA\r\nx';

    expect(
      await smtpMailer(development(smtp.port), captureLog().log).send({ ...request, toName }),
    ).toBe(true);

    expect(smtp.mailFromCount()).toBe(1);
    expect(smtp.received).toHaveLength(1);
    expect(smtp.received[0]?.recipients).toEqual(['anna@example.test']);
    const email = buildEmail('invitation', 'nl', {
      name: 'Eve . MAIL FROM:<a@example.test> RCPT TO:<other@example.test> DATA x',
      link: request.link,
    });
    expect(bodyOf(smtp.received[0]?.raw ?? '')).toBe(email.text.replaceAll('\n', '\r\n'));
  });

  it('delivers a body whose lines begin with a dot as it was built', async () => {
    const smtp = await server({ disabledCommands: ['STARTTLS', 'AUTH'] });
    const link = 'https://app.example.test/invitation#.';

    expect(
      await smtpMailer(development(smtp.port), captureLog().log).send({
        ...request,
        toName: '.',
        link,
      }),
    ).toBe(true);

    expect(smtp.received).toHaveLength(1);
    const email = buildEmail('invitation', 'nl', { name: '.', link });
    expect(bodyOf(smtp.received[0]?.raw ?? '')).toBe(email.text.replaceAll('\n', '\r\n'));
  });

  it.each(addressesNotBare)('sends nothing to an address with %s', async (_case, to) => {
    const smtp = await server({ disabledCommands: ['STARTTLS', 'AUTH'] });
    const { log, entries } = captureLog();

    expect(await smtpMailer(development(smtp.port), log).send({ ...request, to })).toBe(false);

    expect(smtp.mailFromCount()).toBe(0);
    expect(smtp.received).toEqual([]);
    expect(entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'AddressRefusedError' },
    ]);
  });

  it('gives up on a server that never answers the message, at its deadline', async () => {
    const smtp = await server({
      disabledCommands: ['STARTTLS', 'AUTH'],
      onData(stream) {
        // Takes the message and never says so.
        stream.resume();
      },
    });
    const { log, entries } = captureLog();
    const started = performance.now();

    expect(await smtpMailer(development(smtp.port), log, { deadlineMs: 300 }).send(request)).toBe(
      false,
    );

    // Well under the 10 seconds after which the silent connection would have ended by itself.
    expect(performance.now() - started).toBeLessThan(5000);
    expect(entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'Error', code: 'EABORT' },
    ]);
  });

  it('refuses, in the production shape, a server that offers no STARTTLS', async () => {
    const smtp = await server({ disabledCommands: ['STARTTLS', 'AUTH'] });
    const { log, entries } = captureLog();
    const production = { ...development(smtp.port), requireTls: true };

    expect(await smtpMailer(production, log).send(request)).toBe(false);

    expect(smtp.mailFromCount()).toBe(0);
    expect(smtp.received).toEqual([]);
    expect(entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'Error', code: 'ETLS' },
    ]);
  });

  // smtp-server makes a certificate of its own that no client can verify. The mailer logs only a
  // code for it, the same as for a server that is not there, so each case also asks the library
  // itself, with the same options, what it refuses: the certificate.
  it.each<[string, SMTPServerOptions, Partial<SmtpConfig>, SMTPTransportOptions]>([
    [
      'a STARTTLS certificate, in the production shape',
      { disabledCommands: ['AUTH'] },
      { requireTls: true },
      { secure: false, requireTLS: true },
    ],
    [
      'the certificate of a server that starts with TLS, when the settings say secure',
      { secure: true, disabledCommands: ['AUTH'] },
      { secure: true },
      { secure: true },
    ],
  ])('refuses %s, when it cannot verify it', async (_case, serverOptions, settings, direct) => {
    const smtp = await server(serverOptions);
    const { log, entries } = captureLog();

    expect(await smtpMailer({ ...development(smtp.port), ...settings }, log).send(request)).toBe(
      false,
    );

    expect(smtp.mailFromCount()).toBe(0);
    expect(smtp.received).toEqual([]);
    expect(entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'Error', code: 'ESOCKET' },
    ]);
    expect(await libraryFailure({ host: '127.0.0.1', port: smtp.port, ...direct })).toMatch(
      /certificate/i,
    );
  });

  it('answers false, and logs the class and code, when nothing listens', async () => {
    const { log, entries } = captureLog();

    expect(await smtpMailer(development(await closedPort()), log).send(request)).toBe(false);

    expect(entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'Error', code: 'ESOCKET' },
    ]);
  });

  it('answers false and logs no address, name, link, password or host, when the server’s refusal repeats them', async () => {
    // The reply is made up for this test: a server may put anything in a refusal, and nodemailer
    // puts the reply in its error's message.
    const smtp = await server({
      disabledCommands: ['STARTTLS'],
      allowInsecureAuth: true,
      onAuth(auth, _session, callback) {
        callback(null, { user: auth.username });
      },
      onRcptTo(address, _session, callback) {
        callback(new Error(`No mailbox for ${address.address} at 127.0.0.1`));
      },
    });
    const auth = { user: 'mailer', password: 'a-mail-password' };
    const { log, entries } = captureLog();

    expect(await smtpMailer({ ...development(smtp.port), auth }, log).send(request)).toBe(false);

    expect(entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'Error', code: 'EENVELOPE' },
    ]);
    const line = JSON.stringify(entries);
    for (const part of [
      'anna',
      'example.test',
      'Vries',
      'a-token-of-the-test',
      'invitation#',
      'a-mail-password',
      'mailer',
      '127.0.0.1',
    ]) {
      expect(line).not.toContain(part);
    }
    // What the log line left out was there to leave out: the library's own message holds it.
    const failure = await libraryFailure({
      host: '127.0.0.1',
      port: smtp.port,
      secure: false,
      auth: { user: auth.user, pass: auth.password },
    });
    expect(failure).toContain('anna@example.test');
    expect(failure).toContain('127.0.0.1');
  });
});

describe('mailerFor, the choice the server and the host commands share', () => {
  let dir: string;
  let smtp: TestSmtpServer | undefined;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'herstelcoach-outbox-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    await smtp?.close();
    smtp = undefined;
  });

  it('writes to the outbox the file settings name, and nothing to an SMTP server', async () => {
    const { log, entries } = captureLog();

    expect(await mailerFor({ transport: 'file', outbox: dir }, log).send(request)).toBe(true);

    expect(await readOutbox(dir)).toEqual([
      {
        ...request,
        ...buildEmail('invitation', 'nl', { name: request.toName, link: request.link }),
      },
    ]);
    expect(entries).toEqual([]);
  });

  it('sends through the SMTP server the settings name, and writes no outbox', async () => {
    smtp = await startSmtpServer({ disabledCommands: ['STARTTLS', 'AUTH'] });
    const { log, entries } = captureLog();

    expect(await mailerFor(development(smtp.port), log).send(request)).toBe(true);

    expect(smtp.received.map((message) => message.recipients)).toEqual([[request.to]]);
    expect(await readdir(dir)).toEqual([]);
    expect(entries).toEqual([]);
  });

  it('hands the mailer the log it is given, which hears a failed send', async () => {
    const { log, entries } = captureLog();

    const sent = await mailerFor(development(await closedPort()), log).send(request);

    expect(sent).toBe(false);
    expect(entries).toEqual([
      expect.objectContaining({ event: 'email not sent', template: 'invitation' }),
    ]);
  });
});
