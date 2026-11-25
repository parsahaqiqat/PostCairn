import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chromium, expect } from '@playwright/test';

const colorScheme = process.env.POSTCAIRN_TEST_COLOR_SCHEME || 'light';
const base = process.env.POSTCAIRN_TEST_URL || 'http://127.0.0.1:8088';
const primary = process.env.MAIL_DOMAIN || 'example.test';

function installationSecret(file) {
  const result = spawnSync('docker', ['compose', 'run', '--quiet', '--rm', '--no-deps', '-T', '--entrypoint', 'cat',
    'init-secrets', '/run/secrets/postcairn/' + file], { encoding: 'utf8' });
  assert.equal(result.status, 0, 'Local installation credentials are unavailable');
  const value = result.stdout.trim();
  assert.match(value, /^[\w-]{43}$/);
  return value;
}

async function signIn(page, address, password) {
  await openSignInForm(page);
  await page.getByLabel('Mailbox address').fill(address);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const allow = page.getByRole('button', { name: 'Allow', exact: true });
  await Promise.race([allow.waitFor({ timeout: 12000 }), page.waitForURL(new URL('/', base).href)]);
  if (await allow.isVisible()) await allow.click();
}

async function openSignInForm(page) {
  const address = page.getByRole('textbox', { name: 'Mailbox address' });
  const recovery = page.getByRole('link', { name: /^(Sign in|Start a new sign-in)$/ });
  try {
    await address.or(recovery).first().waitFor();
    if (await recovery.isVisible()) await recovery.click();
    await address.waitFor();
  } catch (error) {
    const { origin, pathname } = new URL(page.url());
    const alert = await page.getByRole('alert').allTextContents();
    throw new Error(`Sign-in form did not open at ${origin}${pathname}. ${alert.join(' ')}`, { cause: error });
  }
}

