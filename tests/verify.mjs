import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { checkPublishedPorts, deploymentSettings } from '../infra/scripts/deployment.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const project = `postcairn-check-${randomUUID().slice(0, 12)}`;
const privateLogMarker = `private-log-check-${randomUUID()}`;
const environment = { ...process.env };
// Ignore the operator's Compose overrides during the fixture run.
for (const key of Object.keys(environment)) if (key.startsWith('COMPOSE_')) delete environment[key];

function command(program, args, capture = false) {
  const result = spawnSync(program, args, { cwd: root, env: environment, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${program} ${args[0]} failed${capture ? `\n${result.stderr.trim()}` : ''}`);
  return result.stdout;
}

async function availablePorts(count) {
  const servers = [];
  try {
    for (let index = 0; index < count; index++) {
      const server = createServer();
      await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
      servers.push(server);
    }
    return servers.map((server) => server.address().port);
  } finally {
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  }
}

const compose = (...args) => command('docker', ['compose', ...args]);
const capture = (...args) => command('docker', ['compose', ...args], true).trim();

async function checkWeb(origin, authOrigin) {
  const request = async (path, init = {}) => {
    try {
      return await fetch(origin + path, {
        signal: AbortSignal.timeout(5000), redirect: 'manual', ...init,
        headers: { connection: 'close', ...init.headers },
      });
    } catch (error) {
      throw new Error(`Request to ${path} failed (${error.cause?.code ?? error.name})`);
    }
  };
  const status = async (path, init) => {
    const response = await request(path, init);
    await response.body?.cancel();
    return response.status;
  };
  for (let attempt = 0; ; attempt++) {
    try { assert.equal(await status('/api/health/ready'), 200); break; }
    catch (error) {
      if (attempt === 9) throw error;
      await sleep(500);
    }
  }
  assert.equal(await status('/api/v1/session'), 401);
  assert.equal(await status('/api/v1/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }), 401);
  const login = await request('/api/v1/auth/login');
  assert.equal(login.status, 303);
  assert.equal(new URL(login.headers.get('location')).origin, authOrigin);
  const signInCookie = login.headers.get('set-cookie') ?? '';
  assert.match(signInCookie, /^pc-local-\d+-flow-[\w-]{16}=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=480$/);
  assert.ok(!signInCookie.includes('Domain='), 'The sign-in cookie must be host-only');
  await login.body?.cancel();
  const alias = await new Promise((resolve, reject) => {
    const host = new URL(origin).host.replace('127.0.0.1', 'localhost');
    get(origin + '/login?theme=dark', { headers: { host }, signal: AbortSignal.timeout(5000) }, (response) => {
      response.resume();
      resolve({ status: response.statusCode, location: response.headers.location });
    }).once('error', reject);
  });
  assert.deepEqual(alias, { status: 307, location: origin + '/login?theme=dark' });
  const jmapStatus = await new Promise((resolve, reject) => {
    get(origin + '/jmap/session', { headers: { host: new URL(authOrigin).host }, signal: AbortSignal.timeout(5000) }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).once('error', reject);
  });
  assert.equal(jmapStatus, 404, 'The public sign-in host must keep raw JMAP private');
  const front = await request('/');
  assert.equal(front.status, 200);
  assert.match(front.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert.match(await front.text(), /https:\/\/fonts\.googleapis\.com/);
}

async function checkLogs(origin) {
  const response = await fetch(`${origin}/api/v1/session?private=${privateLogMarker}`, {
    headers: { authorization: `Bearer ${privateLogMarker}` }, signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 401);
  const requestId = response.headers.get('x-request-id');
  assert.match(requestId ?? '', /^[0-9a-f-]{36}$/i);
  await response.body?.cancel();
  for (let attempt = 0; attempt < 10; attempt++) {
    const output = capture('logs', '--no-color', '--no-log-prefix', 'api', 'worker');
    assert.ok(!output.includes(privateLogMarker), 'Logs must exclude private URL and header values');
    assert.ok(!/\bpc_live_[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}/.test(output), 'Logs must exclude sending credentials');
    const events = output.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
    const request = events.find((event) => event.event === 'http.response' && event.requestId === requestId);
    if (request) {
      assert.equal(request.route, '/api/v1/session');
      assert.equal(request.status, 401);
      assert.ok(Number.isFinite(request.elapsedMs));
      assert.ok(events.some((event) => event.service === 'worker' && event.event === 'submission.result' && event.outcome === 'submitted'));
      return;
    }
    await sleep(200);
  }
  assert.fail('The API did not log the request correlation ID');
}

async function scanBuild() {
  const directory = join(root, 'apps/web/dist');
  const files = await readdir(directory, { recursive: true, withFileTypes: true });
  for (const file of files) {
    if (!file.isFile() || !/\.(?:html|css|js|map)$/.test(file.name)) continue;
    const contents = await readFile(join(file.parentPath, file.name), 'utf8');
    assert.ok(!/\bpc_live_[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}/.test(contents), `Sending credential found in ${file.name}`);
  }
}

async function prepareBrowser() {
  if (environment.PLAYWRIGHT_CHROMIUM_CHANNEL) return;
  const { chromium } = await import('@playwright/test');
  for (const channel of [undefined, 'chrome']) {
    const browser = await chromium.launch({ channel, timeout: 5000 }).catch(() => null);
    if (!browser) continue;
    await browser.close();
    if (channel) {
      environment.PLAYWRIGHT_CHROMIUM_CHANNEL = channel;
      console.log('Using installed Google Chrome for browser tests.');
    }
    return;
  }
  command('pnpm', ['exec', 'playwright', 'install', 'chromium']);
}

async function verify() {
  const [web, http, https, smtp, smtps, imaps, preview, idp] = await availablePorts(8);
  const temporary = await mkdtemp(join(tmpdir(), 'postcairn-verify-'));
  const config = join(temporary, 'compose.env');
  const fixture = join(temporary, 'oidc.compose.json');
  const origin = `http://127.0.0.1:${web}`;
  const authOrigin = `http://mail.localhost:${web}`;
  await writeFile(config, '', { mode: 0o600 });
  const issuer = 'http://sso.localhost:' + idp;
  const fixtureSecret = randomUUID();
  await writeFile(fixture, JSON.stringify({ services: {
    api: { environment: { POSTCAIRN_SSO_LOCAL_ORIGIN: issuer } },
    'sso-fixture': {
      image: 'node:24-alpine',
      command: ['node', '/oidc-fixture.mjs'],
      volumes: [join(root, 'tests/live/oidc-fixture.mjs') + ':/oidc-fixture.mjs:ro'],
      ports: ['127.0.0.1:' + idp + ':' + idp],
      networks: { edge: { aliases: ['sso.localhost'] } },
      environment: { FIXTURE_ORIGIN: issuer, FIXTURE_CALLBACK: origin + '/api/v1/auth/sso/callback/fixture-sso',
        FIXTURE_SECRET: fixtureSecret, FIXTURE_MAIL_DOMAIN: 'office.test' },
    },
  } }), { mode: 0o600 });
  Object.assign(environment, {
    COMPOSE_ENV_FILES: config, COMPOSE_FILE: join(root, 'compose.yaml') + ':' + fixture, COMPOSE_PROJECT_NAME: project, POSTCAIRN_MODE: 'local',
    MAIL_DOMAIN: 'office.test', MAIL_HOST: 'mail.localhost', PUBLIC_SITE: origin, MAIL_HTTP_SITE: authOrigin,
    EDGE_HTTP_PUBLISH: `127.0.0.1:${web}`, EDGE_LOCAL_PORT: String(web),
    EDGE_PUBLIC_HTTP_PUBLISH: `127.0.0.1:${http}`, EDGE_HTTPS_PUBLISH: `127.0.0.1:${https}`,
    SMTP_25_PUBLISH: `127.0.0.1:${smtp}`, SMTPS_465_PUBLISH: `127.0.0.1:${smtps}`, IMAPS_993_PUBLISH: `127.0.0.1:${imaps}`,
    POSTCAIRN_ISOLATE_MAIL_NETWORK: 'true', POSTCAIRN_PUBLIC_IPV4: '', POSTCAIRN_PUBLIC_IPV6: '',
    POSTCAIRN_LOG_LEVEL: 'info', POSTCAIRN_TEST_SSO_ISSUER: issuer, POSTCAIRN_TEST_SSO_SECRET: fixtureSecret,
    POSTCAIRN_SSO_PRIVATE_ORIGINS: '',
    POSTCAIRN_TEST_URL: origin, POSTCAIRN_TEST_SMTP_PORT: String(smtp), POSTCAIRN_PREVIEW_PORT: String(preview),
  });
  delete environment.STALWART_IMAGE;
  delete environment.POSTCAIRN_MINIO_IMAGE;

  let started = false;
  try {
    const projectConfig = JSON.parse(capture('config', '--format', 'json'));
    assert.equal(projectConfig.name, project);
    assert.equal(projectConfig.networks.mail.internal, true);
    for (const [service, settings] of Object.entries(projectConfig.services)) {
      for (const port of settings.ports ?? []) {
        assert.ok(['edge', 'mail-ports', 'sso-fixture'].includes(service));
        assert.equal(port.host_ip, '127.0.0.1');
      }
    }
    assert.throws(() => checkPublishedPorts(deploymentSettings(environment), { ...environment, EDGE_HTTP_PUBLISH: '0.0.0.0:8088' }), /must bind to 127/);
    assert.throws(() => deploymentSettings({ ...environment, POSTCAIRN_MODE: 'production' }), /owned domain/);

    const liveOnly = process.argv.includes('--live');
    if (!liveOnly) {
      command('pnpm', ['typecheck']);
      command(process.execPath, ['--test', 'tests/dns-records.mjs']);
      command('pnpm', ['build']);
      await scanBuild();
    }
    await prepareBrowser();
    if (!liveOnly) command('pnpm', ['test:e2e']);

    started = true;
    command('sh', ['./postcairn', 'up']);
    await checkWeb(origin, authOrigin);
    command(process.execPath, ['tests/live/sso.mjs']);
    command(process.execPath, ['tests/live/mcp.mjs']);
    for (const colorScheme of ['light', 'dark']) {
      console.log(`Verifying live browser workflows in ${colorScheme} mode.`);
      environment.POSTCAIRN_TEST_COLOR_SCHEME = colorScheme;
      for (const test of ['smoke', 'admin-workflows', 'storage-rules', 'media-contacts']) command(process.execPath, [`tests/live/${test}.mjs`]);
    }
    command(process.execPath, ['tests/live/storage-codec.mjs']);
    await checkLogs(origin);

    const contactCount = () => capture('exec', '-T', 'db', 'psql', '-U', 'postcairn', '-d', 'postcairn', '-Atc', 'SELECT count(*) FROM contacts');
    const before = contactCount();
    assert.ok(Number(before) >= 2);
    compose('stop');
    command('sh', ['./postcairn', 'up']);
    assert.equal(contactCount(), before);
    await checkWeb(origin, authOrigin);
    command(process.execPath, ['tests/live/storage-codec.mjs']);
    console.log('Verified fresh setup, functional and security checks, and a restart with preserved contacts.');
  } finally {
    try { if (started) compose('down', '--volumes', '--rmi', 'local'); }
    finally { await rm(temporary, { recursive: true, force: true }); }
  }
}

verify().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
