import { defineConfig } from 'drizzle-kit';

// drizzle-kit reads this file's default export.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
});
