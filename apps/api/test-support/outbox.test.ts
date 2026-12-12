import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileMailer } from '../src/mail/mailer.ts';
import { emptyOutbox, readOutbox } from './outbox.ts';

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'outbox-test-'));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

async function sendOne(dir: string): Promise<void> {
  const sent = await fileMailer(dir, () => {}).send({
    to: 'sam@example.test',
    toName: 'Sam Proef',
    template: 'invitation',
    language: 'nl',
    link: 'http://localhost:4173/invitation#token',
  });
  expect(sent).toBe(true);
}

describe('emptyOutbox', () => {
  it('removes the emails the file mailer wrote, and the mailer writes again afterwards', async () => {
    const outbox = join(folder, 'outbox');
    await sendOne(outbox);
    expect(await readOutbox(outbox)).toHaveLength(1);

    await emptyOutbox(outbox);

    expect(await readOutbox(outbox)).toEqual([]);
    await sendOne(outbox);
    expect(await readOutbox(outbox)).toHaveLength(1);
  });

  it('leaves the folder and anything else in it', async () => {
    const outbox = join(folder, 'outbox');
    await sendOne(outbox);

    await emptyOutbox(outbox);

    expect(await readdir(outbox)).toEqual([]);
    expect(await readdir(folder)).toEqual(['outbox']);
  });

  it('does not fail when the folder is not there yet', async () => {
    await expect(emptyOutbox(join(folder, 'not-made-yet'))).resolves.toBeUndefined();
  });
});
