import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { closePool, query } from './db.js';

const here = dirname(fileURLToPath(import.meta.url));

/** Applies schema.sql. Safe to run repeatedly; statements are idempotent. */
export async function migrate() {
  const sql = await readFile(join(here, 'schema.sql'), 'utf8');
  await query(sql);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  migrate()
    .then(() => {
      console.log('Schema applied.');
      return closePool();
    })
    .catch(async (error) => {
      console.error('Migration failed:', error);
      await closePool().catch(() => {});
      process.exit(1);
    });
}
