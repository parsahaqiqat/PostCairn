// Frame-exact video from animated SVG (SMIL) or HTML (CSS animations): node frames.mjs build/jobs/motion.json [name ...]
// Pauses the animations, steps through time, screenshots each frame, then ffmpeg makes <out>.mp4 and <out>.gif.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const require = createRequire(process.env.KS_PLAYWRIGHT_FROM ?? "C:/Users/AriaA/Desktop/All/Other/Work/Kareone/UI-UX/Archive/Pendar/ui/package.json");
const { chromium } = require("playwright");

const [file, ...only] = process.argv.slice(2);
const jobs = JSON.parse(readFileSync(join(ROOT, file), "utf8")).filter((j) => !only.length || only.some((o) => j.out.includes(o)));
const browser = await chromium.launch({ headless: true, channel: "chrome" });
for (const j of jobs) {
  const tmp = join(HERE, "_frames", j.out.replace(/[\\/]/g, "_"));
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const page = await browser.newPage({ viewport: { width: j.width + 80, height: 1000 }, deviceScaleFactor: 1 });
  if (j.kind === "svg") {
    const svg = readFileSync(join(ROOT, j.src), "utf8").replace(/<svg([^>]*?)\swidth="[^"]*"/, "<svg$1").replace(/<svg([^>]*?)\sheight="[^"]*"/, "<svg$1")
      .replace("<svg", `<svg id="s" width="${j.width}" style="display:block"`);
    await page.setContent(`<!doctype html><html><body style="margin:0;background:${j.bg}">${svg}</body></html>`);
    await page.evaluate(() => document.getElementById("s").pauseAnimations());
  } else {
    await page.goto(pathToFileURL(join(ROOT, j.src)).href, { waitUntil: "load" });
    await page.waitForSelector("body[data-ready]", { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => window.seek && window.seek(0));
  }
  const target = page.locator(j.kind === "svg" ? "#s" : j.sel ?? "body").first();
  const total = Math.round(j.dur * j.fps);
  for (let f = 0; f <= total; f++) {
    const t = f / j.fps;
    if (j.kind === "svg") await page.evaluate((t) => document.getElementById("s").setCurrentTime(t), t);
    else await page.evaluate((t) => window.seek(t), t);
    await target.screenshot({ path: join(tmp, `f${String(f).padStart(4, "0")}.png`) });
  }
  // hold the last frame a moment
  const out = join(ROOT, j.out);
  mkdirSync(dirname(out), { recursive: true });
  const input = ["-y", "-framerate", String(j.fps), "-i", join(tmp, "f%04d.png")];
  execFileSync("ffmpeg", [...input, "-vf", "tpad=stop_mode=clone:stop_duration=1.2,scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", `${out}.mp4`], { stdio: "ignore" });
  execFileSync("ffmpeg", [...input, "-vf", "tpad=stop_mode=clone:stop_duration=1.2,fps=30,scale=iw/2:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=none", `${out}.gif`], { stdio: "ignore" });
  await page.close();
  console.log(j.out, total + 1, "frames");
}
await browser.close();
