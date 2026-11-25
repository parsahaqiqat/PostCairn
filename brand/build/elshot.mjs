// Diagnosis: screenshot elements. node elshot.mjs <page.html> <width> <selector> <out.png> [<selector> <out.png> ...]
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(process.env.KS_PLAYWRIGHT_FROM ?? "C:/Users/AriaA/Desktop/All/Other/Work/Kareone/UI-UX/Archive/Pendar/ui/package.json");
const { chromium } = require("playwright");
const [, , file, width, ...pairs] = process.argv;
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const page = await browser.newPage({ viewport: { width: +width, height: 900 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(resolve(file)).href, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
for (let i = 0; i < pairs.length; i += 2) {
  await page.locator(pairs[i]).first().screenshot({ path: pairs[i + 1] });
  console.log(pairs[i + 1]);
}
await browser.close();
