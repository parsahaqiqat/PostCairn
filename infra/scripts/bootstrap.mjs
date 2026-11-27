import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chown, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { basic, changed, mailClient, management } from '../../packages/jmap/client.mjs';
import { deploymentSettings } from './deployment.mjs';

const { mode, domain, host, origin, mailOrigin } = deploymentSettings();

const configPath = '/etc/stalwart/config.json';
const markerPath = '/etc/stalwart/postcairn.json';
const config = '{"@type":"RocksDb","path":"/var/lib/stalwart/"}\n';
const state = { schema: 'stalwart-1.1.0', mode, domain, host, origin: origin.origin, mailOrigin: mailOrigin.origin };
const previous = await readFile(markerPath, 'utf8').catch((error) => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
const storeFiles = await readdir('/var/lib/stalwart');
const current = previous ? JSON.parse(previous) : null;
if (current) {
  if (!storeFiles.length || await readFile(configPath, 'utf8') !== config
    || Object.entries(state).some(([key, value]) => current[key] !== value)) {
    throw new Error('Mail configuration or datastore differs from the bootstrap record. Review migration and restore state.');
  }
  if (current.managerRoleRevision === 3 && current.storageRevision === 1 && current.oauthScopeRevision === 1) {
    console.log('Stalwart bootstrap record verified.');
    process.exit(0);
  }
}
const existingConfig = await readFile(configPath, 'utf8').catch((error) => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
if ((existingConfig === null && storeFiles.length) || (existingConfig && existingConfig !== config)) {
  throw new Error('Existing Stalwart state needs its original configuration.');
}
if (!existingConfig) {
  await writeFile(configPath + '.tmp', config, { mode: 0o640 });
  await chown(configPath + '.tmp', 2000, 2000);
  await rename(configPath + '.tmp', configPath);
}

const secret = async (name) => (await readFile(`/run/secrets/postcairn/${name}`, 'utf8')).trim();
const recovery = await secret('bootstrap/recovery');
const admin = mailClient('http://127.0.0.1:8080', basic('pc-recovery', recovery));
const server = spawn('/usr/local/bin/stalwart', ['--config', configPath], {
  uid: 2000, gid: 2000, stdio: ['ignore', 'ignore', 'inherit'],
  env: { PATH: process.env.PATH, STALWART_RECOVERY_MODE: '1', STALWART_RECOVERY_ADMIN: `pc-recovery:${recovery}` },
});
const stopped = once(server, 'exit');
function one(method, args) {
  return admin.call(`x:${method}`, args, [management]);
}
async function find(object, matches) {
  // Bootstrap operates on a fresh or partially provisioned datastore.
  const { ids } = await one(`${object}/query`, { limit: 100 });
  if (!ids.length) return undefined;
  const { list } = await one(`${object}/get`, { ids });
  return list.find(matches);
}
async function create(object, data) {
  const result = await one(`${object}/set`, { create: { pc: data } });
  if (result.notCreated?.pc) {
    const { type, properties } = result.notCreated.pc;
    console.error('Provisioning rejected', object, type, properties ?? [], object === 'Domain' ? result.notCreated.pc.description : '');
  }
  return changed(result, 'created', 'pc').id;
}

let identities;
try {
  let ready = false;
  for (let attempts = 0; attempts < 40; attempts++) {
    if (server.exitCode !== null) break;
    try { await one('Domain/query', { limit: 1 }); ready = true; break; }
    catch { await sleep(500); }
  }
  if (!ready) throw new Error('Stalwart recovery management did not become ready');
  const domainId = (await find('Domain', (item) => item.name === domain))?.id
    ?? await create('Domain', {
      name: domain, certificateManagement: { '@type': 'Manual' }, dkimManagement: { '@type': 'Automatic' },
      dnsManagement: { '@type': 'Manual' }, subAddressing: { '@type': 'Enabled' },
    });
  if (!current) {
    const system = await one('SystemSettings/set', {
      update: { singleton: { defaultHostname: host, defaultDomainId: domainId } },
    });
    changed(system, 'updated', 'singleton');
  }
  const managerPermissions = [
    'authenticate', 'sysDomainGet', 'sysDomainQuery', 'sysDomainCreate', 'sysDomainUpdate',
    'sysAccountGet', 'sysAccountQuery', 'sysAccountCreate', 'sysAccountUpdate',
    'sysQueuedMessageGet', 'sysQueuedMessageQuery', 'sysQueuedMessageUpdate', 'sysQueuedMessageDestroy',
    'sysActionCreate', 'actionPauseMtaQueue', 'actionResumeMtaQueue', 'actionReloadSettings',
    'sysDataRetentionGet', 'sysDataRetentionUpdate',
  ];
  function explicitPermissions(permissions, mode) {
    return {
      '@type': mode,
      enabledPermissions: Object.fromEntries(permissions.map((permission) => [permission, true])),
    };
  }
  async function account(name, description, password, permissions = undefined, mode = 'Replace') {
    const existing = await find('Account', (item) => item.name === name && item.domainId === domainId);
    if (existing) return existing.id;
    return create('Account', {
      '@type': 'User', name, domainId, description, roles: { '@type': 'User' },
      credentials: { "0": { '@type': 'Password', secret: password } },
      permissions: permissions ? explicitPermissions(permissions, mode) : { '@type': 'Inherit' },
      encryptionAtRest: { '@type': 'Disabled' },
    });
  }
  const ownerId = await account('owner', 'PostCairn Owner', await secret('bootstrap/owner'));
  const managerId = await account('postcairn-manager', 'PostCairn Management', await secret('app/manager'), managerPermissions, 'Merge');
  // Stalwart lets an administrator grant only the permissions it holds.
  // Inherit the User role so this identity can provision ordinary mailboxes.
  const manager = await one('Account/set', { update: { [managerId]: { permissions: explicitPermissions(managerPermissions, 'Merge') } } });
  changed(manager, 'updated', managerId);
  const serviceId = await account('notifications', 'PostCairn Notifications', await secret('app/service'), [
    'authenticate', 'jmapMailboxGet', 'jmapMailboxCreate', 'jmapEmailGet', 'jmapEmailCreate', 'jmapEmailUpdate',
    'jmapIdentityGet', 'jmapEmailSubmissionCreate', 'emailSend',
  ]);
  const clientId = 'postcairn-webmail';
  const oauthClient = await find('OAuthClient', (item) => item.clientId === clientId);
  if (!oauthClient) {
    await create('OAuthClient', {
      clientId, description: 'PostCairn webmail', scopes: { mail: true, security: true },
      redirectUris: { [origin.origin + '/api/v1/auth/callback']: true },
    });
  } else if (!oauthClient.scopes?.security) {
    const result = await one('OAuthClient/set', { update: { [oauthClient.id]: { 'scopes/security': true } } });
    changed(result, 'updated', oauthClient.id);
  }
  const keyDescription = 'PostCairn mail blob encryption';
  const key = (await find('SymmetricKey', (item) => item.description === keyDescription))?.id
    ?? await create('SymmetricKey', {
      description: keyDescription, cipher: 'aes256Gcm',
      key: { '@type': 'File', filePath: '/run/secrets/postcairn/mail/blob-key' },
    });
  async function setSingleton(object, update) {
    changed(await one(`${object}/set`, { update: { singleton: update } }), 'updated', 'singleton');
  }
  // Switching the backend on an existing database would orphan its message bodies.
  if (!current) {
    await setSingleton('BlobStore', {
      '@type': 'S3', bucket: 'postcairn-mail',
      region: { '@type': 'Custom', url: 'http://minio:9000', region: 'us-east-1' },
      accessKeyId: { '@type': 'Value', value: 'postcairn-mail' },
      secretKey: { '@type': 'File', filePath: '/run/secrets/postcairn/mail/s3-password' },
    });
  }
  await setSingleton('Email', { blobEncryptionKey: key });
  await setSingleton('FileStorage', { blobEncryptionKey: key });
  if (current && current.storageRevision !== 1) {
    await create('Task', {
      '@type': 'BlobRecode', compression: 'keep', encryption: { '@type': 'Encrypt', keyId: key },
      status: { '@type': 'Pending', due: new Date().toISOString() },
    });
  }
  identities = { domainId, ownerId, managerId, serviceId, clientId, managerRoleRevision: 3, storageRevision: 1,
    oauthScopeRevision: 1, storageBackend: current?.storageBackend ?? (current ? 'existing' : 'minio') };
} finally {
  server.kill('SIGTERM');
  const force = setTimeout(() => server.kill('SIGKILL'), 8000);
  await stopped;
  clearTimeout(force);
}

await writeFile(markerPath + '.tmp', JSON.stringify({ ...state, ...identities }) + '\n', { mode: 0o644 });
await rename(markerPath + '.tmp', markerPath);
console.log('Stalwart domain, accounts and OAuth client provisioned.');
