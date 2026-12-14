import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { captureLog } from '../../test-support/log-capture.ts';
import { readOutbox } from '../../test-support/outbox.ts';
import { newToken } from '../access/tokens.ts';
import { fileMailer } from '../mail/mailer.ts';
import { buildEmail } from '../mail/templates.ts';
import { sendInvitationEmail } from './invitation-email.ts';

const publicBaseUrl = 'https://app.example.test';

describe('sendInvitationEmail', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'herstelcoach-invitation-email-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it.each([
    ['nl', 'Pien Praktijk', '7 dagen'],
    ['en', 'Pia Practice', '7 days'],
  ] as const)(
    'sends in %s the invitation template to the recipient, holding the name, the address and the link with the token after #, and nothing else',
    async (language, name, lifetime) => {
      const token = newToken();
      const link = `${publicBaseUrl}/invitation#${token}`;

      const sent = await sendInvitationEmail(
        { mailer: fileMailer(dir, captureLog().log), publicBaseUrl },
        { token, recipient: { email: 'pien@example.test', name, language } },
      );

      expect(sent).toBe(true);
      const emails = await readOutbox(dir);
      expect(emails).toEqual([
        {
          to: 'pien@example.test',
          toName: name,
          template: 'invitation',
          language,
          link,
          ...buildEmail('invitation', language, { name, link }),
        },
      ]);
      expect(emails[0]?.text).toContain(lifetime);
    },
  );

  it('takes no more of what it is handed than the token and the recipient', async () => {
    const token = newToken();
    const invited = {
      accountId: '7b0f1c1e-5a4b-4c1d-9e2f-3a4b5c6d7e8f',
      token,
      recipient: { email: 'pien@example.test', name: 'Pien Praktijk', language: 'nl' as const },
    };

    await sendInvitationEmail(
      { mailer: fileMailer(dir, captureLog().log), publicBaseUrl },
      invited,
    );

    const [email] = await readOutbox(dir);
    expect(JSON.stringify(email)).not.toContain(invited.accountId);
  });

  it('answers false, and writes nothing, when the mailer cannot send', async () => {
    const aFile = join(dir, 'a-file');
    await writeFile(aFile, '');
    const { log, entries } = captureLog();

    const sent = await sendInvitationEmail(
      { mailer: fileMailer(join(aFile, 'outbox'), log), publicBaseUrl },
      {
        token: newToken(),
        recipient: { email: 'pien@example.test', name: 'Pien Praktijk', language: 'nl' },
      },
    );

    expect(sent).toBe(false);
    expect(entries).toEqual([
      { event: 'email not sent', template: 'invitation', error: 'Error', code: 'ENOTDIR' },
    ]);
  });

  it('refuses what is not a token before anything is sent', async () => {
    expect(() =>
      sendInvitationEmail(
        { mailer: fileMailer(dir, captureLog().log), publicBaseUrl },
        {
          token: 'not-a-token',
          recipient: { email: 'pien@example.test', name: 'Pien Praktijk', language: 'nl' },
        },
      ),
    ).toThrow('Not a token.');
    expect(await readOutbox(dir)).toEqual([]);
  });
});
