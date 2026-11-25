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
  await page.getByRole('textbox', { name: 'Mailbox address' }).or(page.getByRole('link', { name: 'Sign in', exact: true })).first().waitFor();
  if (await page.getByRole('link', { name: 'Sign in', exact: true }).isVisible()) await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Mailbox address').fill(address);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const allow = page.getByRole('button', { name: 'Allow', exact: true });
  await Promise.race([allow.waitFor({ timeout: 12000 }), page.waitForURL(new URL('/', base).href)]);
  if (await allow.isVisible()) await allow.click();
}

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL });
try {
  const owner = await browser.newPage({ colorScheme });
  await owner.goto(base);
  await signIn(owner, 'owner@' + primary, installationSecret('bootstrap/owner'));
  await expect(owner.getByRole('button', { name: 'Compose', exact: true })).toBeVisible();
  const activate = owner.getByRole('button', { name: 'Activate owner access', exact: true });
  if (await activate.isVisible()) {
    await activate.click();
    await owner.getByLabel('One-time enrollment code').fill(installationSecret('app/enrollment'));
    await owner.getByRole('button', { name: 'Activate', exact: true }).click();
    await expect(owner.getByRole('link', { name: 'Administration' })).toBeVisible();
  }

  const name = 'storage-' + randomUUID().slice(0, 8);
  const address = name + '@' + primary;
  const password = randomBytes(24).toString('base64url');
  const created = await owner.evaluate(async ({ name, primary, password }) => {
    const { data: identity } = await (await fetch('/api/v1/session')).json();
    const { data: domains } = await (await fetch('/api/v1/admin/domains')).json();
    const response = await fetch('/api/v1/admin/users', { method: 'POST', headers: {
      'content-type': 'application/json', 'x-postcairn-csrf': identity.csrf,
    }, body: JSON.stringify({ name, domainId: domains.find((domain) => domain.name === primary).id,
      displayName: 'Storage workflow user', temporary: false, quotaBytes: 64 * 1024 ** 2, password }) });
    return response.status;
  }, { name, primary, password });
  assert.equal(created, 201, 'Could not provision storage test mailbox');
  const member = await browser.newPage({ colorScheme });
  await member.goto(base);
  await signIn(member, address, password);
  await expect(member.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();

  await owner.goto(base + '/admin/storage-rules');
  await expect(owner.getByRole('heading', { name: 'Images in saved mail' })).toBeVisible();
  assert.equal(await member.evaluate(async () => (await fetch('/api/v1/admin/storage-rules/tasks')).status), 403);
  const change = owner.getByRole('heading', { name: 'Schedule a mailbox change' }).locator('..');
  const z = (number) => String(number).padStart(2, '0');
  const future = new Date(Date.now() + 30 * 60_000);
  const localTime = `${future.getFullYear()}-${z(future.getMonth() + 1)}-${z(future.getDate())}T${z(future.getHours())}:${z(future.getMinutes())}`;
  async function schedule(action, reason) {
    const mailbox = change.getByRole('combobox', { name: /^Mailbox/ });
    await expect(mailbox).toBeVisible();
    await mailbox.selectOption({ label: address });
    await change.getByRole('combobox', { name: /^Action/ }).selectOption(action);
    if (action === 'quota') await change.getByLabel('Storage limit (MiB)').fill('128');
    await change.getByLabel('Run at').fill(localTime);
    await change.getByLabel('Reason', { exact: true }).fill(reason);
    await change.getByRole('button', { name: 'Preview task' }).click();
    const review = owner.getByRole('dialog', { name: 'Confirm storage task' });
    await expect(review.getByText(address, { exact: true })).toBeVisible();
    const response = owner.waitForResponse((item) => item.url().endsWith('/storage-rules/tasks') && item.request().method() === 'POST');
    await review.getByRole('button', { name: 'Schedule task' }).click();
    const saved = await response;
    assert.equal(saved.status(), 201, 'Storage task was not scheduled: ' + (await saved.json()).error?.code);
    await expect(review).toBeHidden();
    return (await saved.json()).data.id;
  }

  function makeDue(id) {
    assert.match(id, /^[a-f0-9-]{36}$/);
    const result = spawnSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-U', 'postcairn', '-d', 'postcairn',
      '-v', 'ON_ERROR_STOP=1', '-c', `UPDATE storage_tasks SET available_at=now() WHERE id='${id}'`], { encoding: 'utf8' });
    assert.equal(result.status, 0, 'Could not advance the test task');
  }
  const task = (reason) => owner.getByRole('listitem').filter({ hasText: address }).filter({ hasText: reason });
  const quotaReason = 'Schedule a larger test quota';
  const quotaTask = await schedule('quota', quotaReason);
  await expect(task(quotaReason)).toContainText('Scheduled');
  makeDue(quotaTask);
  await expect(task(quotaReason)).toContainText('Completed', { timeout: 15000 });
  const quotaBytes = await owner.evaluate(async (mailbox) => {
    const { data } = await (await fetch('/api/v1/admin/users')).json();
    return data.find(({ name, domain }) => name + '@' + domain === mailbox).quotas.maxDiskQuota;
  }, address);
  assert.equal(quotaBytes, 128 * 1024 ** 2);

  await schedule('suspend', 'Cancel this test deactivation');
  await expect(task('Cancel this test deactivation')).toContainText('Scheduled');
  await task('Cancel this test deactivation').getByRole('button', { name: 'Cancel task' }).click({ timeout: 8000 });
  await expect(task('Cancel this test deactivation')).toContainText('Cancelled');
  assert.equal(await member.evaluate(async () => (await fetch('/api/v1/session')).status), 200);
  const suspendReason = 'Run the scheduled test deactivation';
  makeDue(await schedule('suspend', suspendReason));
  await expect(task(suspendReason)).toContainText('Completed', { timeout: 15000 });
  assert.equal(await member.evaluate(async () => (await fetch('/api/v1/session')).status), 401);

  const originalRetention = await owner.evaluate(async () => (await (await fetch('/api/v1/admin/storage-rules/retention')).json()).data.days);
  const retentionDays = originalRetention === 365 ? 364 : 365;
  async function setRetention(days) {
    await owner.getByLabel('Enable automatic cleanup').setChecked(days !== null);
    if (days !== null) await owner.getByLabel('Keep messages for (days)').fill(String(days));
    await owner.getByLabel('Reason for retention change').fill('Verify storage retention update');
    await owner.getByRole('button', { name: 'Review retention change' }).click();
    const retention = owner.getByRole('dialog', { name: 'Confirm Trash and Junk retention' });
    const update = owner.waitForResponse((response) => response.url().endsWith('/storage-rules/retention') && response.request().method() === 'PUT');
    await retention.getByRole('button', { name: 'Apply retention' }).click();
    const saved = await update;
    assert.equal(saved.status(), 200, 'Retention was not applied: ' + (await saved.json()).error?.code);
    await expect(owner.getByText(days === null ? 'The saved setting disables automatic Trash and Junk cleanup.' : `Saved retention: ${days} days.`)).toBeVisible();
    assert.ok(saved.headers().etag, 'The saved retention must include its version for the next edit.');
    await expect.poll(() => owner.evaluate(async () => {
      const current = await fetch('/api/v1/admin/storage-rules/retention', { cache: 'no-store' });
      const result = await current.json();
      return { status: current.status, days: result.data?.days, etag: current.headers.get('etag') };
    }), { timeout: 10000 }).toEqual({ status: 200, days, etag: saved.headers().etag });
  }
  await setRetention(retentionDays);
  await setRetention(null);
  await setRetention(originalRetention);
  console.log('Scheduled quota changes, cancellation, scheduled deactivation and native Trash and Junk retention verified');
} finally {
  await browser.close();
}
