import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';

const colorScheme = process.env.POSTCAIRN_TEST_COLOR_SCHEME || 'light';
const base = process.env.POSTCAIRN_TEST_URL || 'http://127.0.0.1:8088';
const domain = process.env.MAIL_DOMAIN || 'example.test';
const address = (local) => `${local}@${domain}`;
const suffix = randomUUID().slice(0, 8);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/u6QAAAAASUVORK5CYII=', 'base64');

function credential(file) {
  const result = spawnSync('docker', ['compose', 'run', '--quiet', '--rm', '--no-deps', '-T', '--entrypoint', 'cat',
    'init-secrets', '/run/secrets/postcairn/' + file], { encoding: 'utf8' });
  assert.equal(result.status, 0, 'Could not read the local test credential');
  const value = result.stdout.trim();
  assert.match(value, /^[\w-]{43}$/);
  return value;
}

async function signIn(page, address, password) {
  await page.goto(base);
  await page.getByRole('textbox', { name: 'Mailbox address' }).or(page.getByRole('link', { name: 'Sign in', exact: true })).first().waitFor();
  if (await page.getByRole('link', { name: 'Sign in', exact: true }).isVisible()) await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Mailbox address').fill(address);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const allow = page.getByRole('button', { name: 'Allow', exact: true });
  await Promise.race([allow.waitFor({ timeout: 12000 }), page.waitForURL(new URL('/', base).href)]);
  if (await allow.isVisible()) await allow.click();
  await expect(page.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
}

async function api(page, path, init = {}) {
  return page.evaluate(async ({ path, init }) => {
    const response = await fetch('/api/v1' + path, {
      method: init.method, headers: {
        ...(init.csrf ? { 'x-postcairn-csrf': init.csrf } : {}),
        ...(init.idempotency ? { 'idempotency-key': init.idempotency } : {}),
        ...(init.data ? { 'content-type': 'application/json' } : {}),
      },
      body: init.data ? JSON.stringify(init.data) : undefined,
    });
    const json = response.status === 204 ? {} : await response.json();
    return { status: response.status, ...json };
  }, { path, init });
}

async function inboxMessage(page, subject) {
  const folders = await api(page, '/mail/folders');
  const inbox = folders.data.find((item) => item.role === 'inbox');
  const deadline = Date.now() + 24000;
  while (Date.now() < deadline) {
    const list = await api(page, '/mail/messages?folder=' + inbox.id);
    const candidate = list.data.messages.find((item) => item.subject === subject);
    if (candidate) return (await api(page, '/mail/messages/' + candidate.id)).data;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('The local message did not reach the mailbox.');
}

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL });
try {
  const owner = await browser.newPage({ colorScheme });
  await signIn(owner, address('owner'), credential('bootstrap/owner'));
  const identity = (await api(owner, '/session')).data;
  if (identity.setupAvailable) {
    const enrolled = await api(owner, '/setup', { method: 'POST', csrf: identity.csrf, data: { token: credential('app/enrollment') } });
    assert.equal(enrolled.status, 204);
    await owner.reload();
  }
  const { data: domains } = await api(owner, '/admin/domains');
  const domainId = domains.find((item) => item.name === domain).id;
  const users = ['cc', 'bcc', 'paging'].map((kind) => ({ name: `${kind}-${suffix}`, password: randomBytes(24).toString('base64url') }));
  for (const user of users) {
    const created = await api(owner, '/admin/users', { method: 'POST', csrf: identity.csrf, data: {
      domainId, name: user.name, password: user.password, displayName: user.name, temporary: false,
    } });
    assert.equal(created.status, 201, created.error?.code);
  }

  const pagingUser = await browser.newPage({ colorScheme });
  await signIn(pagingUser, address(users[2].name), users[2].password);
  const pagingIdentity = (await api(pagingUser, '/session')).data;
  await pagingUser.getByRole('button', { name: 'Contacts', exact: true }).click();
  const pagingContacts = pagingUser.getByRole('dialog', { name: 'Contacts' });
  const manyContacts = Array.from({ length: 101 }, (_, index) => `Page contact ${index},page-${suffix}-${index}@${domain}`);
  const importedPage = await api(pagingUser, '/contacts/personal/import', { method: 'POST', csrf: pagingIdentity.csrf,
    data: { csv: ['Name,Email', ...manyContacts].join('\n') } });
  assert.equal(importedPage.status, 200);
  await pagingContacts.getByRole('button', { name: 'Close', exact: true }).click();
  await pagingUser.getByRole('button', { name: 'Contacts', exact: true }).click();
  await pagingContacts.getByRole('button', { name: 'Next contacts page' }).click();
  const lastPage = (await api(pagingUser, '/contacts?list=personal&offset=100')).data.entries;
  assert.equal(lastPage.length, 1);
  await pagingContacts.getByRole('button', { name: `Remove ${lastPage[0].name}`, exact: true }).click();
  await pagingContacts.getByRole('button', { name: 'Remove contact', exact: true }).click();
  await expect(pagingContacts.getByRole('button', { name: 'Previous contacts page' })).toHaveCount(0);
  await pagingUser.close();
  await owner.getByRole('button', { name: 'Contacts', exact: true }).click();
  const contacts = owner.getByRole('dialog', { name: 'Contacts' });
  await contacts.getByRole('button', { name: 'Add contact' }).click();
  const privateEmail = address('personal-' + suffix);
  await contacts.getByLabel('Name', { exact: true }).fill('مخاطب خصوصی ' + suffix);
  await contacts.getByLabel('Email', { exact: true }).fill(privateEmail);
  await contacts.getByRole('button', { name: 'Save contact' }).click();
  await expect(contacts.getByText(privateEmail, { exact: true })).toBeVisible();
  const personal = (await api(owner, '/contacts?list=personal')).data.entries.find((entry) => entry.email === privateEmail);
  const importedEmail = address('import-' + suffix);
  await contacts.getByLabel('Import contacts CSV').setInputFiles({ name: 'contacts.csv', mimeType: 'text/csv',
    buffer: Buffer.from(`\ufeffName,Email\r\n"مخاطب, جدید",${importedEmail}\r\nAlready present,${privateEmail}\r\n`) });
  await expect(contacts.getByRole('status')).toHaveText('Imported 1 contacts. 1 duplicates skipped.');
  await expect(contacts.getByText(importedEmail, { exact: true })).toBeVisible();

  await contacts.getByRole('button', { name: 'Shared directory' }).click();
  await contacts.getByRole('button', { name: 'Add contact' }).click();
  await contacts.getByLabel('Name', { exact: true }).fill('Shared recipient ' + suffix);
  await contacts.getByLabel('Email', { exact: true }).fill(address(users[0].name));
  await contacts.getByRole('button', { name: 'Save contact' }).click();
  await expect(contacts.getByText(address(users[0].name), { exact: true })).toBeVisible();
  await contacts.getByRole('button', { name: 'Close', exact: true }).click();
  const signature = 'امضا · Signature ' + suffix;
  await owner.getByRole('link', { name: 'Settings', exact: true }).click();
  await owner.getByRole('button', { name: 'Writing' }).click();
  await owner.getByRole('textbox', { name: 'Signature' }).fill(signature);
  await owner.getByRole('combobox', { name: 'Default message font', exact: true }).selectOption('tahoma');
  await owner.getByRole('button', { name: 'Save preferences' }).click();
  await expect(owner.getByText('Writing preferences saved.', { exact: true })).toBeVisible();
  await owner.getByRole('link', { name: 'Back to mail' }).click();

  const subject = 'Mail with inline image ' + suffix;
  await owner.getByRole('button', { name: 'Compose', exact: true }).click();
  let compose = owner.getByRole('dialog', { name: 'New message' });
  await expect(compose.getByLabel('Message body')).toHaveValue(`\n\n-- \n${signature}`);
  await expect(compose.getByRole('combobox', { name: 'Font', exact: true })).toHaveValue('tahoma');
  await compose.getByLabel('To', { exact: true }).fill(address('owner'));
  await compose.getByRole('button', { name: 'Cc', exact: true }).click();
  await compose.getByRole('button', { name: 'Bcc', exact: true }).click();
  await compose.getByRole('button', { name: 'Choose Cc from contacts', exact: true }).click();
  const picker = compose.getByRole('region', { name: 'Pick a contact' });
  await picker.getByRole('button', { name: 'Shared directory' }).click();
  await picker.getByRole('button', { name: 'Add ' + address(users[0].name), exact: true }).click();
  await compose.getByLabel('Bcc', { exact: true }).fill(address(users[1].name));
  await compose.getByLabel('Subject', { exact: true }).fill(subject);
  await compose.getByLabel('Message body').fill('سلام! Image check ' + suffix);
  await compose.getByLabel('Insert image', { exact: true }).setInputFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: png });
  await expect(compose.getByText('In message', { exact: true })).toBeVisible();
  const saving = owner.waitForResponse((response) => response.url().endsWith('/mail/drafts') && response.request().method() === 'POST');
  await compose.getByRole('button', { name: 'Save draft' }).click();
  const saved = await saving;
  assert.equal(saved.status(), 201, 'Image draft save failed');
  const { data: draft } = await saved.json();
  const mailDraft = (await api(owner, '/mail/messages/' + draft.id)).data;
  assert.equal(mailDraft.embedded[0].type, 'image/png');
  assert.match(mailDraft.markup, /cid:[^"]+@postcairn\.invalid/);
  await owner.getByRole('navigation', { name: 'Mail folders' }).getByRole('button', { name: /^Drafts/ }).click();
  await owner.getByRole('button', { name: new RegExp(subject) }).click();
  compose = owner.getByRole('dialog', { name: 'New message' });
  await expect(compose.getByText('In message', { exact: true })).toBeVisible();
  const sending = owner.waitForResponse((response) => response.url().endsWith('/mail/submit') && response.request().method() === 'POST');
  await compose.getByRole('button', { name: 'Send', exact: true }).click();
  const sent = await sending;
  assert.equal((await sent.json()).data.status, 'submitted');
  console.log('Personal contacts, shared directory, Cc/Bcc and inline image drafts verified');

  const copy = await browser.newPage({ colorScheme });
  await signIn(copy, address(users[0].name), users[0].password);
  const ccIdentity = (await api(copy, '/session')).data;
  assert.equal((await api(copy, '/mail/preferences')).data.signature, '');
  assert.equal((await api(copy, '/mail/preferences')).data.font, 'alexandria');
  assert.equal((await api(copy, '/contacts?list=personal')).data.entries.length, 0);
  assert.ok((await api(copy, '/contacts?list=directory')).data.entries.some((entry) => entry.email === address(users[0].name)));
  assert.equal((await api(copy, '/contacts/directory', { method: 'POST', csrf: ccIdentity.csrf, data: { name: 'Denied', email: address('denied') } })).status, 403);
  assert.equal((await api(copy, '/contacts/directory/import', { method: 'POST', csrf: ccIdentity.csrf, data: { csv: `Name,Email\nDenied,${address('denied')}` } })).status, 403);
  assert.equal((await api(copy, '/contacts/personal/' + personal.id, { method: 'DELETE', csrf: ccIdentity.csrf })).status, 404);
  const received = await inboxMessage(copy, subject);
  assert.equal((await api(copy, '/mail/messages/' + draft.id + '/conversation')).status, 404);
  assert.equal(received.cc[0].email, address(users[0].name));
  assert.ok(!received.bcc?.length, 'Bcc leaked to the Cc recipient.');
  await copy.reload();
  await copy.getByRole('button', { name: new RegExp(subject) }).click();
  await copy.getByRole('button', { name: 'Show formatted text' }).click();
  const image = copy.frameLocator('iframe[title="Formatted email"]').getByRole('img', { name: 'pixel.png' });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => element.naturalWidth)).toBe(1);
  const blind = await browser.newPage({ colorScheme });
  await signIn(blind, address(users[1].name), users[1].password);
  await inboxMessage(blind, subject);
  console.log('Inline PNG delivery, Bcc privacy and address book authorization verified');

  const away = { isEnabled: true, subject: 'Out of office ' + suffix, textBody: 'I am away · در دسترس نیستم', fromDate: null, toDate: null };
  const before = await api(copy, '/mail/auto-reply');
  assert.equal(before.status, 200);
  assert.equal(before.data.isEnabled, false);
  await copy.getByRole('link', { name: 'Settings', exact: true }).click();
  await copy.getByRole('button', { name: 'Automatic reply', exact: true }).click();
  const awayForm = copy.getByRole('region', { name: 'Automatic reply' });
  await awayForm.getByLabel('Send automatic replies').check();
  await awayForm.getByLabel('Reply subject').fill(away.subject);
  await awayForm.getByLabel('Reply message').fill(away.textBody);
  await awayForm.getByRole('button', { name: 'Save automatic reply' }).click();
  await expect(copy.getByText('Automatic reply saved.', { exact: true })).toBeVisible();
  const savedReply = await api(copy, '/mail/auto-reply');
  assert.equal(savedReply.data.textBody, away.textBody);
  assert.equal(savedReply.data.isEnabled, true);
  try {
    const sender = await api(owner, '/mail/submit', { method: 'POST', csrf: identity.csrf, idempotency: randomUUID(), data: {
      to: [{ email: address(users[0].name) }], cc: [], bcc: [], subject: 'Automatic reply check ' + suffix,
      body: 'Verification of the local automatic reply', direction: 'ltr', alignment: 'start',
    } });
    assert.equal(sender.data?.status, 'submitted', sender.error?.code);
    assert.match((await inboxMessage(owner, away.subject)).plain, /در دسترس نیستم/);
  } finally {
    const disabled = await api(copy, '/mail/auto-reply', { method: 'PUT', csrf: ccIdentity.csrf, data: { ...away, isEnabled: false } });
    assert.equal(disabled.status, 200);
    assert.equal((await api(copy, '/mail/auto-reply')).data.isEnabled, false);
  }
  console.log('Native automatic reply configuration, delivery and disablement verified');

  const storage = spawnSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-U', 'postcairn', '-d', 'postcairn',
    '-Atc', `SELECT sealed_contact FROM contacts WHERE id='${personal.id}'`], { encoding: 'utf8' });
  assert.equal(storage.status, 0);
  assert.match(storage.stdout.trim(), /^[\w-]{40,}$/);
  assert.ok(!storage.stdout.includes(privateEmail));
  console.log('Address book ciphertext verified in PostgreSQL');
} finally {
  await browser.close();
}
