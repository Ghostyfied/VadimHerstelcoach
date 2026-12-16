import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { languages } from '@herstelcoach/shared';
import { z } from 'zod';
import { OUTBOX_FILE, type OutboxEmail } from '../src/mail/mailer.ts';
import { templateNames } from '../src/mail/templates.ts';

const outboxEmailSchema = z.strictObject({
  to: z.string(),
  toName: z.string(),
  template: z.enum(templateNames),
  language: z.enum(languages),
  link: z.string(),
  subject: z.string(),
  text: z.string(),
});

/** The emails the file mailer wrote to `dir`, oldest first; none when it has written nothing. */
export async function readOutbox(dir: string): Promise<OutboxEmail[]> {
  let text: string;
  try {
    text = await readFile(join(dir, OUTBOX_FILE), 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  return text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => outboxEmailSchema.parse(JSON.parse(line)));
}

/** Removes the emails the file mailer wrote to `dir`; nothing to do when it has written none. */
export async function emptyOutbox(dir: string): Promise<void> {
  await rm(join(dir, OUTBOX_FILE), { force: true });
}
