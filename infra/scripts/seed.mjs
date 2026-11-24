import { randomBytes } from 'node:crypto';
import { chown, mkdir, open, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { checkPublishedPorts, deploymentSettings } from './deployment.mjs';

checkPublishedPorts(deploymentSettings());

const root = '/run/secrets/postcairn';
const definitions = {
  'postgres/password': 70,
  'app/encryption': 1000,
  'app/session': 1000,
  'app/pepper': 1000,
  'app/enrollment': 1000,
  'app/manager': 1000,
  'app/service': 1000,
  'bootstrap/recovery': 0,
  'bootstrap/owner': 0,
};
const storageSecrets = {
  'objects/root-password': 65532,
  'mail/s3-password': 2000,
  'mail/blob-key': 2000,
};
const exists = (file) => stat(file).then(() => true, (error) => {
  if (error.code === 'ENOENT') return false;
  throw error;
});

async function initializeSecrets(files, provisioned) {
  for (const [path, group] of Object.entries(files)) {
    const file = `${root}/${path}`;
    const standardBase64 = path === 'mail/blob-key';
    if (await exists(file)) {
      const info = await stat(file);
      const valid = standardBase64 ? /^[A-Za-z0-9+/]{43}=\n$/ : /^[A-Za-z0-9_-]{43}\n$/;
      if (!info.isFile() || info.gid !== group || (info.mode & 0o777) !== 0o440
        || !valid.test(await readFile(file, 'utf8'))) {
        throw new Error(`Invalid runtime secret file ${path}. Restore its original contents and ownership.`);
      }
      continue;
    }
    if (provisioned) throw new Error(`Missing runtime secret file ${path}. Restore the secrets volume.`);
    await mkdir(file.slice(0, file.lastIndexOf('/')), { recursive: true, mode: 0o755 });
    const temporary = `${file}.pending`;
    const handle = await open(temporary, 'w', 0o600);
    try {
      await handle.writeFile(randomBytes(32).toString(standardBase64 ? 'base64' : 'base64url') + '\n');
      await handle.chown(0, group);
      await handle.chmod(0o440);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, file);
  }
}

const complete = await exists(`${root}/.complete`);
const previous = await exists(`${root}/.initializing`);
const populated = (await readdir('/state/db')).some((file) => file !== 'lost+found')
  || (await readdir('/state/mail')).some((file) => file !== 'lost+found')
  || (await readdir('/state/etc')).some((file) => file !== 'lost+found');
if (!complete && populated) throw new Error('Restore the runtime secrets before starting with existing data.');
if (!complete && !previous) await writeFile(`${root}/.initializing`, '1\n', { mode: 0o600, flag: 'wx' });

await initializeSecrets(definitions, complete);
if (!complete) {
  await chown('/state/mail', 2000, 2000);
  await chown('/state/etc', 2000, 2000);
  await writeFile(`${root}/.complete`, '1\n', { mode: 0o600, flag: 'wx' });
}

const storageComplete = await exists(`${root}/.storage-complete`);
const marker = await readFile('/state/etc/postcairn.json', 'utf8').then(JSON.parse, (error) => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
if (marker?.storageBackend === 'minio' && !(await exists('/state/objects/postcairn-mail'))) {
  throw new Error('The existing mail store requires its original MinIO volume and bucket.');
}
if (!storageComplete && (marker?.storageRevision || (await readdir('/state/objects')).length)) {
  throw new Error('Restore the object storage and mail encryption secrets before starting.');
}

await initializeSecrets(storageSecrets, storageComplete);
if (!storageComplete) {
  await chown('/state/objects', 65532, 65532);
  await writeFile(`${root}/.storage-complete`, '1\n', { mode: 0o600, flag: 'wx' });
}
console.log('Runtime secrets, mail encryption and object storage secrets verified.');
