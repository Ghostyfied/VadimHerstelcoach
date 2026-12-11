import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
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
import { type EmailRequest, fileMailer, smtpMailer } from './mailer.ts';
import { buildEmail } from './templates.ts';

const request: EmailRequest = {
  to: 'anna@example.test',
  toName: 'Anna de Vries',
  template: 'invitation',
  language: 'nl',
  link: 'https://app.example.test/invitation#a-token-of-the-test',
};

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
  it('gives an empty list when nothing has been sent', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'herstelcoach-outbox-'));
    try {
      expect(await readOutbox(dir)).toEqual([]);
      expect(await readOutbox(join(dir, 'absent'))).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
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
    ...options,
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

  it('refuses, in the production shape, a STARTTLS certificate it cannot verify', async () => {
    const smtp = await server({ disabledCommands: ['AUTH'] });
    const { log, entries } = captureLog();
    const production = { ...development(smtp.port), requireTls: true };

    expect(await smtpMailer(production, log).send(request)).toBe(false);

    expect(smtp.mailFromCount()).toBe(0);
    expect(smtp.received).toEqual([]);
    expect(entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'Error', code: 'ESOCKET' },
    ]);
  });

  it('refuses a TLS server whose certificate it cannot verify when the settings say secure', async () => {
    const smtp = await server({ secure: true, disabledCommands: ['AUTH'] });
    const { log, entries } = captureLog();

    expect(await smtpMailer({ ...development(smtp.port), secure: true }, log).send(request)).toBe(
      false,
    );

    expect(smtp.mailFromCount()).toBe(0);
    expect(smtp.received).toEqual([]);
    expect(entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'Error', code: 'ESOCKET' },
    ]);
  });

  // The two refusals above log only a code; these show, through the library itself, that what it
  // refuses there is the certificate.
  it.each<[string, SMTPServerOptions, SMTPTransportOptions]>([
    ['STARTTLS', { disabledCommands: ['AUTH'] }, { secure: false, requireTLS: true }],
    ['TLS from the start', { secure: true, disabledCommands: ['AUTH'] }, { secure: true }],
  ])(
    'the library refuses the test server’s own certificate over %s',
    async (_case, serverOptions, clientOptions) => {
      const smtp = await server(serverOptions);

      const failure = await libraryFailure({
        host: '127.0.0.1',
        port: smtp.port,
        ...clientOptions,
      });

      expect(failure).toMatch(/certificate/i);
    },
  );

  it('answers false, and logs the class and code, when nothing listens', async () => {
    const { log, entries } = captureLog();

    expect(await smtpMailer(development(await closedPort()), log).send(request)).toBe(false);

    expect(entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'Error', code: 'ESOCKET' },
    ]);
  });

  describe('when the server refuses the recipient with a reply that repeats it', () => {
    async function refusingServer(): Promise<TestSmtpServer> {
      return server({
        disabledCommands: ['STARTTLS'],
        allowInsecureAuth: true,
        onAuth(auth, _session, callback) {
          callback(null, { user: auth.username });
        },
        onRcptTo(address, _session, callback) {
          callback(new Error(`No mailbox for ${address.address} at 127.0.0.1`));
        },
      });
    }

    const config = (port: number): SmtpConfig => ({
      ...development(port),
      auth: { user: 'mailer', password: 'a-mail-password' },
    });

    it("finds the address and the host in the library's own error message", async () => {
      const smtp = await refusingServer();

      const failure = await libraryFailure({
        host: '127.0.0.1',
        port: smtp.port,
        secure: false,
        auth: { user: 'mailer', pass: 'a-mail-password' },
      });

      expect(failure).toContain('anna@example.test');
      expect(failure).toContain('127.0.0.1');
    });

    it('answers false and logs no address, name, link, password or host', async () => {
      const smtp = await refusingServer();
      const { log, entries } = captureLog();

      expect(await smtpMailer(config(smtp.port), log).send(request)).toBe(false);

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
    });
  });
});
