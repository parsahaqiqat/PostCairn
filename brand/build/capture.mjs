// Renders HTML jobs to PNG in Chrome: node capture.mjs <jobs.json> [only-name ...]
// jobs: [{ html, png, sel, scale? }] with paths relative to brand/. Waits for fonts (body[data-ready]) before each shot.
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const require = createRequire(process.env.KS_PLAYWRIGHT_FROM ?? "C:/Users/AriaA/Desktop/All/Other/Work/Kareone/UI-UX/Archive/Pendar/ui/package.json");
const { chromium } = require("playwright");

const [file, ...only] = process.argv.slice(2);
const jobs = JSON.parse(readFileSync(join(ROOT, file), "utf8")).filter((j) => !only.length || only.some((o) => j.png.includes(o)));
const browser = await chromium.launch({ headless: true, channel: "chrome" });
let n = 0;
for (const j of jobs) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, deviceScaleFactor: j.scale ?? 2 });
  await page.goto(pathToFileURL(join(ROOT, j.html)).href, { waitUntil: "load" });
  await page.waitForSelector("body[data-ready]", { timeout: 15000 }).catch(() => console.warn("fonts not ready:", j.html));
  const out = join(ROOT, j.png);
  mkdirSync(dirname(out), { recursive: true });
  await page.locator(j.sel ?? "body").first().screenshot({ path: out });
  await page.close();
  n++;
}
await browser.close();
console.log(`captured ${n}`);
