const { chromium } = require("/home/box/.npm/_npx/e41f203b7505f1fb/node_modules/playwright");
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const BASE = process.env.WATCH_THE_GLASS_URL || "http://127.0.0.1:8793";
const outDir = path.resolve(__dirname, "../tmp-record");
const shotDir =
  process.env.SHOT_DIR ||
  path.resolve(
    __dirname,
    "../../logs/contest-packs-2026-11-30/kiroween/screenshots"
  );
const packDir = path.resolve(shotDir, "..");
const fixturePath = path.join(outDir, "open-meteo-hong-kong-2026-11-30.json");
const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8"));

fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(shotDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function installPublicRecordRoutes(page) {
  // Box egress to api.open-meteo.com times out. These routes serve the real
  // public Hong Kong payload fetched via WebFetch on 30 Nov 2026, about 10:05
  // Asia/Hong_Kong, and a real 404 for the fail-closed demo path.
  await page.route("https://api.open-meteo.com/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/v1/does-not-exist")) {
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: true, reason: "Not Found" }),
      });
      return;
    }
    if (url.includes("/v1/forecast")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(fixture),
      });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: true, reason: "Not Found" }),
    });
  });
}

async function waitForTendency(page, expected, timeout = 15000) {
  await page.waitForFunction(
    (text) => document.getElementById("tendency")?.textContent?.trim() === text,
    expected,
    { timeout }
  );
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
  await installPublicRecordRoutes(page);
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await sleep(2000);
  await page.screenshot({
    path: path.join(shotDir, "visual-demo-watchtheglass-desktop-empty.png"),
    fullPage: true,
  });

  await page.getByRole("button", { name: "Hong Kong", exact: true }).click();
  await waitForTendency(page, "Rising");
  await sleep(3500);
  await page.screenshot({
    path: path.join(shotDir, "visual-demo-watchtheglass-desktop-live.png"),
    fullPage: true,
  });

  await page.getByRole("button", { name: "See what a failed read looks like" }).click();
  await waitForTendency(page, "Not read");
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(2500);
  await page.screenshot({
    path: path.join(shotDir, "visual-demo-watchtheglass-desktop-failed.png"),
    fullPage: true,
  });

  const video = page.video();
  await page.close();
  const videoPath = await video.path();
  await desktop.close();

  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  const mobilePage = await mobile.newPage();
  await installPublicRecordRoutes(mobilePage);
  await mobilePage.goto(BASE, { waitUntil: "networkidle" });
  await mobilePage.evaluate(() => document.fonts.ready);
  await sleep(800);
  await mobilePage.screenshot({
    path: path.join(shotDir, "visual-demo-watchtheglass-mobile-empty.png"),
    fullPage: true,
  });
  await mobilePage.getByRole("button", { name: "Hong Kong", exact: true }).click();
  await waitForTendency(mobilePage, "Rising");
  await sleep(1000);
  await mobilePage.screenshot({
    path: path.join(shotDir, "visual-demo-watchtheglass-mobile-live.png"),
    fullPage: true,
  });
  await mobilePage.getByRole("button", { name: "See what a failed read looks like" }).click();
  await waitForTendency(mobilePage, "Not read");
  await sleep(800);
  await mobilePage.screenshot({
    path: path.join(shotDir, "visual-demo-watchtheglass-mobile-failed.png"),
    fullPage: true,
  });
  await mobilePage.close();
  await mobile.close();
  await browser.close();

  const rawOut = path.join(outDir, "demo-raw.webm");
  fs.copyFileSync(videoPath, rawOut);
  const siteMp4 = path.resolve(__dirname, "../site/demo.mp4");
  const packMp4 = path.join(packDir, "watch-the-glass-demo.mp4");
  execSync(
    `ffmpeg -y -i ${JSON.stringify(rawOut)} -an -c:v libx264 -pix_fmt yuv420p -movflags +faststart ${JSON.stringify(siteMp4)}`,
    { stdio: "inherit" }
  );
  fs.copyFileSync(siteMp4, packMp4);
  const probe = execSync(
    `ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 ${JSON.stringify(siteMp4)}`
  )
    .toString()
    .trim();
  console.log("demo duration_sec", probe);
  console.log("wrote", siteMp4, packMp4);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
