import { defineConfig } from 'drizzle-kit';
import { activeDatabase, connectionString } from './src/config/env.ts';

export default defineConfig({
  schema: './src/db/schema/index.ts',
  out: './src/db/migrations',
  dialect: 'postgresql',
  dbCredentials: { url: connectionString(activeDatabase()) },
  // PostGIS geography columns are declared with customType, so drizzle-kit must not
  // try to drop extension-owned objects it does not understand.
  extensionsFilters: ['postgis'],
  verbose: true,
  strict: true,
});
