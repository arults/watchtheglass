// Records the short demo and the six screenshots against the running site.
// Default: LIVE. The browser reads the real public Open-Meteo record; nothing
// is routed or replaced. Set DEMO_FIXTURE=1 only if Open-Meteo is unreachable
// from this machine; that mode serves a saved real payload and must be
// disclosed wherever the video is shown.
const { chromium } = require("/home/box/.npm/_npx/e41f203b7505f1fb/node_modules/playwright");
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const BASE = process.env.WATCH_THE_GLASS_URL || "http://127.0.0.1:8793";
const outDir = path.resolve(__dirname, "../tmp-record");
const shotDir = process.env.SHOT_DIR || path.join(outDir, "shots");
const useFixture = process.env.DEMO_FIXTURE === "1";
const FINAL = ["Rising", "Falling", "Steady", "Not read", "No change to show"];

fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(shotDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const evidence = { mode: useFixture ? "fixture" : "live", startedAt: new Date().toISOString(), responses: [], readings: [] };

async function prepare(page) {
  if (useFixture) {
    const fixture = JSON.parse(fs.readFileSync(path.join(outDir, "open-meteo-hong-kong-2026-11-30.json"), "utf8"));
    await page.route("https://api.open-meteo.com/**", async (route) => {
      const url = route.request().url();
      if (url.includes("/v1/forecast")) {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fixture) });
      } else {
        await route.fulfill({ status: 404, contentType: "application/json", body: '{"error":true,"reason":"Not Found"}' });
      }
    });
  }
  page.on("response", async (res) => {
    const url = res.url();
    if (!url.includes("open-meteo.com")) return;
    let body = null;
    try { body = await res.json(); } catch {}
    evidence.responses.push({ at: new Date().toISOString(), status: res.status(), url, body });
  });
}

async function settle(page, list = FINAL, timeout = 20000) {
  await page.waitForFunction(
    (l) => l.includes(document.getElementById("tendency")?.textContent?.trim()),
    list,
    { timeout }
  );
  const reading = await page.evaluate(() =>
    ["place-label", "tendency", "pressure", "change", "when", "hint"].map((id) => document.getElementById(id).textContent.trim())
  );
  evidence.readings.push({ at: new Date().toISOString(), reading });
  return reading;
}

async function main() {
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  const desktop = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    recordVideo: { dir: outDir, size: { width: 1280, height: 800 } },
  });
  const page = await desktop.newPage();
  await prepare(page);
  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await sleep(1200);

  await page.getByRole("button", { name: "Hong Kong", exact: true }).click();
  await settle(page);
  await sleep(3000);

  await page.locator("#place").click();
  await page.keyboard.type("Lisbon", { delay: 70 });
  await page.keyboard.press("Enter");
  await settle(page);
  await sleep(3000);

  await page.getByRole("button", { name: "See what a failed read looks like" }).click();
  await settle(page, ["Not read"]);
  await sleep(2600);
  evidence.videoSeconds = (Date.now() - t0) / 1000;

  const video = page.video();
  await page.close();
  const videoPath = await video.path();
  await desktop.close();

  // Screenshots: full-page, desktop and mobile, empty / live / failed.
  for (const [tag, viewport, dpr] of [
    ["desktop", { width: 1280, height: 800 }, 1],
    ["mobile", { width: 390, height: 844 }, 2],
  ]) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr });
    const p = await ctx.newPage();
    await prepare(p);
    await p.goto(BASE, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    await sleep(600);
    await p.screenshot({ path: path.join(shotDir, `visual-demo-watchtheglass-${tag}-empty.png`), fullPage: true });
    await p.getByRole("button", { name: "Hong Kong", exact: true }).click();
    await settle(p);
    await sleep(1400);
    await p.screenshot({ path: path.join(shotDir, `visual-demo-watchtheglass-${tag}-live.png`), fullPage: true });
    await p.getByRole("button", { name: "See what a failed read looks like" }).click();
    await settle(p, ["Not read"]);
    await sleep(900);
    await p.screenshot({ path: path.join(shotDir, `visual-demo-watchtheglass-${tag}-failed.png`), fullPage: true });
    await ctx.close();
  }
  await browser.close();

  const rawOut = path.join(outDir, "demo-raw.webm");
  fs.copyFileSync(videoPath, rawOut);
  const candidate = path.join(outDir, "demo-candidate.mp4");
  execSync(
    `ffmpeg -y -loglevel error -i ${JSON.stringify(rawOut)} -an -c:v libx264 -preset slow -crf 26 -pix_fmt yuv420p -movflags +faststart ${JSON.stringify(candidate)}`,
    { stdio: "inherit" }
  );
  evidence.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(outDir, "demo-evidence.json"), JSON.stringify(evidence, null, 2));
  const probe = execSync(
    `ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 ${JSON.stringify(candidate)}`
  ).toString().trim();
  console.log("mode", evidence.mode, "duration_sec", probe, "bytes", fs.statSync(candidate).size);
  console.log(JSON.stringify(evidence.readings, null, 1));
  console.log("statuses", evidence.responses.map((r) => `${r.status} ${r.url.split("?")[0]}`).join(" | "));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
