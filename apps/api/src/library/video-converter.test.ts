import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { answersVersion } from './video-converter.ts';

// Programs the tests make to stand where ffmpeg is expected.
const programs = mkdtempSync(join(tmpdir(), 'video-converter-programs-'));

afterAll(() => {
  rmSync(programs, { recursive: true, force: true });
});

describe('answersVersion', () => {
  it('answers false within its limit when a process the program started still holds its output open', async () => {
    // Without exec, the shell starts sleep as a process of its own, which keeps the shell's output
    // open after the shell is killed.
    const program = join(programs, 'ffmpeg-holding-its-output');
    writeFileSync(program, '#!/bin/sh\nsleep 5\nexit 0\n', { mode: 0o755 });
    const limitMs = 200;

    const startedAt = performance.now();
    const answered = await answersVersion(program, 'ffmpeg', limitMs);
    const tookMs = performance.now() - startedAt;

    expect(answered).toBe(false);
    expect(tookMs).toBeGreaterThanOrEqual(limitMs - 20);
    expect(tookMs).toBeLessThan(limitMs + 1000);
  });
});
