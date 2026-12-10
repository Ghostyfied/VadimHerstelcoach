// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sourceRoot = join(import.meta.dirname, '..');
// The web project's setup file runs only in tests, so it may use test support.
const setupFile = 'test-setup.ts';

const modulePatterns = [
  /\bfrom\s*(['"])([^'"\n]*)\1/g,
  /\bimport\s*(['"])([^'"\n]*)\1/g,
  /\bimport\s*\(\s*(['"])([^'"\n]*)\1/g,
];

function bringsTestSupport(specifier: string): boolean {
  return /(?:^|\/)test-support(?:\/|$)/.test(specifier) || /^vitest(?:\/|$)/.test(specifier);
}

/** The modules a source text imports that belong to the tests: test support or Vitest. */
function testSupportImportsOf(source: string): string[] {
  const found: string[] = [];
  for (const pattern of modulePatterns) {
    for (const [, , specifier] of source.matchAll(pattern)) {
      if (specifier !== undefined && bringsTestSupport(specifier)) {
        found.push(specifier);
      }
    }
  }
  return found;
}

// The lint test writes a component into src for a moment, so a listed file may be gone when read.
function appSourcesUnderSource(): Array<{ path: string; source: string }> {
  const sources: Array<{ path: string; source: string }> = [];
  const files = readdirSync(sourceRoot, { recursive: true, encoding: 'utf8' })
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path) && path !== setupFile)
    .sort();
  for (const file of files) {
    try {
      sources.push({ path: file, source: readFileSync(join(sourceRoot, file), 'utf8') });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        continue;
      }
      throw error;
    }
  }
  return sources;
}

describe('the checker of test-support imports', () => {
  it.each([
    ['a test-support module', "import { fakeApi } from '../../test-support/fake-api.ts';"],
    ['the test-support directory itself', "export * from '../test-support';"],
    ['Vitest', "import { vi } from 'vitest';"],
    ['a part of Vitest', "import type { Mock } from 'vitest/dist/index.js';"],
    ['test support for its side effects', "import '../test-support/fake-api.ts';"],
    ['test support loaded while running', "await import('../test-support/fake-api.ts');"],
  ])('reports an import of %s', (_, source) => {
    expect(testSupportImportsOf(source)).toHaveLength(1);
  });

  it('accepts imports of the app and its libraries', () => {
    const source = [
      "import { apiRequest } from './api/api-client.ts';",
      "import { healthResponseSchema } from '@herstelcoach/shared';",
      "import { createRoot } from 'react-dom/client';",
      "import { supportTest } from './my-test-support-notes.ts';",
      "import { vitestLike } from 'vitest-like';",
    ].join('\n');
    expect(testSupportImportsOf(source)).toEqual([]);
  });
});

describe('the source files under apps/web/src', () => {
  it('list the app’s own modules by their extension', () => {
    const paths = appSourcesUnderSource().map(({ path }) => path);
    expect(paths).toContain('main.tsx');
    expect(paths).toContain(join('api', 'api-client.ts'));
    expect(paths).not.toContain(setupFile);
  });

  it('import no test support and nothing from Vitest, outside the tests', () => {
    const offending = appSourcesUnderSource().flatMap(({ path, source }) =>
      testSupportImportsOf(source).map((specifier) => `${path} imports ${specifier}`),
    );
    expect(offending).toEqual([]);
  });
});
