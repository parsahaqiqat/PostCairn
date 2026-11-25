// Renders SVG to PNG in Chrome, so every PNG comes from a real browser engine.
//   node render.mjs <jobs.json> ...
// jobs: [{ svg, png, width, background }], paths relative to brand/. A null background stays transparent.
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const require = createRequire(process.env.KS_PLAYWRIGHT_FROM ?? "C:/Users/AriaA/Desktop/All/Other/Work/Kareone/UI-UX/Archive/Pendar/ui/package.json");
const { chromium } = require("playwright");

const browser = await chromium.launch({ headless: true, channel: "chrome" });
const page = await browser.newPage({ deviceScaleFactor: 1 });
let n = 0;
for (const file of process.argv.slice(2)) {
  for (const j of JSON.parse(readFileSync(resolve(file), "utf8"))) {
    const svg = readFileSync(join(ROOT, j.svg), "utf8");
    const vb = /viewBox="([\d.\s-]+)"/.exec(svg)[1].trim().split(/\s+/).map(Number);
    const width = j.width, height = Math.round((width * vb[3]) / vb[2]);
    await page.setViewportSize({ width, height });
    const sized = svg.replace(/<svg([^>]*?)\swidth="[^"]*"/, "<svg$1").replace(/<svg([^>]*?)\sheight="[^"]*"/, "<svg$1").replace("<svg", `<svg width="${width}" height="${height}" style="display:block"`);
    await page.setContent(`<!doctype html><html><head><style>html,body{margin:0;background:${j.background ?? "transparent"};color:#17161B}</style></head><body>${sized}</body></html>`);
    const out = join(ROOT, j.png);
    mkdirSync(dirname(out), { recursive: true });
    await page.screenshot({ path: out, omitBackground: j.background == null, clip: { x: 0, y: 0, width, height } });
    n++;
  }
}
await browser.close();
console.log(`rendered ${n} PNGs`);
