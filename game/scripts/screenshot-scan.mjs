import { createRequire } from "module";
import fs from "fs";
import path from "path";

// 真实识别截图：扫描页 → 上传照片 → 识别后刷怪页；另截 unknown 与识别失败页。
// 用法：node scripts/screenshot-scan.mjs [subway.jpg office.jpg ...]
const require = createRequire(import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = process.env.BASE_URL || "http://127.0.0.1:5173/";
const outDir = "/workspace/baos-preview";

async function openScan(page) {
  await page.goto(BASE, { waitUntil: "networkidle0" });
  const privacy = await page.$("#privacy-ok");
  if (privacy) {
    await privacy.click();
    await sleep(300);
  }
  await page.click("#btn-scan");
  await page.waitForSelector("#btn-camera");
}

async function upload(page, file) {
  const input = await page.$("#file-album");
  await input.uploadFile(file);
}

async function waitResult(page) {
  await page.waitForFunction(
    () => document.querySelector("#catch") || document.querySelector("#retry"),
    { timeout: 60000 },
  );
  await sleep(400);
  return page.evaluate(() => ({
    encounter: !!document.querySelector("#catch"),
    chip: document.querySelector(".topbar .chip")?.textContent || "",
    heading: document.querySelector("h2")?.textContent || "",
    name: document.querySelector(".hero h2")?.textContent || "",
    remaining: window.__baos.remainingScans(),
  }));
}

async function main() {
  const puppeteer = require("puppeteer-core");
  fs.mkdirSync(outDir, { recursive: true });
  const files = process.argv.slice(2);
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome-stable",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--window-size=420,860"],
    defaultViewport: { width: 420, height: 860, deviceScaleFactor: 2 },
  });
  const page = await browser.newPage();
  await openScan(page);
  await page.evaluate(() => localStorage.removeItem("baos_daily_v1"));
  await openScan(page);
  const mockLeft = await page.$$("#mock");
  console.log("scan page mock buttons:", mockLeft.length);
  await page.screenshot({ path: path.join(outDir, "scan-real-01-scan.png") });

  let i = 0;
  for (const f of files) {
    i++;
    await openScan(page);
    const before = await page.evaluate(() => window.__baos.remainingScans());
    const t = Date.now();
    await upload(page, f);
    await page.waitForSelector(".spinner", { timeout: 5000 }).catch(() => {});
    if (i === 1) await page.screenshot({ path: path.join(outDir, "scan-real-02-recognizing.png") });
    const r = await waitResult(page);
    const tag = path.basename(f).replace(/\.[^.]+$/, "");
    const name = r.encounter ? "encounter" : "no-encounter";
    await page.screenshot({ path: path.join(outDir, "scan-real-03-" + tag + "-" + name + ".png") });
    console.log(JSON.stringify({ file: tag, ms: Date.now() - t, before, ...r }));
  }
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
