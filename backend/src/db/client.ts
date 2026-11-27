import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { activeDatabase, assertDatabaseCredentials, connectionString } from '../config/env.ts';
import * as schema from './schema/index.ts';

const { Pool } = pg;

assertDatabaseCredentials();

/**
 * One pool per process. The laptop runs a single API process, so a small pool is
 * enough and leaves memory for the solver.
 */
export const pool = new Pool({
  connectionString: connectionString(activeDatabase()),
  max: 10,
  idleTimeoutMillis: 30_000,
});

export const db = drizzle(pool, { schema });

export type Database = typeof db;
