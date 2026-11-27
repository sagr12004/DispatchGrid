import { config } from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * The .env file lives at the repository root, one level above backend/.
 * Tools such as drizzle-kit bundle this file, so import.meta.dirname can be missing.
 * Walking up from the working directory finds the file in both cases.
 */
function findEnvFile(): string | undefined {
  let dir = process.cwd();
  for (let depth = 0; depth < 5; depth += 1) {
    const candidate = resolve(dir, '.env');
    if (existsSync(candidate)) return candidate;
    const parent = resolve(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

config({ path: findEnvFile() });

function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

/**
 * Checked only when something actually opens a connection. Generating migration SQL
 * reads the schema files alone, so it must not demand a password.
 */
export function assertDatabaseCredentials(): void {
  if (!process.env.PGPASSWORD) {
    throw new Error(
      'Missing PGPASSWORD. Copy .env.example to .env in the project root and fill it in.',
    );
  }
}

const host = optional('PGHOST', 'localhost');
const port = Number(optional('PGPORT', '5432'));
const user = optional('PGUSER', 'postgres');

export const env = {
  pg: {
    host,
    port,
    user,
    password: optional('PGPASSWORD', ''),
    database: optional('PGDATABASE', 'dispatchgrid'),
    testDatabase: optional('PGDATABASE_TEST', 'dispatchgrid_test'),
  },
  routingMode: optional('ROUTING_MODE', 'estimate'),
};

/** Connection string for a named database on the local PostgreSQL service. */
export function connectionString(database: string): string {
  const password = encodeURIComponent(env.pg.password);
  return `postgresql://${env.pg.user}:${password}@${host}:${port}/${database}`;
}

/** Database chosen by NODE_ENV, so tests never write to development data. */
export function activeDatabase(): string {
  return process.env.NODE_ENV === 'test' ? env.pg.testDatabase : env.pg.database;
}