async function checkAdminDesign(page) {
  const areas = new Map([
    ['/admin', 'Overview'], ['/admin/domains', 'Domains'], ['/admin/users', 'Mailboxes'], ['/admin/storage-rules', 'Storage rules'], ['/admin/sso', 'Single sign-on'],
    ['/admin/api-keys', 'API keys'], ['/admin/operations/mail-queue', 'SMTP delivery queue'],
    ['/admin/send-jobs', 'API submissions'], ['/admin/policies', 'Sending policies'],
    ['/admin/templates', 'Message templates'], ['/admin/audit', 'Audit log'],
  ]);
  for (const [route, title] of areas) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(base + route);
    const heading = page.getByRole('heading', { name: title, exact: true, level: 1 });
    await expect(heading).toBeVisible();
    await expect(page.getByText(/^Loading(?:…| templates…| sending policy…)$/)).toBeHidden();
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const styles = await heading.evaluate((element) => {
        const root = getComputedStyle(document.documentElement);
        const surface = getComputedStyle(element.closest('.admin-content'));
        const probe = document.createElement('span');
        probe.hidden = true;
        document.body.append(probe);
        const token = (name) => {
          probe.style.color = `var(${name})`;
          return getComputedStyle(probe).color;
        };
        const result = { width: document.documentElement.scrollWidth, scheme: root.colorScheme,
          tokenSurface: surface.backgroundColor === token('--pc-color-background-surface'),
          tokenHeading: getComputedStyle(element).fontSize === root.getPropertyValue('--pc-font-size-heading').trim(),
          primaryButtons: Array.from(element.closest('.admin-content').querySelectorAll('.button.primary')).every((button) =>
            getComputedStyle(button).backgroundColor === token('--pc-color-action-primary-background') &&
            getComputedStyle(button).color === token('--pc-color-action-primary-text')),
        };
        probe.remove();
        return result;
      });
      assert.deepEqual(styles, { width, scheme: colorScheme, tokenSurface: true, tokenHeading: true, primaryButtons: true }, title);
    }
  }
  const menu = page.getByRole('button', { name: 'Sections', exact: true });
  const navigation = page.getByRole('navigation', { name: 'Administration' });
  await expect(navigation).toBeHidden();
  await menu.press('Enter');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await navigation.getByRole('button', { name: 'Overview', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Overview', exact: true, level: 1 })).toBeFocused();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize({ width: 1280, height: 900 });
  console.log(`Chartaab colors and typography verified on all ${areas.size} administration sections at desktop and mobile widths`);
}

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL });
try {
  const owner = await browser.newPage({ colorScheme, viewport: { width: 1280, height: 900 } });
  const loadedFonts = new Set();
  owner.on('response', (response) => {
    if (response.ok() && new URL(response.url()).hostname === 'fonts.gstatic.com') loadedFonts.add(response.url());
  });
  await owner.goto(base);
  await signIn(owner, 'owner@' + primary, installationSecret('bootstrap/owner'));
  await expect(owner.getByRole('button', { name: 'Compose', exact: true })).toBeVisible();
  const activate = owner.getByRole('button', { name: 'Activate owner access', exact: true });
  if (await activate.isVisible()) {
    await activate.click();
    await owner.getByLabel('One-time enrollment code').fill(installationSecret('app/enrollment'));
    await owner.getByRole('button', { name: 'Activate', exact: true }).click();
  }
  await owner.getByRole('link', { name: 'Administration' }).click();
  await checkAdminDesign(owner);
  await owner.getByRole('button', { name: 'API keys', exact: true }).click();
  await owner.getByRole('button', { name: 'Issue API key' }).click();
  const keyForm = owner.getByRole('dialog', { name: 'Issue API key' });
  const keyLabel = 'Brand verification ' + randomUUID().slice(0, 8);
  await keyForm.getByLabel('Label').fill(keyLabel);
  await keyForm.getByLabel('Messages per minute').fill('5');
  const keyIssued = owner.waitForResponse((response) => response.url().endsWith('/admin/api-keys') && response.request().method() === 'POST');
  await keyForm.getByRole('button', { name: 'Save', exact: true }).click();
  const issuance = await keyIssued;
  assert.equal(issuance.status(), 201);
  const { data: issued } = await issuance.json();
  assert.equal(issued.minute_quota, 5);
  assert.equal(issued.day_quota, 100);
  assert.ok(Number.isFinite(Date.parse(issued.expires_at)));
  const reveal = owner.getByRole('dialog', { name: 'New API key' });
  await expect(reveal).toContainText('5/minute · 100/day');
  await expect(reveal.locator('time')).toHaveAttribute('datetime', issued.expires_at);
  await owner.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await reveal.getByRole('button', { name: 'Copy key' }).click();
  await expect(reveal.getByRole('status')).toHaveText('Key copied.');
  assert.ok(await owner.evaluate((secret) => navigator.clipboard.readText().then((text) => text === secret), issued.secret), 'Clipboard did not contain the issued key');
  await owner.context().clearPermissions();
  const done = reveal.getByRole('button', { name: 'Done' });
  await expect(done).toBeDisabled();
  await reveal.getByRole('checkbox', { name: 'I stored this key' }).check();
  await done.click();
  await expect(reveal).toBeHidden();
  await expect(owner.getByRole('row').filter({ hasText: keyLabel })).toBeVisible();
  const publicRows = await owner.evaluate(async () => (await (await fetch('/api/v1/admin/api-keys')).json()).data);
  assert.ok(publicRows.every((row) => !('secret' in row) && !('verifier' in row)), 'Key list exposed secret material');

  await owner.getByRole('button', { name: 'Domains', exact: true }).click();
  await owner.getByRole('button', { name: 'Add domain', exact: true }).click();
  const domain = 'check-' + randomUUID().slice(0, 8) + '.test';
  await owner.getByRole('dialog', { name: 'Add domain' }).getByLabel('Domain').fill(domain);
  await owner.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(owner.getByRole('heading', { name: 'DNS setup' })).toBeVisible();
  await expect(owner.getByRole('heading', { name: 'Set up your DNS records' })).toBeVisible();
  await expect(owner.getByRole('list', { name: 'DNS setup progress' }).locator('a[aria-current="step"]')).toHaveCount(0);
  await expect(owner.getByRole('link', { name: 'Domain ownership Planned' })).toHaveAttribute('href', '#dns-ownership');
  await expect(owner.getByRole('heading', { name: 'Verify delivery before sending to users' })).toBeVisible();
  const mx = owner.getByRole('row').filter({ has: owner.getByRole('rowheader', { name: 'Incoming mail' }) });
  await expect(mx).toContainText('mail.' + domain);
  await expect(mx).toContainText('Priority 10');
  const hostSpf = owner.getByRole('row').filter({ has: owner.getByRole('rowheader', { name: 'SMTP hostname SPF' }) });
  await expect(hostSpf).toContainText('mail.' + domain);
  await expect(hostSpf).toContainText('v=spf1 a -all');
  await expect(owner.getByRole('rowheader', { name: 'Reverse DNS' })).toBeVisible();
  const dkim = owner.getByRole('row').filter({ has: owner.getByRole('rowheader', { name: 'DKIM' }) });
  await expect(dkim.first()).toBeVisible();
  await expect(owner.getByText('The local SMTP listener answered.')).toBeVisible();
  await expect(owner.getByText('Public TLS and delivery', { exact: true })).toBeVisible();
  await owner.setViewportSize({ width: 390, height: 844 });
  assert.equal(await owner.evaluate(() => document.documentElement.scrollWidth), 390, 'DNS page scrolls horizontally outside the table');
  const records = owner.getByRole('region', { name: /DNS records for/ });
  await records.press('ArrowRight');
  await expect(records).toBeFocused();
  await expect.poll(() => records.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  const fonts = await owner.evaluate(async () => {
    await document.fonts.ready;
    const remote = await document.fonts.load('400 16px Alexandria', 'Hello، سلام');
    return { remote: remote.filter((face) => face.status === 'loaded').length,
      fallback: (await document.fonts.load('400 16px "Alexandria Local"', 'Hello، سلام')).some((face) => face.status === 'loaded') };
  });
  assert.ok(fonts.fallback);
  console.log('Domain creation, DNS mappings and mobile layout verified. CDN font requests succeeded:', loadedFonts.size, 'Loaded Google font faces:', fonts.remote);
  await owner.setViewportSize({ width: 1280, height: 900 });

  await owner.getByRole('link', { name: 'Domains', exact: true }).click();
  await owner.getByRole('button', { name: 'Mailboxes', exact: true }).click();
  await owner.getByRole('button', { name: 'Create mailbox' }).click();
  const localPart = 'member-' + randomUUID().slice(0, 8);
  const temporary = randomBytes(24).toString('base64url');
  const original = randomBytes(24).toString('base64url');
  const created = owner.getByRole('dialog', { name: 'Create mailbox' });
  await created.getByRole('combobox', { name: /^Domain/ }).selectOption({ label: domain });
  await created.getByLabel('Mailbox name').fill(localPart);
  await created.getByLabel('Display name').fill('Example member');
  await created.getByLabel('Storage limit (MiB)', { exact: false }).fill('32');
  await created.getByLabel('Password', { exact: true }).fill(temporary);
  const createResponse = owner.waitForResponse((response) => response.url().endsWith('/admin/users') && response.request().method() === 'POST');
  await created.getByRole('button', { name: 'Save' }).click();
  const createdStatus = await createResponse;
  assert.equal(createdStatus.status(), 201, 'Mailbox provisioning failed: ' + (await createdStatus.json()).error?.code);
  await created.waitFor({ state: 'hidden', timeout: 5000 });
  const row = owner.getByRole('row').filter({ has: owner.getByText(localPart, { exact: true }) });
  await expect(row).toContainText('32 MiB');
  await expect(row).toContainText('Password change required');
  await row.locator('summary').click();
  await row.getByRole('button', { name: 'Edit quota' }).click();
  const quota = owner.getByRole('dialog', { name: 'Edit storage quota' });
  await quota.getByLabel('Storage limit (MiB)', { exact: false }).fill('64');
  await quota.getByRole('button', { name: 'Save' }).click();
  await expect(row).toContainText('64 MiB');

  const member = await browser.newPage({ colorScheme });
  await member.goto(base);
  await signIn(member, localPart + '@' + domain, temporary);
  await expect(member.getByRole('heading', { name: 'Change your password' })).toBeVisible();
  await member.setViewportSize({ width: 320, height: 640 });
  assert.equal(await member.evaluate(() => document.documentElement.scrollWidth), 320, 'Password-change page fits a narrow viewport');
  await member.setViewportSize({ width: 1280, height: 900 });
  const direct = await member.evaluate(async () => {
    const response = await fetch('/api/v1/mail/folders');
    return { status: response.status, code: (await response.json()).error?.code };
  });
  assert.deepEqual(direct, { status: 403, code: 'PASSWORD_CHANGE_REQUIRED' });
  await member.getByLabel('Temporary password', { exact: true }).fill(temporary);
  await member.getByLabel('New password', { exact: true }).fill(original);
  await member.getByLabel('Confirm new password').fill(original);
  await member.getByRole('button', { name: 'Set new password' }).click();
  await expect(member.getByText('Password changed. Sign in with your new password to continue.')).toBeVisible();
  await signIn(member, localPart + '@' + domain, original);
  await expect(member.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
  await member.goto(base + '/admin');
  await expect(member.getByText('Your account has no administrative permissions.')).toBeVisible();
  await member.getByRole('link', { name: 'Return to mail' }).click();
  await expect(member.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();

  const next = randomBytes(24).toString('base64url');
  await row.getByRole('button', { name: 'Reset password' }).click();
  const reset = owner.getByRole('dialog', { name: 'Reset password' });
  await reset.getByLabel('Password', { exact: true }).fill(next);
  await reset.getByLabel('Require password change at next sign-in').uncheck();
  const resetResponse = owner.waitForResponse((response) => /\/admin\/users\/.+\/password$/.test(response.url()));
  await reset.getByRole('button', { name: 'Save', exact: true }).click();
  const resetStatus = await resetResponse;
  assert.equal(resetStatus.status(), 204, 'Password reset failed');
  await reset.waitFor({ state: 'hidden', timeout: 5000 });
  assert.equal(await member.evaluate(async () => (await fetch('/api/v1/session')).status), 401);
  await member.reload();
  await signIn(member, localPart + '@' + domain, next);
  await expect(member.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
  console.log('Storage quotas, temporary-password gate, self-service change, permanent reset and session revocation verified');

  const alias = 'alias-' + randomUUID().slice(0, 8);
  await row.getByRole('button', { name: 'Edit aliases' }).click();
  const aliasForm = owner.getByRole('dialog', { name: 'Edit aliases' });
  await aliasForm.getByRole('textbox', { name: 'Alias names' }).fill(alias);
  await aliasForm.getByRole('button', { name: 'Save', exact: true }).click();
  await aliasForm.waitFor({ state: 'hidden' });
  await row.getByRole('button', { name: 'Edit aliases' }).click();
  await expect(aliasForm.getByRole('textbox', { name: 'Alias names' })).toHaveValue(alias);
  await aliasForm.getByRole('button', { name: 'Close' }).click();

  const aliasSubject = 'Local alias check ' + randomUUID();
  const submission = await owner.evaluate(async ({ email, subject, key }) => {
    const identity = (await (await fetch('/api/v1/session')).json()).data;
    const response = await fetch('/api/v1/mail/submit', { method: 'POST', headers: {
      'content-type': 'application/json', 'x-postcairn-csrf': identity.csrf, 'idempotency-key': key,
    }, body: JSON.stringify({ to: [{ email }], cc: [], bcc: [], subject, body: 'Alias delivery check', direction: 'ltr', alignment: 'start' }) });
    return (await response.json()).data?.status;
  }, { email: alias + '@' + domain, subject: aliasSubject, key: randomUUID() });
  assert.equal(submission, 'submitted');
  const inboxId = await member.evaluate(async () => (await (await fetch('/api/v1/mail/folders')).json()).data.find(({ role }) => role === 'inbox').id);
  await expect.poll(() => member.evaluate(async ({ inboxId, aliasSubject }) => {
    const info = await (await fetch('/api/v1/mail/messages?folder=' + encodeURIComponent(inboxId))).json();
    return info.data.messages.some(({ subject }) => subject === aliasSubject);
  }, { inboxId, aliasSubject }), { timeout: 20000 }).toBe(true);

  await row.getByRole('button', { name: 'Manage roles' }).click();
  const roles = owner.getByRole('dialog', { name: 'Manage roles' });
  await roles.getByLabel('Scope').selectOption(domain);
  await roles.getByRole('button', { name: 'Grant role' }).click();
  await expect(roles.getByText('Domain administrator · ' + domain)).toBeVisible();
  const scoped = await member.evaluate(async () => {
    const domains = await (await fetch('/api/v1/admin/domains')).json();
    const users = await (await fetch('/api/v1/admin/users')).json();
    const denied = await fetch('/api/v1/admin/api-keys');
    const retention = await fetch('/api/v1/admin/storage-rules/retention');
    return { domains: domains.data.map(({ name }) => name), users: users.data.map(({ domain }) => domain), denied: denied.status, retention: retention.status };
  });
  assert.deepEqual(scoped, { domains: [domain], users: [domain], denied: 403, retention: 403 });
  await roles.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(roles.getByText('No delegated roles')).toBeVisible();
  assert.equal(await member.evaluate(async () => (await fetch('/api/v1/session')).status), 401);
  console.log('Mailbox aliases, delivery, domain-scoped delegation and session revocation verified');

  await roles.getByRole('button', { name: 'Close' }).click();
  await member.reload();
  const address = localPart + '@' + domain;
  await signIn(member, address, next);
  await expect(member.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();

  await row.getByRole('button', { name: 'Suspend access' }).click();
  const suspend = owner.getByRole('dialog', { name: 'Suspend mailbox access' });
  await expect(suspend.getByText(address, { exact: true })).toBeVisible();
  await suspend.getByRole('button', { name: 'Close' }).click();
  assert.equal(await member.evaluate(async () => (await fetch('/api/v1/session')).status), 200);
  await row.getByRole('button', { name: 'Suspend access' }).click();
  await suspend.getByLabel('Reason').fill('Verify mailbox suspension');
  await suspend.getByRole('button', { name: 'Confirm' }).click();
  await expect(row.getByRole('button', { name: 'Restore access' })).toBeVisible();
  assert.equal(await member.evaluate(async () => (await fetch('/api/v1/session')).status), 401);

  await member.reload();
  await openSignInForm(member);
  await member.getByLabel('Mailbox address').fill(address);
  await member.getByLabel('Password', { exact: true }).fill(next);
  await member.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(member.getByRole('alert')).toBeVisible();

  await row.getByRole('button', { name: 'Restore access' }).click();
  const restore = owner.getByRole('dialog', { name: 'Restore mailbox access' });
  await restore.getByLabel('Reason').fill('Verify mailbox restoration');
  await restore.getByRole('button', { name: 'Confirm' }).click();
  await expect(row.getByRole('button', { name: 'Suspend access' })).toBeVisible();
  await member.goto(base);
  await signIn(member, address, next);
  await expect(member.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();

  const actions = await owner.evaluate(async () => {
    const { data } = await (await fetch('/api/v1/admin/audit')).json();
    return data.filter(({ metadata }) => /^Verify mailbox (suspension|restoration)$/.test(metadata?.reason))
      .slice(0, 2).map(({ action }) => action);
  });
  assert.deepEqual(actions, ['account.restore', 'account.suspend']);
  await owner.getByRole('button', { name: 'Audit log', exact: true }).click();
  await expect(owner.getByRole('row').filter({ hasText: 'account.suspend' }).filter({ hasText: 'Verify mailbox suspension' }).first()).toBeVisible();
  console.log('Mailbox suspension confirmation, sign-in denial, restoration and audit reasons verified');

} finally {
  await browser.close();
}
