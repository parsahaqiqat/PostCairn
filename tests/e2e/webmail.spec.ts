import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('uses the PostCairn palette and visible focus in system and explicit themes', async ({ page }, project) => {
  await page.goto('/');
  const compose = page.getByRole('button', { name: 'Compose', exact: true }).first();
  const theme = project.project.name;
  await expect.poll(() => page.locator('html').evaluate((element) => getComputedStyle(element).colorScheme)).toBe(theme);
  const contrast = await compose.evaluate((button) => {
    const style = getComputedStyle(button);
    function luminance(rgb: string) {
      const [r = 0, g = 0, b = 0] = (rgb.match(/[\d.]+/g) ?? []).map((value) => {
        const channel = Number(value) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return .2126 * r + .7152 * g + .0722 * b;
    }
    const colors = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => b - a);
    return ((colors[0] ?? 0) + .05) / ((colors[1] ?? 0) + .05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await page.getByRole('button', { name: 'Theme preferences' }).click();
  const other = theme === 'light' ? 'Dark' : 'Light';
  await page.getByRole('radio', { name: other, exact: true }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', other.toLowerCase());
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', other.toLowerCase());
  await page.emulateMedia({ forcedColors: 'active' });
  const active = page.locator('.folder-nav [aria-current="page"]').first();
  await expect(active).toHaveCSS('outline-style', 'solid');
});

test('keeps Persian and English body direction separate from physical alignment', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  const composer = page.getByRole('dialog', { name: 'New message' });
  const body = composer.getByRole('textbox', { name: 'Message body' });
  await expect(body).toHaveCSS('font-family', /^Alexandria, "Alexandria Local"/);
  const recipient = composer.getByRole('textbox', { name: 'To', exact: true });
  await recipient.fill('nima@example.invalid');
  await recipient.press('Enter');
  await expect(composer).toBeVisible();
  await expect(composer.getByRole('button', { name: 'Remove nima@example.invalid' })).toBeVisible();
  const text = 'سلام نیما، جلسه فردا برگزار می‌شود.\n\nPlease bring the release checklist. <Review>';
  await composer.getByRole('textbox', { name: 'Subject' }).fill('پیگیری جلسه');
  await body.fill(text);
  await expect(body).toHaveAttribute('dir', 'auto');
  await expect(body).toHaveCSS('direction', 'rtl');

  await composer.getByRole('button', { name: 'Align right', exact: true }).click();
  await composer.getByRole('button', { name: 'Left-to-right', exact: true }).click();
  await expect(body).toHaveCSS('direction', 'ltr');
  await expect(body).toHaveCSS('text-align', 'right');
  await composer.getByRole('button', { name: 'Right-to-left', exact: true }).click();
  await composer.getByRole('button', { name: 'Align left', exact: true }).click();
  await composer.getByRole('combobox', { name: 'Font', exact: true }).selectOption('tahoma');
  await expect(body).toHaveCSS('direction', 'rtl');
  await expect(body).toHaveCSS('text-align', 'left');
  await expect(body).toHaveCSS('font-family', /^Tahoma/);

  await composer.getByRole('button', { name: 'Save draft' }).click();
  await page.getByRole('navigation', { name: 'Mail folders' }).getByRole('button', { name: /^Drafts/ }).click();
  await page.getByRole('button', { name: /پیگیری جلسه/ }).click();
  await expect(body).toHaveValue(text);
  await expect(body).toHaveAttribute('dir', 'rtl');
  await expect(body).toHaveCSS('text-align', 'left');
  await expect(composer.getByRole('combobox', { name: 'Font', exact: true })).toHaveValue('tahoma');

  const downloaded = page.waitForEvent('download');
  await composer.getByRole('button', { name: 'Download .eml' }).click();
  const file = await downloaded;
  const eml = await readFile(await file.path(), 'utf8');
  const encodedHtml = eml.match(/Content-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]+?)\r\n--postcairn-/)?.[1];
  expect(encodedHtml).toBeDefined();
  const html = Buffer.from(encodedHtml ?? '', 'base64').toString('utf8');
  expect(html).toContain('<div dir="rtl" align="left" style="font-family:Tahoma, Arial, sans-serif;text-align:left;white-space:pre-wrap">سلام نیما،');
  expect(html).toContain('checklist. &lt;Review&gt;');
});

test('switches between message list, reading pane, folders and composer on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Inbox' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Reading pane' })).toBeHidden();
  await page.getByRole('button', { name: /November release notes/ }).click();
  await expect(page.getByRole('heading', { name: 'November release notes' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Inbox' })).toBeHidden();

  await page.getByRole('button', { name: 'Reply all' }).click();
  const composer = page.getByRole('dialog', { name: /^Re:/i });
  await expect(composer.getByRole('textbox', { name: 'To', exact: true })).toHaveValue('darya@example.invalid');
  await expect(composer.getByRole('textbox', { name: 'Cc', exact: true })).toHaveValue('leila@example.invalid');
  await composer.getByRole('button', { name: 'Save draft' }).click();
  await page.getByRole('button', { name: 'Back to messages' }).click();
  await page.getByRole('button', { name: 'Open folders' }).click();
  await page.getByRole('dialog', { name: 'Mail folders' }).getByRole('button', { name: /^Drafts/ }).click();
  await expect(page.getByRole('button', { name: /Re: November release notes/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('centers the empty reader and keeps controls inside a narrow composer', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Mail folders' }).getByRole('button', { name: /^Inbox/ }).click();
  const reader = page.getByRole('region', { name: 'Reading pane' });
  const empty = reader.getByText('Select a message');
  await expect(empty).toBeVisible();
  const pane = await reader.boundingBox();
  const label = await empty.boundingBox();
  if (!pane || !label) throw new Error('The empty reader has no layout.');
  expect(Math.abs(label.y + label.height / 2 - pane.y - pane.height / 2)).toBeLessThan(45);

  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole('button', { name: 'Compose', exact: true }).click();
  const composer = page.getByRole('dialog', { name: 'New message' });
  await composer.getByRole('button', { name: 'Cc', exact: true }).click();
  await composer.getByRole('button', { name: 'Bcc', exact: true }).click();
  await expect(composer.getByRole('combobox', { name: 'Font', exact: true })).toBeVisible();
  expect(await composer.evaluate((element) => element.scrollWidth)).toBe(await composer.evaluate((element) => element.clientWidth));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  const subject = composer.getByRole('textbox', { name: 'Subject' });
  await subject.fill('Keep this draft while resizing');
  await expect(page.locator('.compose-dialog:modal')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('.compose-dialog:not(:modal)')).toBeVisible();
  await expect(subject).toBeFocused();
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.locator('.compose-dialog:modal')).toBeVisible();
  await expect(subject).toBeFocused();
  await expect(subject).toHaveValue('Keep this draft while resizing');
});

test('searches the current folder in Persian and restores a message from Trash', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('searchbox').fill('برنامه جلسه');
  const found = page.getByRole('button', { name: /برنامه جلسه/ });
  await expect(found).toHaveCount(1);
  await found.click();
  await expect(page.getByRole('heading', { name: 'برنامه جلسه هفته آینده' })).toHaveCSS('direction', 'rtl');
  await page.getByRole('button', { name: 'Move to Trash' }).click();
  await expect(found).toHaveCount(0);

  await page.getByRole('button', { name: 'Trash', exact: true }).click();
  await found.click();
  await page.getByRole('button', { name: 'Restore message' }).click();
  await page.getByRole('navigation', { name: 'Mail folders' }).getByRole('button', { name: /^Inbox/ }).click();
  await expect(found).toBeVisible();
});
