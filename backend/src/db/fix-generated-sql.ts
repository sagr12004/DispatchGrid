/**
 * Unquotes PostGIS column types in generated migrations.
 *
 * drizzle-kit does not know the geography type, so it writes it as a quoted identifier:
 *
 *   "boundary" "geography(MultiPolygon, 4326)" NOT NULL
 *
 * PostgreSQL then looks for a type whose name is literally that string, and fails with
 * "type does not exist". The type is correct; only the quoting is wrong.
 *
 * This runs straight after drizzle-kit generate, so the committed SQL is already
 * correct and nobody has to remember to edit it by hand.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const migrationsDir = join(import.meta.dirname, 'migrations');
const quotedGeography = /"(geography\([^"]*\))"/g;

let changedFiles = 0;

for (const file of readdirSync(migrationsDir).filter((name) => name.endsWith('.sql'))) {
  const path = join(migrationsDir, file);
  const original = readFileSync(path, 'utf8');
  const fixed = original.replace(quotedGeography, '$1');

  if (fixed !== original) {
    writeFileSync(path, fixed);
    const count = original.match(quotedGeography)?.length ?? 0;
    console.log(`unquoted ${count} geography column(s) in ${file}`);
    changedFiles += 1;
  }
}

console.log(
  changedFiles === 0 ? 'no geography types needed fixing' : `fixed ${changedFiles} file(s)`,
);
