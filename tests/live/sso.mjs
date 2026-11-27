import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chromium, expect } from '@playwright/test';

const base = process.env.POSTCAIRN_TEST_URL;
const domain = process.env.MAIL_DOMAIN;
const issuer = process.env.POSTCAIRN_TEST_SSO_ISSUER;
const providerSecret = process.env.POSTCAIRN_TEST_SSO_SECRET;
const label = 'Fixture Work Account';
const logo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/u6QAAAAASUVORK5CYII=', 'base64');
const ownerSecret = spawnSync('docker', ['compose', 'run', '--quiet', '--rm', '--no-deps', '-T', '--entrypoint', 'cat',
  'init-secrets', '/run/secrets/postcairn/bootstrap/owner'], { encoding: 'utf8' });
assert.equal(ownerSecret.status, 0);
const password = randomBytes(24).toString('base64url');

async function completePassword(page, username, secret) {
  await page.getByLabel('Mailbox address').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(secret);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const allow = page.getByRole('button', { name: 'Allow', exact: true });
  await Promise.race([allow.waitFor({ timeout: 12000 }), page.waitForURL(base + '/')]);
  if (await allow.isVisible()) await allow.click();
  await expect(page.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
}

async function signOut(page) {
  const status = await page.evaluate(async () => {
    const { data: session } = await (await fetch('/api/v1/session')).json();
    return (await fetch('/api/v1/auth/logout', { method: 'POST', headers: { 'x-postcairn-csrf': session.csrf } })).status;
  });
  assert.equal(status, 204);
  await page.goto(base);
}

function authenticatorCode(key, step = 0) {
  const bits = Array.from(key, (character) =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(character).toString(2).padStart(5, '0')).join('');
  const secret = Buffer.from(bits.match(/.{8}/g).map((octet) => parseInt(octet, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  return String((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}

async function checkAuthenticator(page, mailbox) {
  const signIn = () => page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const credentials = async (secret = password) => {
    await page.getByLabel('Mailbox address').fill(mailbox);
    await page.getByLabel('Password', { exact: true }).fill(secret);
  };
  const security = async () => {
    await page.goto(base + '/settings');
    await page.getByRole('button', { name: 'Security', exact: true }).click();
  };
  const logout = async () => {
    await signOut(page);
    await page.getByLabel('Mailbox address').waitFor();
  };
  const passwordField = page.getByLabel('Current mailbox password');
  const codeField = page.getByLabel('Authenticator code', { exact: true });
  await completePassword(page, mailbox, password);
  await security();
  await expect(page.getByText('Authenticator is off.')).toBeVisible();
  assert.equal(await page.evaluate(async () =>
    (await fetch('/api/v1/auth/authenticator/setup', { method: 'POST' })).status), 403);
  await page.getByRole('button', { name: 'Set up authenticator' }).click();
  const key = await page.getByLabel('Setup key').inputValue();
  assert.match(key, /^[A-Z2-7]{32}$/);
  const invalidCode = ['000000', '111111', '222222', '333333'].find((candidate) =>
    ![-1, 0, 1].some((step) => authenticatorCode(key, step) === candidate));
  const verify = page.getByRole('button', { name: 'Verify and turn on' });
  await passwordField.fill(password);
  await codeField.fill(invalidCode);
  await verify.click();
  await expect(page.getByRole('alert')).toContainText('current six-digit code');
  await expect(page.getByText('Authenticator is off.')).toBeVisible();
  await passwordField.fill(password + 'wrong');
  await codeField.fill(authenticatorCode(key));
  await verify.click();
  await expect(page.getByRole('alert')).toContainText('current mailbox password');
  await passwordField.fill(password);
  await codeField.fill(authenticatorCode(key));
  await verify.click();
  await expect(page.getByText('Authenticator turned on.')).toBeVisible();
  const state = await page.evaluate(async () => (await fetch('/api/v1/auth/authenticator')).json());
  assert.deepEqual(state.data, { enabled: true, available: true });

  await logout();
  await credentials();
  await signIn();
  await expect(page.getByLabel('Verification code')).toBeVisible();
  await page.getByLabel('Verification code').fill(authenticatorCode(key));
  await signIn();
  const allow = page.getByRole('button', { name: 'Allow', exact: true });
  await Promise.race([allow.waitFor({ timeout: 12000 }), page.waitForURL(base + '/')]);
  if (await allow.isVisible()) await allow.click();
  await expect(page.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();

  await security();
  await expect(page.getByText('Authenticator is on.')).toBeVisible();
  await page.getByRole('button', { name: 'Turn off authenticator' }).click();
  await passwordField.fill(password);
  await codeField.fill(invalidCode);
  await page.getByRole('button', { name: 'Confirm turn off' }).click();
  await expect(page.getByRole('alert')).toContainText('current mailbox password and authenticator code');
  await expect(page.getByText('Authenticator is on.')).toBeVisible();
  await codeField.fill(authenticatorCode(key));
  await page.getByRole('button', { name: 'Confirm turn off' }).click();
  await expect(page.getByText('Authenticator turned off.')).toBeVisible();
  await logout();
  await completePassword(page, mailbox, password);
  console.log('Optional authenticator setup, password sign-in with codes and removal verified');
}

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL });
try {
  const owner = await browser.newPage();
  await owner.goto(base);
  await owner.getByRole('textbox', { name: 'Mailbox address' }).or(owner.getByRole('link', { name: 'Sign in', exact: true })).first().waitFor();
  if (await owner.getByRole('link', { name: 'Sign in', exact: true }).isVisible()) await owner.getByRole('link', { name: 'Sign in', exact: true }).click();
  await completePassword(owner, 'owner@' + domain, ownerSecret.stdout.trim());
  const activate = owner.getByRole('button', { name: 'Activate owner access', exact: true });
  if (await activate.isVisible()) {
    const enrollment = spawnSync('docker', ['compose', 'run', '--quiet', '--rm', '--no-deps', '-T', '--entrypoint', 'cat',
      'init-secrets', '/run/secrets/postcairn/app/enrollment'], { encoding: 'utf8' });
    assert.equal(enrollment.status, 0);
    await activate.click();
    await owner.getByLabel('One-time enrollment code').fill(enrollment.stdout.trim());
    await owner.getByRole('button', { name: 'Activate', exact: true }).click();
    await expect(owner.getByRole('link', { name: 'Administration' })).toBeVisible();
  }
  await owner.goto(base + '/admin/sso');
  await owner.getByRole('button', { name: 'Add provider', exact: true }).click();
  const editor = owner.getByRole('dialog', { name: 'Add SSO provider' });
  await editor.getByLabel('Button name').fill(label);
  await editor.getByLabel('Provider ID').fill('fixture-sso');
  await expect(editor.getByLabel('Redirect URI')).toHaveValue(base + '/api/v1/auth/sso/callback/fixture-sso');
  await editor.getByLabel('Issuer URL').fill(issuer);
  await editor.getByLabel('Client ID', { exact: true }).fill('postcairn-oidc-fixture');
  await editor.getByRole('combobox', { name: /^Client authentication/ }).selectOption('client_secret_post');
  await editor.getByLabel('Client secret', { exact: true }).fill(providerSecret);
  await editor.getByLabel('Button logo').setInputFiles({ name: 'mark.png', mimeType: 'image/png', buffer: logo });
  await editor.getByLabel('Show on sign-in page').check();
  const saved = owner.waitForResponse((response) => response.url().endsWith('/admin/sso') && response.request().method() === 'POST');
  await editor.getByRole('button', { name: 'Save provider' }).click();
  const response = await saved;
  assert.equal(response.status(), 201, 'Provider creation failed: ' + (await response.json()).error?.code);
  assert.equal((await response.text()).includes(providerSecret), false);
  await expect(editor).toBeHidden();

  const mailbox = 'sso-' + randomUUID().slice(0, 8) + '@' + domain;
  const createStatus = await owner.evaluate(async ({ mailbox, password, domain }) => {
    const { data: session } = await (await fetch('/api/v1/session')).json();
    const { data: domains } = await (await fetch('/api/v1/admin/domains')).json();
    const created = await fetch('/api/v1/admin/users', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-postcairn-csrf': session.csrf },
      body: JSON.stringify({ name: mailbox.split('@')[0], domainId: domains.find(({ name }) => name === domain).id,
        displayName: 'SSO fixture mailbox', password, temporary: false }) });
    return created.status;
  }, { mailbox, password, domain });
  assert.equal(createStatus, 201);

  const member = await browser.newPage({ colorScheme: 'dark', viewport: { width: 375, height: 780 } });
  await member.goto(base);
  const choice = member.getByRole('link', { name: 'Continue with ' + label });
  await expect(choice).toBeVisible();
  await expect.poll(() => choice.locator('img').evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  await member.getByRole('textbox', { name: 'Mailbox address' }).or(member.getByRole('link', { name: 'Sign in', exact: true })).first().waitFor();
  if (await member.getByRole('link', { name: 'Sign in', exact: true }).isVisible()) await member.getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(choice).toBeVisible();
  await expect.poll(() => choice.locator('img').evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  await choice.click();
  await expect(member.getByRole('heading', { name: 'Link your mailbox' })).toBeVisible();
  await expect.poll(() => member.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark');
  assert.equal(await member.evaluate(async () => (await fetch('/api/v1/session')).status), 401);
  const stranger = await browser.newPage();
  await stranger.goto(base + '/?sso=link');
  await expect(stranger.getByRole('alert')).toContainText('expired');
  await stranger.close();

  await member.getByRole('link', { name: 'Link to my mailbox' }).click();
  await expect(member.getByText('Sign in to your mailbox to finish linking your identity.')).toBeVisible();
  await completePassword(member, mailbox, password);
  const identity = () => member.evaluate(async () => (await (await fetch('/api/v1/session')).json()).data);
  assert.equal((await identity()).username, mailbox);
  assert.equal(await member.evaluate(async () => (await fetch('/api/v1/admin/sso')).status), 403);
  await signOut(member);
  await choice.click();
  await expect(member.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
  assert.equal((await identity()).username, mailbox);
  const credential = await member.evaluate(async () => (await (await fetch('/api/v1/auth/sso/links')).json()).data);
  assert.deepEqual(credential, [{ id: 'fixture-sso', label, enabled: true }]);

  await owner.getByRole('button', { name: 'Edit provider' }).click();
  const edit = owner.getByRole('dialog', { name: 'Edit SSO provider' });
  await expect(edit.getByLabel('New client secret (optional)', { exact: true })).toHaveValue('');
  await edit.getByLabel('Show on sign-in page').uncheck();
  await edit.getByRole('button', { name: 'Save provider' }).click();
  await expect(edit).toBeHidden();
  assert.equal(await member.evaluate(async () => (await fetch('/api/v1/session')).status), 401);
  await member.goto(base);
  await expect(choice).toHaveCount(0);
  await expect(member.getByRole('textbox', { name: 'Mailbox address' })).toBeVisible();
  console.log('OIDC discovery, custom logo, signed identity and mailbox proof, repeat SSO and provider disable verified');
  await checkAuthenticator(member, mailbox);
} finally {
  await browser.close();
}
