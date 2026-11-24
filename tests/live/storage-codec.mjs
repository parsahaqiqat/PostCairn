import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const reader = `
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const password = readFileSync('/run/secrets/postcairn/mail/s3-password', 'utf8').trim();
const env = { ...process.env, MC_CONFIG_DIR: '/tmp/mc', MC_HOST_mail: 'http://postcairn-mail:' + password + '@minio:9000' };
const run = (args) => execFileSync('mc', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
const bucket = 'mail/postcairn-mail';
const result = run(['ls', '--recursive', '--json', bucket]).toString('utf8');
const objects = result.trim().split('\\n').filter(Boolean).map(JSON.parse).filter((entry) => entry.type === 'file');
assert.ok(objects.length >= 2, 'Send the live media test message before checking storage');
for (const object of objects) {
  const raw = run(['cat', bucket + '/' + object.key]);
  // Stalwart 1.1 marks an encrypted blob with magic + encryption bits 0xb0.
  assert.equal(raw.at(-1) & 0xf0, 0xb0, 'Expected an encrypted mail object');
}
console.log('Verified encrypted Stalwart envelope on', objects.length, 'private MinIO objects');
const anonymous = await fetch('http://minio:9000/postcairn-mail');
assert.equal(anonymous.status, 403, 'Anonymous bucket listing must be denied');
`;
const processResult = spawnSync('docker', [
  'compose', 'run', '--quiet', '--rm', '--no-deps', '-T', '--entrypoint', 'node',
  'object-store-init', '--input-type=module',
], { encoding: 'utf8', input: reader });
assert.equal(processResult.status, 0, 'Private MinIO or blob encryption check failed: ' + processResult.stderr.trim());
process.stdout.write(processResult.stdout);
