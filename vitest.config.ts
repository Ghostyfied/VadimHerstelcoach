import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    maxWorkers: 4,
    coverage: {
      provider: 'v8',
      include: ['apps/api/src/**', 'apps/web/src/**', 'packages/shared/src/**'],
    },
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['apps/api/**/*.test.ts', 'packages/shared/**/*.test.ts'],
          exclude: [...configDefaults.exclude, '**/*.int.test.ts'],
        },
      },
      {
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['apps/web/**/*.test.{ts,tsx}'],
          setupFiles: ['apps/web/src/test-setup.ts'],
        },
      },
      {
        test: {
          name: 'integration',
          environment: 'node',
          include: ['apps/api/**/*.int.test.ts'],
          globalSetup: ['apps/api/test-support/integration-setup.ts'],
          setupFiles: ['apps/api/test-support/integration-each.ts'],
        },
      },
      {
        test: {
          name: 'deploy',
          environment: 'node',
          include: ['deploy/**/*.test.ts'],
        },
      },
    ],
  },
});
