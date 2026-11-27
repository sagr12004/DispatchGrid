/**
 * Creates the development and test databases if they are missing.
 *
 * Run once with: npm run db:setup
 * Safe to re-run; existing databases are left untouched.
 */
import pg from 'pg';
import { assertDatabaseCredentials, connectionString, env } from '../config/env.ts';

const { Client } = pg;

assertDatabaseCredentials();

async function ensureDatabase(name: string): Promise<void> {
  // Connect to the built-in postgres database, because you cannot create a database
  // from inside the database you are creating.
  const admin = new Client({ connectionString: connectionString('postgres') });
  await admin.connect();
  try {
    const existing = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (existing.rowCount === 0) {
      // Identifiers cannot be parameterised, so the name is quoted instead.
      await admin.query(`CREATE DATABASE "${name}"`);
      console.log(`created database ${name}`);
    } else {
      console.log(`database ${name} already exists`);
    }
  } finally {
    await admin.end();
  }
}

async function main(): Promise<void> {
  await ensureDatabase(env.pg.database);
  await ensureDatabase(env.pg.testDatabase);
  console.log('database setup complete');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
