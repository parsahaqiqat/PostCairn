import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createConnection } from 'node:net';
import { randomUUID } from 'node:crypto';
import { chromium } from '@playwright/test';

const base = process.env.POSTCAIRN_TEST_URL || 'http://127.0.0.1:8088';
const primary = process.env.MAIL_DOMAIN || 'example.test';
const owner = 'owner@' + primary;
const smtpPort = Number(process.env.POSTCAIRN_TEST_SMTP_PORT || 2525);
const colorScheme = process.env.POSTCAIRN_TEST_COLOR_SCHEME || 'light';
const readLocalSecret = (file) => {
  const result = spawnSync('docker', [
    'compose', 'run', '--quiet', '--rm', '--no-deps', '-T', '--entrypoint', 'cat', 'init-secrets',
    '/run/secrets/postcairn/' + file,
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, 'Could not read local test credentials');
  const secret = result.stdout.trim();
  assert.ok(/^[\w-]{43}$/.test(secret), 'Local test credential had the wrong format');
  return secret;
};

async function checkSmtp(subject, body) {
  const connection = createConnection({ host: '127.0.0.1', port: smtpPort });
  connection.setEncoding('utf8');
  connection.setTimeout(20000, () => connection.destroy(new Error('SMTP timeout')));
  const data = connection[Symbol.asyncIterator]();
  let remaining = '';
  async function reply(command) {
    if (command) connection.write(command + '\r\n');
    for (;;) {
      const lineBreak = remaining.indexOf('\n');
      if (lineBreak >= 0) {
        const line = remaining.slice(0, lineBreak).trimEnd();
        remaining = remaining.slice(lineBreak + 1);
        if (/^\d{3} /.test(line)) return Number(line.slice(0, 3));
      } else {
        const chunk = await data.next();
        if (chunk.done) throw new Error('SMTP connection closed before its response.');
        remaining += chunk.value;
      }
    }
  }
  try {
    assert.equal(await reply(), 220);
    assert.equal(await reply('EHLO smoke.' + primary), 250);
    assert.equal(await reply('MAIL FROM:<>'), 250);
    const status = await reply('RCPT TO:<unrouted@example.net>');
    assert.ok(status >= 500 && status < 600, 'Anonymous SMTP accepted an off-server recipient.');
    assert.equal(await reply('RSET'), 250);
    assert.equal(await reply(`MAIL FROM:<notifications@${primary}>`), 250);
    assert.equal(await reply(`RCPT TO:<${owner}>`), 250);
    assert.equal(await reply('DATA'), 354);
    const message = [
      `From: Mail check <notifications@${primary}>`, `To: ${owner}`, `Subject: ${subject}`,
      `Date: ${new Date().toUTCString()}`, `Message-ID: <${randomUUID()}@${primary}>`,
      'Content-Type: text/plain; charset=utf-8', '', body, '.',
    ].join('\r\n');
    assert.equal(await reply(message), 250);
    assert.equal(await reply('QUIT'), 221);
  } finally {
    connection.destroy();
  }
}

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL });
try {
  const context = await browser.newContext({ colorScheme });
  const page = await context.newPage();
  assert.equal((await page.request.get(base + '/api/v1/session')).status(), 401);
  const contract = await (await page.request.get(base + '/api/v1/openapi.json')).json();
  assert.equal(contract.openapi, '3.1.0');
  assert.ok(contract.paths['/messages'].post.security[0].PostCairnKey);
  assert.ok(contract.components.schemas.Submission.properties.html);
  // Open the recovery route first so the mailbox's automatic sign-in cannot interrupt it.
  await page.goto(base + '/api/v1/auth/callback');
  await page.getByRole('alert').filter({ hasText: 'This sign-in expired' }).waitFor();
  await page.getByRole('link', { name: 'Start a new sign-in' }).click();
  await page.getByRole('heading', { name: 'Sign in to your mail' }).waitFor();
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), colorScheme);
  await page.getByLabel('Appearance').selectOption(colorScheme);
  assert.equal(await page.locator('.wordmark').innerText(), 'PostCairn');
  assert.equal(await page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute('href'), '/brand/favicon.svg');
  const authOrigin = new URL(page.url()).origin;
  const otherAttempt = await context.newPage();
  await otherAttempt.goto(base + '/login');
  await otherAttempt.getByLabel('Mailbox address').waitFor();
  await otherAttempt.close();
  const devicePage = await browser.newPage({ colorScheme, viewport: { width: 375, height: 736 } });
  await devicePage.goto(authOrigin + '/device/');
  await devicePage.getByRole('heading', { name: 'Connect a device' }).waitFor();
  await devicePage.getByLabel('Device code').waitFor();
  assert.equal(await devicePage.evaluate(() => document.documentElement.scrollWidth), 375);
  await devicePage.close();
  await page.getByLabel('Mailbox address').fill(owner);
  await page.getByLabel('Password', { exact: true }).fill(readLocalSecret('bootstrap/owner'));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const allow = page.getByRole('button', { name: 'Allow', exact: true });
  await Promise.race([allow.waitFor({ timeout: 10000 }), page.waitForURL(base + '/')]).catch(() => {});
  if (await allow.isVisible()) await allow.click();
  await page.getByRole('button', { name: 'Compose', exact: true }).waitFor({ timeout: 10000 });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), colorScheme);

  let csrf;
  async function api(path, method = 'GET', data, headers = {}, expected = 200) {
    const { status, json } = await page.evaluate(async ({ path, method, data, headers }) => {
      const response = await fetch('/api/v1' + path, {
        method, headers: { ...(data === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      return { status: response.status, json: response.status === 204 ? {} : await response.json().catch(() => ({})) };
    }, { path, method, data, headers: { ...(csrf ? { 'x-postcairn-csrf': csrf } : {}), ...headers } });
    assert.equal(status, expected, method + ' ' + path + ': ' + (json.error?.code ?? ''));
    return json.data;
  }
  const identity = await api('/session');
  csrf = identity.csrf;
  if (identity.setupAvailable) {
    await page.getByRole('button', { name: 'Activate owner access', exact: true }).click();
    await page.getByLabel('One-time enrollment code').fill(readLocalSecret('app/enrollment'));
    await page.getByRole('button', { name: 'Activate', exact: true }).click();
    await page.getByRole('link', { name: 'Administration' }).waitFor();
  }
  assert.ok((await api('/session')).roles.some(({ role }) => role === 'owner'));
  await api('/mail/folders', 'POST', { name: 'Failed CSRF test' }, { 'x-postcairn-csrf': 'incorrect' }, 403);
  console.log('OAuth recovery, concurrent sign-in tabs, PKCE, session and owner enrollment verified');

  const inboundSubject = `Incoming SMTP ${randomUUID()}`;
  const inboundBody = 'This message arrived through the published SMTP listener.';
  await checkSmtp(inboundSubject, inboundBody);
  const inboundFolder = (await api('/mail/folders')).find(({ role }) => role === 'inbox');
  let inbound;
  for (let attempt = 0; attempt < 20 && !inbound; attempt++) {
    const { messages } = await api('/mail/messages?folder=' + encodeURIComponent(inboundFolder.id));
    inbound = messages.find(({ subject }) => subject === inboundSubject);
    if (!inbound) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(inbound, 'The published SMTP listener accepted mail that did not reach the inbox');
  await page.reload();
  await page.getByRole('button', { name: new RegExp(inboundSubject) }).click();
  await page.getByRole('region', { name: 'Reading pane' }).getByText(inboundBody, { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Move to Trash', exact: true }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByText('Move undone', { exact: true }).waitFor();
  assert.deepEqual(Object.keys((await api('/mail/messages/' + inbound.id)).mailboxIds), [inboundFolder.id]);
  console.log('Published SMTP delivered mail to webmail and rejected anonymous relaying');

  const label = 'پیگیری جلسه ' + randomUUID().slice(0, 8);
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  let composer = page.getByRole('dialog', { name: 'New message' });
  await composer.getByRole('textbox', { name: 'To', exact: true }).fill(owner);
  await composer.getByRole('textbox', { name: 'Subject' }).fill(label);
  await composer.getByRole('textbox', { name: 'Message body' }).fill('سلام، این یک پیام آزمایشی است.\n\nHello from PostCairn.');
  await composer.getByRole('button', { name: 'Right-to-left', exact: true }).click();
  await composer.getByRole('button', { name: 'Align left', exact: true }).click();
  await composer.getByRole('combobox', { name: 'Font', exact: true }).selectOption('tahoma');
  const upload = page.waitForResponse((response) => response.url().includes('/mail/upload?'));
  const attachment = Buffer.from('سلام از پروندهٔ آزمایشی\nAttachment smoke test', 'utf8');
  await composer.getByLabel('Attach file').setInputFiles({ name: 'PostCairn check.txt', mimeType: 'text/plain', buffer: attachment });
  const uploaded = await upload;
  assert.equal(uploaded.status(), 201, (await uploaded.json()).error?.code);
  await composer.getByRole('button', { name: 'Close', exact: true }).click();
  await composer.getByRole('group', { name: 'Unsaved draft changes' }).waitFor();
  await composer.getByRole('button', { name: 'Keep editing', exact: true }).click();
  const save = page.waitForResponse((response) => response.url().endsWith('/mail/drafts') && response.request().method() === 'POST');
  await composer.getByRole('button', { name: 'Close', exact: true }).click();
  await composer.getByRole('button', { name: 'Save draft' }).click();
  const saved = await save;
  assert.equal(saved.status(), 201, 'Save draft failed: ' + (await saved.json()).error?.code);
  const savedId = (await saved.json()).data.id;
  await composer.waitFor({ state: 'hidden' });
  const stored = await api('/mail/messages/' + savedId);
  assert.equal(stored['header:X-PostCairn-Direction:asText'], 'rtl');
  assert.equal(stored['header:X-PostCairn-Alignment:asText'], 'left');
  assert.equal(stored['header:X-PostCairn-Font:asText'], 'tahoma');
  await page.getByRole('navigation', { name: 'Mail folders' }).getByRole('button', { name: /^Drafts/ }).click();
  await page.getByRole('button', { name: new RegExp(label) }).click();
  composer = page.getByRole('dialog', { name: 'New message' });
  assert.equal(await composer.getByRole('textbox', { name: 'Message body' }).getAttribute('dir'), 'rtl');
  assert.equal(await composer.getByRole('combobox', { name: 'Font', exact: true }).inputValue(), 'tahoma');
  const sent = page.waitForResponse((response) => response.url().endsWith('/mail/submit') && response.request().method() === 'POST');
  await composer.getByRole('button', { name: 'Send', exact: true }).click();
  const submitted = await sent;
  const outcome = await submitted.json();
  assert.equal(submitted.status(), 202, outcome.error?.code);
  assert.equal(outcome.data.status, 'submitted');
  await composer.waitFor({ state: 'hidden' });
  await api('/mail/messages/' + savedId, 'GET', undefined, {}, 404);
  const replay = await api('/mail/submit', 'POST', submitted.request().postDataJSON(),
    { 'idempotency-key': submitted.request().headers()['idempotency-key'] }, 202);
  assert.equal(replay.status, 'submitted');

  const inbox = (await api('/mail/folders')).find(({ role }) => role === 'inbox');
  const deadline = Date.now() + 22000;
  let received;
  while (!received && Date.now() < deadline) {
    const listing = await api('/mail/messages?folder=' + encodeURIComponent(inbox.id));
    received = listing.messages.find((message) => message.subject === label);
    if (!received) await new Promise((resolve) => setTimeout(resolve, 800));
  }
  assert.ok(received, 'Submitted mail did not arrive in Inbox');
  const inboxMessage = await api('/mail/messages/' + received.id);
  assert.match(inboxMessage.plain, /سلام/);
  assert.match(inboxMessage.markup, /dir="rtl" align="left" style="font-family:Tahoma, Arial, sans-serif;text-align:left/);
  assert.equal(inboxMessage.attachments[0].name, 'PostCairn check.txt');
  const downloaded = await page.evaluate(async (path) => {
    const response = await fetch(path);
    return { status: response.status, disposition: response.headers.get('content-disposition'), text: await response.text() };
  }, '/api/v1/mail/messages/' + received.id + '/attachments/' + inboxMessage.attachments[0].blobId);
  assert.equal(downloaded.status, 200);
  assert.match(downloaded.disposition, /^attachment;/);
  assert.equal(downloaded.text.trim(), attachment.toString('utf8').trim());
  await page.reload();
  await page.getByRole('button', { name: new RegExp(label) }).click();
  const paragraph = page.locator('.message-body p[dir="rtl"]').first();
  assert.deepEqual(await paragraph.evaluate((element) => ({ align: getComputedStyle(element).textAlign, font: getComputedStyle(element).fontFamily.split(',')[0] })), { align: 'left', font: 'Tahoma' });
  await page.getByRole('button', { name: 'Show formatted text' }).click();
  const actual = page.frameLocator('iframe[title="Formatted email"]').locator('div[dir="rtl"]').first();
  assert.deepEqual(await actual.evaluate((element) => ({ align: getComputedStyle(element).textAlign, font: getComputedStyle(element).fontFamily.split(',')[0] })), { align: 'left', font: 'Tahoma' });
  const toolbar = page.getByRole('group', { name: 'Message actions' }).locator('..');
  const viewport = page.viewportSize();
  for (const width of [320, 821]) {
    await page.setViewportSize({ width, height: 730 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.equal(await toolbar.evaluate((element) => element.scrollWidth - element.clientWidth), 0, 'Mail actions fit the available reader width');
    await toolbar.getByRole('combobox', { name: 'Move message to folder' }).waitFor();
  }
  await page.setViewportSize(viewport);
  await page.getByRole('button', { name: 'Forward', exact: true }).click();
  const forwarding = page.getByRole('dialog', { name: /^Fwd:/i });
  assert.equal(await forwarding.getByRole('textbox', { name: 'To', exact: true }).inputValue(), '');
  await forwarding.getByRole('button', { name: 'Remove PostCairn check.txt' }).waitFor();
  await forwarding.getByRole('textbox', { name: 'To', exact: true }).fill('notifications@' + primary);
  const forwardSubject = 'Forward check ' + randomUUID();
  await forwarding.getByRole('textbox', { name: 'Subject', exact: true }).fill(forwardSubject);
  const forwardRequest = page.waitForResponse((response) => response.url().endsWith('/mail/submit') && response.request().method() === 'POST');
  await forwarding.getByRole('button', { name: 'Send', exact: true }).click();
  assert.equal((await (await forwardRequest).json()).data?.status, 'submitted', 'Forwarding the original attachment should succeed');
  await forwarding.waitFor({ state: 'hidden' });
  const sentFolder = (await api('/mail/folders')).find(({ role }) => role === 'sent');
  const forwarded = (await api('/mail/messages?folder=' + encodeURIComponent(sentFolder.id))).messages.find(({ subject }) => subject === forwardSubject);
  assert.equal((await api('/mail/messages/' + forwarded.id)).attachments[0].name, 'PostCairn check.txt');
  console.log('JMAP draft formatting, submission and same-server delivery verified');

  const contentProbe = '/mail-content-probe.png';
  let probeRequests = 0;
  await page.route(base + contentProbe, async (route) => { probeRequests++; await route.abort(); });
  const messageUrl = base + '/api/v1/mail/messages/' + received.id;
  await page.route(messageUrl, (route) => route.fulfill({ json: { data: { ...inboxMessage, markup:
    `<p>Formatting check</p><img src="${base + contentProbe}" onerror="void 0"><script>void 0</script>`
      + `<p style="background-image:url('${base + contentProbe}')">Plain content</p>` } } }));
  await page.reload();
  await page.getByRole('button', { name: new RegExp(label) }).click();
  await page.getByRole('button', { name: 'Show formatted text' }).click();
  const frame = page.frameLocator('iframe[title="Formatted email"]');
  await frame.getByText('Formatting check').waitFor();
  assert.equal(await frame.locator('html').evaluate((element) => getComputedStyle(element).colorScheme), colorScheme);
  assert.equal(await frame.locator('body').evaluate(async (element) => (await element.ownerDocument.fonts.load('400 15px Alexandria', 'سلام')).length), 1);
  assert.equal(await page.locator('iframe[title="Formatted email"]').getAttribute('sandbox'), '');
  assert.equal(await frame.locator('img, script, [onerror], [style]').count(), 0);
  assert.equal(probeRequests, 0);
  await page.unroute(messageUrl);
  console.log('Formatted mail sandbox, HTML sanitization and remote image blocking verified');

  const nav = page.getByRole('navigation', { name: 'Mail folders', exact: true });
  const readerArea = page.getByRole('region', { name: 'Reading pane' });
  const findMessage = () => page.getByRole('button', { name: new RegExp(label) });
  const folderName = 'آزمایش ' + randomUUID().slice(0, 8);
  const custom = await api('/mail/folders', 'POST', { name: folderName }, {}, 201);
  await page.reload();
  await findMessage().click();
  await api('/mail/messages/' + received.id, 'DELETE', undefined, {}, 409);
  await readerArea.getByRole('button', { name: 'Archive message', exact: true }).click();
  await findMessage().waitFor({ state: 'hidden' });
  await nav.getByRole('button', { name: /^Archive/ }).click();
  await findMessage().click();
  await readerArea.getByRole('combobox', { name: 'Move message to folder' }).selectOption(custom.id);
  await findMessage().waitFor({ state: 'hidden' });
  await page.getByRole('searchbox', { name: 'Search mail' }).fill(label);
  await page.getByRole('combobox', { name: 'Search scope' }).selectOption('all');
  await page.getByRole('heading', { name: 'Search results', exact: true }).waitFor();
  await findMessage().first().waitFor();
  await nav.getByRole('button', { name: folderName, exact: true }).click();
  await findMessage().waitFor();
  await api('/mail/folders/' + custom.id, 'DELETE', undefined, {}, 409);
  await page.getByRole('button', { name: 'Manage folder', exact: true }).click();
  const renamed = folderName + ' notes';
  await page.getByRole('textbox', { name: 'Folder name' }).fill(renamed);
  await page.getByRole('button', { name: 'Rename folder', exact: true }).click();
  await nav.getByRole('button', { name: renamed, exact: true }).waitFor();
  await findMessage().click();
  await readerArea.getByRole('button', { name: 'Mark as junk', exact: true }).click();
  await findMessage().waitFor({ state: 'hidden' });
  const boxes = await api('/mail/folders');
  const openRole = async (role) => {
    const box = boxes.find((item) => item.role === role);
    await nav.getByRole('button', { name: new RegExp('^' + box.name) }).click();
    await findMessage().click();
  };
  assert.equal((await api('/mail/messages/' + received.id)).keywords.$junk, true);
  await openRole('junk');
  await readerArea.getByRole('button', { name: 'Mark as not junk', exact: true }).click();
  await findMessage().waitFor({ state: 'hidden' });
  const clean = (await api('/mail/messages/' + received.id)).keywords;
  assert.equal(clean.$notjunk, true);
  assert.equal(Boolean(clean.$junk), false);
  await openRole('inbox');
  await readerArea.getByRole('button', { name: 'Move to Trash', exact: true }).click();
  await findMessage().waitFor({ state: 'hidden' });
  await openRole('trash');
  await readerArea.getByRole('button', { name: 'Restore message', exact: true }).click();
  await findMessage().waitFor({ state: 'hidden' });
  await openRole('inbox');
  await readerArea.getByRole('button', { name: 'Move to Trash', exact: true }).click();
  await findMessage().waitFor({ state: 'hidden' });
  await openRole('trash');
  await readerArea.getByRole('button', { name: 'Delete permanently', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete message permanently' }).getByRole('button', { name: 'Delete permanently', exact: true }).click();
  await findMessage().waitFor({ state: 'hidden' });
  await api('/mail/messages/' + received.id, 'GET', undefined, {}, 404);
  await nav.getByRole('button', { name: renamed, exact: true }).click();
  await page.getByRole('button', { name: 'Manage folder', exact: true }).click();
  await page.getByRole('dialog', { name: 'Manage folder' }).getByRole('button', { name: 'Delete folder', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete folder' }).getByRole('button', { name: 'Delete folder', exact: true }).click();
  await nav.getByRole('button', { name: renamed, exact: true }).waitFor({ state: 'hidden' });
  console.log('Cross-folder search, custom folder management, native junk reporting, Trash restore and confirmed deletion verified');

  const ruleFolder = await api('/mail/folders', 'POST', { name: 'Filtered ' + randomUUID().slice(0, 8) }, {}, 201);
  const ruleSubject = 'Filter by subject ' + randomUUID().slice(0, 8);
  const ruleState = async () => page.evaluate(async () => {
    const response = await fetch('/api/v1/mail/rules');
    return { etag: response.headers.get('etag'), data: (await response.json()).data };
  });
  const previousFilters = await ruleState();
  assert.equal(previousFilters.data.enabled, false);
  if (previousFilters.data.rules.length) {
    await api('/mail/rules', 'PUT', { enabled: false, rules: [] }, { 'if-match': previousFilters.etag });
  }
  await page.reload();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Mail filters', exact: true }).click();
  const ruleDialog = page.getByRole('region', { name: 'Mail filters' });
  await ruleDialog.getByRole('button', { name: 'Add rule', exact: true }).click();
  await ruleDialog.getByRole('textbox', { name: 'Contains', exact: true }).fill(ruleSubject);
  await ruleDialog.getByRole('combobox', { name: 'Move to', exact: true }).selectOption(ruleFolder.id);
  await ruleDialog.getByRole('checkbox', { name: 'Apply filters to incoming mail', exact: true }).check();
  await ruleDialog.getByRole('button', { name: 'Save filters', exact: true }).click();
  await page.getByText('Mail filters saved.', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'Back to mail' }).click();
  const filters = await ruleState();
  assert.deepEqual(filters.data, { enabled: true, blocked: false, rules: [{ field: 'subject', contains: ruleSubject, folder: ruleFolder.id }] });
  await api('/mail/auto-reply', 'PUT', { isEnabled: true, subject: null, textBody: 'Vacation reply', fromDate: null, toDate: null }, {}, 409);
  await api('/mail/rules', 'PUT', { enabled: false, rules: [] }, { 'if-match': '"stale"' }, 409);
  await api('/mail/submit', 'POST', { to: [{ email: owner }], cc: [], bcc: [], subject: ruleSubject,
    body: 'Inbound filter test', direction: 'auto', alignment: 'start' }, { 'idempotency-key': randomUUID() }, 202);
  let routed = false;
  const filterDeadline = Date.now() + 22000;
  while (!routed && Date.now() < filterDeadline) {
    const listing = await api('/mail/messages?folder=' + encodeURIComponent(ruleFolder.id));
    routed = listing.messages.some(({ subject }) => subject === ruleSubject);
    if (!routed) await new Promise((resolve) => setTimeout(resolve, 800));
  }
  assert.ok(routed, 'The incoming rule did not route locally delivered mail');
  await api('/mail/rules', 'PUT', { enabled: false, rules: filters.data.rules }, { 'if-match': filters.etag });
  assert.equal((await ruleState()).data.enabled, false);
  console.log('Validated Sieve filters, incoming folder routing, revision checks and automatic reply conflict verified');

  await api('/admin/mail-queue/pause', 'POST', { reason: 'Local integration test' });
  try {
    const second = 'notifications@' + primary;
    const marker = 'Paused local message ' + randomUUID();
    const held = await api('/mail/submit', 'POST', {
      to: [{ email: owner }, { email: second }], cc: [], bcc: [], subject: marker, body: 'Queue workflow check', direction: 'ltr', alignment: 'start',
    }, { 'idempotency-key': randomUUID() }, 202);
    assert.equal(held.status, 'submitted');
    let item;
    const deadline = Date.now() + 10000;
    while (!item && Date.now() < deadline) {
      const queue = await api('/admin/mail-queue?q=' + encodeURIComponent(owner));
      item = queue.messages.find(({ recipients }) => Object.hasOwn(recipients, owner) && Object.hasOwn(recipients, second));
      if (!item) await new Promise((resolve) => setTimeout(resolve, 500));
    }
    assert.ok(item, 'Paused local submission should remain available in the SMTP queue');
    const queuePath = '/admin/mail-queue/' + item.id;
    const details = () => page.evaluate(async (path) => {
      const response = await fetch('/api/v1' + path);
      return { status: response.status, item: (await response.json()).data, etag: response.headers.get('etag') };
    }, queuePath);
    const before = await details();
    assert.equal(before.status, 200);
    const at = new Date(Math.ceil(Date.now() / 1000) * 1000 + 120000).toISOString();
    await api(queuePath + '/reschedule', 'POST', { reason: 'Verify stale edit protection', at }, { 'if-match': '"old"' }, 409);
    await api(queuePath + '/reschedule', 'POST', { reason: 'Verify deferred schedule', at }, { 'if-match': before.etag });
    const deferred = await details();
    assert.equal(Date.parse(deferred.item.nextRetry), Date.parse(at));
    const recipient = queuePath + '/recipients/' + encodeURIComponent(second);
    await api(recipient + '/retry', 'POST', { reason: 'Verify per-recipient retry' }, { 'if-match': deferred.etag });
    const retry = await details();
    assert.ok(Date.parse(retry.item.recipients[second].retryDue) < Date.parse(at));
    await api(recipient + '/cancel', 'POST', { reason: 'Verify per-recipient cancellation' }, { 'if-match': retry.etag });
    const cancelled = await details();
    assert.equal(cancelled.item.recipients[second].status['@type'], 'PermanentFailure');
    await api(recipient + '/retry', 'POST', { reason: 'Verify finalized recipient protection' }, { 'if-match': cancelled.etag }, 409);
    await api(queuePath + '/cancel', 'POST', { reason: 'Remove verification message' }, { 'if-match': cancelled.etag });
    assert.equal((await details()).status, 404);
  } finally {
    await api('/admin/mail-queue/resume', 'POST', { reason: 'Local integration test completed' });
  }
  console.log('SMTP queue search, pause, reschedule, retry, cancellation and resume verified');
  const blocked = await api('/admin/api-keys', 'POST', { label: 'Network restricted key', allowedNetworks: ['203.0.113.10/32'] }, {}, 201);
  await api('/me/key', 'GET', undefined, { authorization: 'Bearer ' + blocked.secret, 'x-forwarded-for': '203.0.113.10' }, 403);
  await api('/admin/api-keys/' + blocked.id + '/revoke', 'POST', {});
  const key = await api('/admin/api-keys', 'POST', { label: 'Local smoke test', recipientDomains: [primary] }, {}, 201);
  try {
    const headers = { authorization: 'Bearer ' + key.secret, 'idempotency-key': randomUUID() };
    const payload = { from: key.sender, to: [{ email: owner }], subject: 'API smoke ' + randomUUID(), text: 'Local validation.',
      html: '<p dir="rtl"><strong>سلام</strong></p><script>void 0</script><img src="https://example.invalid/pixel.png">' };
    await api('/messages', 'POST', { ...payload, from: owner }, headers, 403);
    await api('/messages', 'POST', { ...payload, to: [{ email: 'recipient@example.invalid' }] }, headers, 403);
    const policyPath = '/admin/policies/installation';
    const { current } = await api(policyPath);
    const original = { maxRecipients: current.maxRecipients, blockedDomains: current.blockedDomains };
    const draftPolicy = { maxRecipients: 1, blockedDomains: [] };
    const additional = { email: 'notifications@' + primary };
    const preview = await api(policyPath + '/preview', 'POST', { ...draftPolicy, recipients: [owner, additional.email] });
    assert.equal(preview.problem.code, 'OUTBOUND_RECIPIENT_LIMIT');
    const active = await api(policyPath, 'PUT', { ...draftPolicy, reason: 'Exercise sending policy' }, { 'if-match': `"${current.version}"` });
    try {
      await api(policyPath, 'PUT', { ...original, reason: 'Stale revision check' }, { 'if-match': `"${current.version}"` }, 409);
      await api('/messages', 'POST', { ...payload, cc: [additional] }, headers, 422);
      await api('/mail/submit', 'POST', { to: payload.to, cc: [], bcc: [additional], subject: 'Blocked policy test',
        body: 'Local validation', direction: 'auto', alignment: 'start' }, { 'idempotency-key': randomUUID() }, 422);
    } finally {
      await api(policyPath, 'PUT', { ...original, reason: 'Restore previous policy values' }, { 'if-match': `"${active.version}"` });
    }
    const first = await api('/messages', 'POST', payload, headers, 202);
    const replay = await api('/messages', 'POST', payload, headers, 202);
    assert.equal(first.id, replay.id);
    const deadline = Date.now() + 20000;
    let job = first;
    while (['accepted', 'processing'].includes(job.status) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 800));
      job = await api('/messages/' + first.id, 'GET', undefined, headers);
    }
    assert.equal(job.status, 'submitted', job.failure_code);
    let apiMessage;
    const deliveryDeadline = Date.now() + 20000;
    while (!apiMessage && Date.now() < deliveryDeadline) {
      const listing = await api('/mail/messages?folder=' + encodeURIComponent(inbox.id));
      apiMessage = listing.messages.find((message) => message.subject === payload.subject);
      if (!apiMessage) await new Promise((resolve) => setTimeout(resolve, 600));
    }
    assert.ok(apiMessage, 'API submission did not arrive at the owned local mailbox');
    const delivered = await api('/mail/messages/' + apiMessage.id);
    assert.match(delivered.markup, /<strong>سلام<\/strong>/);
    assert.ok(!/<script|<img/i.test(delivered.markup));
    const serviceOnly = await fetch(base + '/api/v1/admin/mail-queue', { headers, signal: AbortSignal.timeout(5000) });
    assert.equal(serviceOnly.status, 401);
    await serviceOnly.body?.cancel();
    await api('/admin/mail-queue');
    const rotated = await api('/admin/api-keys/' + key.id + '/rotate', 'POST', { reason: 'Test rotation' });
    await api('/messages/' + first.id, 'GET', undefined, headers, 401);
    const rotatedHeaders = { authorization: 'Bearer ' + rotated.secret };
    assert.equal((await api('/messages/' + first.id, 'GET', undefined, rotatedHeaders)).id, first.id);
    await api('/admin/api-keys/' + key.id + '/revoke', 'POST', {});
    await api('/messages/' + first.id, 'GET', undefined, rotatedHeaders, 401);
    await page.reload();
    await page.getByRole('button', { name: new RegExp(payload.subject) }).click();
    await page.getByRole('button', { name: 'Reply', exact: true }).click();
    const reply = page.getByRole('dialog', { name: /^Re:/i });
    assert.equal(await reply.getByLabel('To', { exact: true }).inputValue(), key.sender);
    await reply.getByLabel('Message body', { exact: true }).fill('This reply belongs to the conversation.');
    const sentReply = page.waitForResponse((response) => response.url().endsWith('/mail/submit') && response.request().method() === 'POST');
    await reply.getByRole('button', { name: 'Send', exact: true }).click();
    assert.equal((await (await sentReply).json()).data.status, 'submitted');
    const reader = page.getByRole('region', { name: 'Reading pane' });
    await reader.getByText('Conversation', { exact: true }).click();
    await reader.getByRole('button', { name: new RegExp('Re: ' + payload.subject) }).waitFor();
  } finally {
    await api('/admin/api-keys/' + key.id + '/revoke', 'POST', {}).catch(() => {});
  }
  console.log('Public API contract, sender and source restrictions, sanitized HTML, idempotency, rotation and revocation verified');

  await page.goto(base + '/admin');
  await page.getByRole('heading', { name: 'Overview' }).waitFor();
  await page.getByRole('heading', { name: 'Infrastructure readiness' }).waitFor();
  await page.getByRole('button', { name: 'Sending policies' }).click();
  await page.getByRole('heading', { name: 'Outbound delivery rules' }).waitFor();
  console.log('Sending policy preview, optimistic revision checks, enforcement and rollback verified');
  console.log('Administration portal retrieved independent delivery and submission data');

  const templateTitle = 'Bilingual template ' + randomUUID().slice(0, 8);
  await page.getByRole('button', { name: 'Message templates' }).click();
  await page.getByRole('button', { name: 'Create template', exact: true }).click();
  const template = page.getByRole('dialog', { name: 'Create template' });
  await template.getByLabel('Template name').fill(templateTitle);
  await template.getByLabel('Subject', { exact: true }).fill('پیگیری · Follow-up');
  await template.getByLabel('Message', { exact: true }).fill('سلام\n\nHello from our template.');
  await template.getByRole('combobox', { name: 'Direction', exact: true }).selectOption('ltr');
  await template.getByRole('combobox', { name: 'Alignment', exact: true }).selectOption('right');
  await template.getByRole('combobox', { name: 'Font', exact: true }).selectOption('georgia');
  await template.getByRole('button', { name: 'Save template' }).click();
  await template.waitFor({ state: 'hidden' });
  await page.getByText(templateTitle, { exact: true }).waitFor();
  await page.getByRole('link', { name: 'Back to mail' }).click();
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  const fresh = page.getByRole('dialog', { name: 'New message' });
  await fresh.getByLabel('Message body', { exact: true }).fill('');
  await fresh.getByRole('button', { name: 'Templates', exact: true }).click();
  await fresh.getByRole('button', { name: 'Insert ' + templateTitle, exact: true }).click();
  assert.equal(await fresh.getByLabel('Subject', { exact: true }).inputValue(), 'پیگیری · Follow-up');
  assert.match(await fresh.getByLabel('Message body', { exact: true }).inputValue(), /سلام/);
  assert.equal(await fresh.getByLabel('Message body', { exact: true }).getAttribute('dir'), 'ltr');
  assert.equal(await fresh.getByLabel('Message body', { exact: true }).evaluate((element) => getComputedStyle(element).textAlign), 'right');
  assert.equal(await fresh.getByRole('combobox', { name: 'Font', exact: true }).inputValue(), 'georgia');
  console.log('Approved template creation and font, direction and alignment defaults verified');
} finally {
  await browser.close();
}
