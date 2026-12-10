// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repositoryRoot = join(import.meta.dirname, '..', '..');

function lint() {
  const result = spawnSync('pnpm', ['lint'], { cwd: repositoryRoot, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe('pnpm lint', () => {
  it('fails on text written between tags in a file under apps/web, and passes without it', {
    timeout: 30_000,
  }, () => {
    // The probe is formatted as the formatter wants it, so the one finding is the rule's.
    const probe = join(repositoryRoot, 'apps/web/src', `lint-probe-${randomUUID()}.tsx`);
    writeFileSync(probe, 'export function LintProbe() {\n  return <p>Hard-coded text</p>;\n}\n');
    try {
      const withProbe = lint();
      expect(withProbe.status, withProbe.output).not.toBe(0);
      expect(withProbe.output).toContain('lint/style/noJsxLiterals');
      expect(withProbe.output).toContain(basename(probe));
    } finally {
      rmSync(probe, { force: true });
    }

    const withoutProbe = lint();
    expect(withoutProbe.status, withoutProbe.output).toBe(0);
  });
});
