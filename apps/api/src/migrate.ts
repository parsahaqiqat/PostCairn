import { readdir, readFile } from 'node:fs/promises';
import { pool, sha, transaction } from './system.js';

try {
  const directory = new URL('../migrations/', import.meta.url);
  const files = (await readdir(directory)).filter((file) => /^\d{3}-.+\.sql$/.test(file)).sort();
  await transaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(14579013)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL)');
    const applied = new Map((await client.query('SELECT name,checksum FROM schema_migrations')).rows
      .map(({ name, checksum }) => [name as string, checksum as string]));
    if ([...applied.keys()].some((file) => !files.includes(file))) throw new Error('Database schema is newer than this build');
    for (const file of files) {
      const source = await readFile(new URL(file, directory), 'utf8');
      const checksum = sha(source);
      if (applied.has(file)) {
        if (applied.get(file) !== checksum) throw new Error(`Migration checksum mismatch for ${file}`);
      } else {
        await client.query(source);
        await client.query('INSERT INTO schema_migrations(name,checksum) VALUES ($1,$2)', [file, checksum]);
      }
    }
  });
  console.log(`Verified ${files.length} database migration(s).`);
} catch (error) {
  console.error('Database migration failed:', (error as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
