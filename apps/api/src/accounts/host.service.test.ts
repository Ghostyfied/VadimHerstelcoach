import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { captureLog } from '../../test-support/log-capture.ts';
import { readOutbox } from '../../test-support/outbox.ts';
import { newToken } from '../access/tokens.ts';
import type { HostContext } from '../db/host-context.ts';
import {
  type AppError,
  ConflictError,
  EmailUnavailableError,
  InvalidInputError,
  NotFoundError,
} from '../errors.ts';
import { fileMailer } from '../mail/mailer.ts';
import { buildEmail } from '../mail/templates.ts';
import {
  createOrganisationWithOwner,
  type HostRefusal,
  hostRefusalOf,
  recoverOwner,
  type SetupInput,
  sendOwnerInvitation,
} from './host.service.ts';
import { addressRefused, nameRefused } from './invitations.service.ts';

const clock = { now: () => new Date('2026-12-12T09:00:00.000Z') };

const setup: SetupInput = {
  organisationName: 'Praktijk Een',
  owner: {
    email: 'owner@example.test',
    name: 'Olga Eigenaar',
    role: 'practitioner',
    roleLabel: 'physio',
    language: 'nl',
  },
};

/** An object with a `tx` that fails the test when it is read: the refusal must come first. */
function pretender(): HostContext {
  return {
    get tx(): never {
      throw new Error('The transaction was reached.');
    },
  } as unknown as HostContext;
}

describe('the host services, given what is not a host context', () => {
  it('createOrganisationWithOwner refuses it before any statement', async () => {
    await expect(createOrganisationWithOwner(pretender(), setup, clock)).rejects.toThrow(
      'The host services run only under a host context.',
    );
  });

  it('recoverOwner refuses it before any statement', async () => {
    await expect(recoverOwner(pretender(), {}, clock)).rejects.toThrow(
      'The host services run only under a host context.',
    );
  });
});

describe('host.service.ts, read as text', () => {
  const text = readFileSync(join(import.meta.dirname, 'host.service.ts'), 'utf8');

  it('makes the owner through createInvitedOwner, and writes no account itself', () => {
    expect(text).toMatch(/\bcreateInvitedOwner\(/);
    for (const other of ['insertInvitedAccount', 'createInvitedAccount', '.insert(', 'accounts)']) {
      expect(text).not.toContain(other);
    }
  });
});

describe('hostRefusalOf', () => {
  // Each refusal the two commands must say in their own words, made as the services make it.
  const cases: readonly (readonly [HostRefusal, AppError])[] = [
    ['organisation-exists', new ConflictError('An organisation already exists.')],
    ['no-organisation', new ConflictError('No organisation exists.')],
    ['several-organisations', new ConflictError('More than one organisation exists.')],
    ['owner-not-recoverable', new ConflictError('The owner is neither invited nor active.')],
    [
      'active-owner-address',
      new ConflictError("An active owner's address is not corrected by a recovery."),
    ],
    ['address-refused', new InvalidInputError(addressRefused)],
    ['name-refused', new InvalidInputError(nameRefused)],
    ['address-unavailable', new EmailUnavailableError('The address is not available.')],
  ];

  it.each(cases)('names %s', (refusal, error) => {
    expect(hostRefusalOf(error)).toBe(refusal);
  });

  it.each([
    [
      'a conflict with another text',
      new ConflictError('Only an invited account is sent a new invitation.'),
    ],
    ['an invalid input with another text', new InvalidInputError('Something else.')],
    ['another class with a known text', new NotFoundError('No organisation exists.')],
    ['a plain error with a known text', new Error('An organisation already exists.')],
    ['a value that is no error', 'An organisation already exists.'],
  ])('names nothing for %s', (_what, error) => {
    expect(hostRefusalOf(error)).toBeUndefined();
  });
});

describe('sendOwnerInvitation', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'herstelcoach-host-outbox-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it.each([
    ['nl', 'Olga Eigenaar', '7 dagen'],
    ['en', 'Olga Owner', '7 days'],
  ] as const)(
    'sends in %s the invitation template, holding the name, the address and the link with the token after #, and nothing else',
    async (language, toName, lifetime) => {
      const token = newToken();
      const link = `https://app.example.test/invitation#${token}`;

      const sent = await sendOwnerInvitation(
        { mailer: fileMailer(dir, captureLog().log), publicBaseUrl: 'https://app.example.test' },
        { to: 'olga@example.test', toName, language, token },
      );

      expect(sent).toBe(true);
      const emails = await readOutbox(dir);
      expect(emails).toEqual([
        {
          to: 'olga@example.test',
          toName,
          template: 'invitation',
          language,
          link,
          ...buildEmail('invitation', language, { name: toName, link }),
        },
      ]);
      expect(emails[0]?.text).toContain(lifetime);
    },
  );

  it('answers false, and writes nothing, when the mailer cannot send', async () => {
    const aFile = join(dir, 'a-file');
    await writeFile(aFile, '');
    const { log, entries } = captureLog();

    const sent = await sendOwnerInvitation(
      { mailer: fileMailer(join(aFile, 'outbox'), log), publicBaseUrl: 'https://app.example.test' },
      { to: 'olga@example.test', toName: 'Olga Eigenaar', language: 'nl', token: newToken() },
    );

    expect(sent).toBe(false);
    expect(entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'Error', code: 'ENOTDIR' },
    ]);
  });
});
