// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repositoryRoot = join(import.meta.dirname, '..', '..');
const probeDirectory = join(repositoryRoot, 'apps/web/src');
const timeout = 30_000;

function lint() {
  const result = spawnSync('pnpm', ['lint'], { cwd: repositoryRoot, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

// A probe older than this test's time limit was left by a run that was stopped.
function removeLeftProbes() {
  for (const name of readdirSync(probeDirectory)) {
    const path = join(probeDirectory, name);
    if (/^lint-probe-.*\.tsx$/.test(name) && Date.now() - statSync(path).mtimeMs > timeout) {
      rmSync(path, { force: true });
    }
  }
}

describe('pnpm lint', () => {
  it('fails on text written between tags in a file under apps/web, and not once it is gone', {
    timeout,
  }, () => {
    removeLeftProbes();
    const before = lint();

    // The probe is formatted as the formatter wants it, so the one finding is the rule's.
    const probe = join(probeDirectory, `lint-probe-${randomUUID()}.tsx`);
    writeFileSync(probe, 'export function LintProbe() {\n  return <p>Hard-coded text</p>;\n}\n');
    try {
      const withProbe = lint();
      expect(withProbe.status, withProbe.output).not.toBe(0);
      expect(withProbe.output).toContain('lint/style/noJsxLiterals');
      expect(withProbe.output).toContain(basename(probe));
    } finally {
      rmSync(probe, { force: true });
    }

    const after = lint();
    expect(
      after.status,
      `pnpm lint's exit status after the probe was removed differs from the one before it was written; output:\n${after.output}`,
    ).toBe(before.status);
    expect(after.output).not.toContain(basename(probe));
  });
});
