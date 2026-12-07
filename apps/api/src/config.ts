import { z } from 'zod';

export const LOCAL_DEVELOPMENT_PASSWORD = 'herstelcoach-local-only';

export type Config = {
  databaseUrl: string;
  publicBaseUrl: string;
  port: number;
  host: string;
};

function isBareOrigin(value: string): boolean {
  // URL.parse, not new URL: this check also runs on a value the URL check has already refused.
  const url = URL.parse(value);
  return (
    url !== null &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '' &&
    url.username === '' &&
    url.password === ''
  );
}

function isProduction(nodeEnv: string | undefined): boolean {
  return nodeEnv?.trim().toLowerCase() === 'production';
}

function carriesLocalPassword(databaseUrl: string): boolean {
  // A database client decodes percent-escapes, so the password is looked for in the decoded address.
  let decoded = databaseUrl;
  try {
    decoded = decodeURIComponent(databaseUrl);
  } catch {
    // A malformed escape: only the address as written can be searched.
  }
  return decoded.includes(LOCAL_DEVELOPMENT_PASSWORD);
}

const settingsSchema = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    PUBLIC_BASE_URL: z
      .url({ protocol: /^https?$/ })
      .refine(isBareOrigin)
      .transform((value) => new URL(value).origin),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().min(1).default('127.0.0.1'),
    MIGRATION_DATABASE_URL: z.never().optional(),
    NODE_ENV: z.string().optional(),
  })
  .superRefine((settings, context) => {
    if (isProduction(settings.NODE_ENV) && carriesLocalPassword(settings.DATABASE_URL)) {
      context.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'local password' });
    }
  });

export function loadConfig(env: Readonly<Record<string, string | undefined>>): Config {
  const result = settingsSchema.safeParse(env);
  if (!result.success) {
    // Only the variables' names: a value, and Zod's own messages, can hold a password.
    const names = new Set(result.error.issues.map((issue) => issue.path.join('.')));
    throw new Error(`Invalid server settings: ${[...names].join(', ')}. Values are not shown.`);
  }
  const { DATABASE_URL, PUBLIC_BASE_URL, PORT, HOST } = result.data;
  return { databaseUrl: DATABASE_URL, publicBaseUrl: PUBLIC_BASE_URL, port: PORT, host: HOST };
}
