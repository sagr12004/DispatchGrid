/**
 * Applies the schema to the database chosen by NODE_ENV.
 *
 *   1. extension SQL   - postgis, btree_gist, pgrouting
 *   2. drizzle migration - every table, enum and index
 *   3. constraint SQL  - the EXCLUDE rule and spatial indexes Drizzle cannot express
 *   4. sequence SQL    - the job reference counter
 *   5. account SQL     - saved addresses and notification preferences
 *   6. tracking SQL    - delay minutes reported by the engineer
 *
 * Run with:  npm run db:migrate
 * Test DB:   $env:NODE_ENV="test"; npm run db:migrate
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { activeDatabase } from '../config/env.ts';
import { db, pool } from './client.ts';

const sqlDir = resolve(import.meta.dirname, 'sql');
const migrationsDir = resolve(import.meta.dirname, 'migrations');

async function runSqlFile(fileName: string): Promise<void> {
  const text = await readFile(resolve(sqlDir, fileName), 'utf8');
  await pool.query(text);
  console.log(`applied ${fileName}`);
}

async function main(): Promise<void> {
  console.log(`migrating database: ${activeDatabase()}`);

  await runSqlFile('0001_extensions.sql');

  await migrate(db, { migrationsFolder: migrationsDir });
  console.log('applied drizzle migrations');

  await runSqlFile('0002_constraints.sql');
  await runSqlFile('0003_sequences.sql');
  await runSqlFile('0004_account.sql');
  await runSqlFile('0005_tracking.sql');

  const versions = await pool.query<{ postgis: string; postgresql: string }>(
    `SELECT postgis_lib_version() AS postgis, current_setting('server_version') AS postgresql`,
  );
  console.log('postgresql', versions.rows[0]?.postgresql, '| postgis', versions.rows[0]?.postgis);
  console.log('migration complete');
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
