import { pool, secret } from './system.js';

try {
  if ((await pool.query('SELECT 1 FROM enrollment')).rowCount) {
    console.error('Owner access is already enrolled.');
    process.exitCode = 1;
  } else {
    process.stdout.write(secret('app/enrollment') + '\n');
  }
} finally {
  await pool.end();
}
