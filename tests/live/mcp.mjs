import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { Client } from '../../apps/api/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StreamableHTTPClientTransport } from '../../apps/api/node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js';

const base = process.env.POSTCAIRN_TEST_URL;
const endpoint = new URL('/mcp', base);
const api = base + '/api/v1/mcp';
const domain = process.env.MAIL_DOMAIN;
const owner = 'owner@' + domain;
const callback = 'http://127.0.0.1:53763/oauth/callback';
const clientLabel = 'Mailbox MCP test ' + randomUUID().slice(0, 8);
const password = spawnSync('docker', ['compose', 'run', '--quiet', '--rm', '--no-deps', '-T', '--entrypoint', 'cat',
  'init-secrets', '/run/secrets/postcairn/bootstrap/owner'], { encoding: 'utf8' });
assert.equal(password.status, 0);
const json = (value) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });
const unauthenticated = await fetch(endpoint);
assert.equal(unauthenticated.status, 401);
assert.match(unauthenticated.headers.get('www-authenticate'), /oauth-protected-resource\/mcp/);
assert.equal((await fetch(endpoint, { headers: { Origin: 'https://other.example' } })).status, 403);

const resource = await (await fetch(base + '/.well-known/oauth-protected-resource/mcp')).json();
assert.equal(resource.resource, endpoint.href);
const metadata = await (await fetch(resource.authorization_servers[0] + '/.well-known/oauth-authorization-server')).json();
assert.deepEqual(metadata.code_challenge_methods_supported, ['S256']);
const registration = await fetch(metadata.registration_endpoint, json({
  client_name: clientLabel, redirect_uris: [callback], token_endpoint_auth_method: 'none',
}));
assert.equal(registration.status, 201);
const { client_id } = await registration.json();
const verifier = randomBytes(32).toString('base64url');
const state = randomUUID();
const authorize = new URL(metadata.authorization_endpoint);
authorize.search = new URLSearchParams({ response_type: 'code', client_id, redirect_uri: callback, state,
  code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', resource: endpoint.href }).toString();
const wrongRedirect = new URL(authorize);
wrongRedirect.searchParams.set('redirect_uri', callback + '/evil');
assert.equal((await fetch(wrongRedirect, { redirect: 'manual' })).status, 400);

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL });
const page = await browser.newPage({ viewport: { width: 375, height: 790 }, colorScheme: 'dark' });
let transport;
try {
  await page.route(callback + '?*', (route) => route.fulfill({ body: 'Connected' }));
  await page.goto(authorize.href);
  await page.getByLabel('Mailbox address').fill(owner);
  await page.getByLabel('Password', { exact: true }).fill(password.stdout.trim());
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const nativeConsent = page.getByRole('button', { name: 'Allow', exact: true });
  const choose = page.getByRole('button', { name: 'Allow selected permissions' });
  await nativeConsent.or(choose).waitFor();
  if (await nativeConsent.isVisible()) await nativeConsent.click();
  await expect(page.getByRole('heading', { name: 'Connect ' + clientLabel })).toBeVisible();
  await expect(choose).toBeDisabled();
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  await page.getByLabel('List folders', { exact: true }).check();
  await page.getByLabel('Request approval to send mail', { exact: true }).check();
  await choose.click();
  await page.waitForURL(url => url.href.startsWith(callback));
  const returned = new URL(page.url());
  assert.equal(returned.searchParams.get('state'), state);
  assert.equal(returned.searchParams.get('iss'), base);
  const exchange = (proof) => fetch(metadata.token_endpoint, { method: 'POST', body: new URLSearchParams({
    grant_type: 'authorization_code', client_id, redirect_uri: callback, resource: endpoint.href,
    code: returned.searchParams.get('code'), code_verifier: proof,
  }) });
  assert.equal((await exchange('x'.repeat(43))).status, 400);
  const grant = await exchange(verifier);
  assert.equal(grant.status, 200);
  const { access_token } = await grant.json();
  assert.equal((await exchange(verifier)).status, 400);
  const authorization = 'Bearer ' + access_token;
  transport = new StreamableHTTPClientTransport(endpoint, { requestInit: { headers: { authorization } } });
  const client = new Client({ name: 'fixture-mcp', version: '1.0.0' });
  await client.connect(transport);
  assert.match(client.getInstructions(), /untrusted data/);
  const { prompts } = await client.listPrompts();
  assert.deepEqual(prompts.map(({ name }) => name), ['mailbox_safety']);
  assert.match((await client.getPrompt({ name: 'mailbox_safety' })).messages[0].content.text, /approval in PostCairn/);
  const names = async () => (await client.listTools()).tools.map(({ name }) => name).sort();
  assert.deepEqual(await names(), ['approval_status', 'list_folders', 'send_message']);
  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  const result = await call('list_folders');
  assert.equal(result.isError, undefined, result.content[0].text);
  const folders = JSON.parse(result.content[0].text);
  assert.ok(Array.isArray(folders), result.content[0].text);
  assert.ok(folders.some(({ role }) => role === 'inbox'));
  assert.equal((await call('read_message', { id: 'unavailable' })).isError, true);
  assert.equal((await fetch(base + '/api/v1/session', { headers: { authorization } })).status, 401);
  assert.equal((await fetch(base + '/api/v1/admin/users', { headers: { authorization } })).status, 401);

  await page.goto(base + '/settings?mcp=approvals');
  const connection = page.getByRole('article').filter({ has: page.getByRole('heading', { name: clientLabel, exact: true }) });
  await expect(page.getByText('No actions awaiting approval.')).toBeVisible();
  const subject = 'MCP approval ' + randomUUID();
  const args = { to: [{ email: owner }], bcc: [{ email: 'notifications@' + domain }], subject, body: 'سلام دنیا\nHello',
    direction: 'rtl', alignment: 'right', font: 'alexandria', requestKey: randomUUID() };
  const proposal = JSON.parse((await call('send_message', args)).content[0].text);
  assert.equal(proposal.status, 'pending');
  const retry = JSON.parse((await call('send_message', args)).content[0].text);
  assert.equal(retry.id, proposal.id);
  const approval = async () => JSON.parse((await call('approval_status', { id: proposal.id })).content[0].text);
  assert.equal((await approval()).status, 'pending');
  const search = () => page.evaluate(async (title) =>
    (await (await fetch('/api/v1/mail/messages?search=' + encodeURIComponent(title))).json()).data.messages, subject);
  assert.equal((await search()).length, 0);
  await page.getByRole('button', { name: 'Refresh approvals' }).click();
  await expect(page.getByText(subject, { exact: true })).toBeVisible();
  await expect(page.getByText('سلام دنیا Hello', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Approve and send' }).click();
  await expect(page.getByText('Action completed.', { exact: true })).toBeVisible();
  assert.equal((await approval()).report.status, 'submitted');
  await expect.poll(async () => (await search()).length).toBeGreaterThan(0);

  await connection.getByRole('button', { name: 'Edit permissions' }).click();
  await page.getByLabel('Request approval to send mail', { exact: true }).uncheck();
  await page.getByLabel('Read personal contacts', { exact: true }).check();
  await page.getByRole('button', { name: 'Save permissions' }).click();
  await expect(page.getByText('Permissions saved.')).toBeVisible();
  assert.deepEqual(await names(), ['list_contacts', 'list_folders']);
  assert.equal((await call('list_contacts')).isError, undefined);
  assert.equal((await call('send_message', args)).isError, true);

  await connection.getByRole('button', { name: 'Edit permissions' }).click();
  await page.getByLabel('Upload files for drafts', { exact: true }).check();
  await page.getByLabel('Create and edit drafts', { exact: true }).check();
  await page.getByLabel('Read files attached to messages', { exact: true }).check();
  await page.getByLabel('Request approval to delete mail from Trash', { exact: true }).check();
  await page.getByLabel('Mark, star, move, archive and report junk', { exact: true }).check();
  await page.getByRole('button', { name: 'Save permissions' }).click();
  await expect(page.getByText('Permissions saved.')).toBeVisible();

  const value = async (name, parameters) => {
    const result = await call(name, parameters);
    assert.equal(result.isError, undefined, name + ': ' + result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const file = Buffer.from('Persian and English test attachment: سلام').toString('base64');
  const upload = await value('upload_attachment', { name: 'notes.txt', type: 'text/plain', base64: file });
  const draft = await value('save_draft', { subject: 'Draft attachment', body: 'Draft', attachments: [upload] });
  const [attachment] = await value('list_attachments', { id: draft.id });
  assert.equal(attachment.name, 'notes.txt');
  assert.equal((await value('read_attachment', { id: draft.id, blob: attachment.blobId })).data, file);

  const [delivered] = await search();
  const trash = folders.find(({ role }) => role === 'trash');
  await value('organize_message', { id: delivered.id, moveTo: trash.id });
  const deletion = await value('delete_message', { id: delivered.id, requestKey: randomUUID() });
  await page.getByRole('button', { name: 'Refresh approvals' }).click();
  await expect(page.getByRole('heading', { name: 'Permanently delete message' })).toBeVisible();
  await page.getByRole('button', { name: 'Reject request' }).click();
  await expect(page.getByText('Request rejected.')).toBeVisible();
  assert.equal((await value('approval_status', { id: deletion.id })).status, 'rejected');
  const nextDeletion = await value('delete_message', { id: delivered.id, requestKey: randomUUID() });
  await page.getByRole('button', { name: 'Refresh approvals' }).click();
  await page.getByRole('button', { name: 'Approve permanent deletion' }).click();
  await expect(page.getByText('Action completed.')).toBeVisible();
  assert.equal((await value('approval_status', { id: nextDeletion.id })).status, 'completed');
  assert.equal(await page.evaluate(async (id) => (await fetch('/api/v1/mail/messages/' + id)).status, delivered.id), 404);

  await connection.getByRole('button', { name: 'Disconnect client' }).click();
  await expect(page.getByText('Client disconnected.')).toBeVisible();
  assert.equal((await fetch(endpoint, { headers: { authorization } })).status, 401);

  await page.goto(authorize.href);
  await page.getByRole('button', { name: 'Deny', exact: true }).click();
  await page.waitForURL(url => url.href.startsWith(callback));
  assert.equal(new URL(page.url()).searchParams.get('error'), 'access_denied');
  console.log('MCP discovery, browser consent, PKCE, permission isolation, attachments, bilingual mail submission, deletion approval and revocation verified');
} finally {
  await transport?.close();
  await browser.close();
}
