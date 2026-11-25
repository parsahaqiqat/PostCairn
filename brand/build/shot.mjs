// Diagnosis renders: node shot.mjs <page.html> <out.png> [width] [scale]
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(process.env.KS_PLAYWRIGHT_FROM ?? "C:/Users/AriaA/Desktop/All/Other/Work/Kareone/UI-UX/Archive/Pendar/ui/package.json");
const { chromium } = require("playwright");
const [, , file, out, width = "1400", scale = "1"] = process.argv;
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const page = await browser.newPage({ viewport: { width: +width, height: 900 }, deviceScaleFactor: +scale });
await page.goto(pathToFileURL(resolve(file)).href, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);
await page.screenshot({ path: out, fullPage: true });
const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
console.log(`${out}  overflow-x=${over}`);
await browser.close();
