import { createRequire } from "module";
import fs from "fs";
import path from "path";

const require = createRequire(import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const puppeteer = require("puppeteer-core");
  const outDir = "/workspace/baos-preview";
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome-stable",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--window-size=420,860"],
    defaultViewport: { width: 420, height: 860, deviceScaleFactor: 2 },
  });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "networkidle0" });

  const privacy = await page.$("#privacy-ok");
  if (privacy) {
    await privacy.click();
    await sleep(300);
  }
  await page.screenshot({ path: path.join(outDir, "01-home.png") });

  await page.click("#btn-scan");
  await page.waitForSelector("#mock");
  await page.screenshot({ path: path.join(outDir, "02-scan.png") });

  const buttons = await page.$$("#mock button");
  await buttons[1].click();
  await page.waitForSelector("#catch", { timeout: 10000 });
  await sleep(400);
  await page.screenshot({ path: path.join(outDir, "03-encounter.png") });

  await page.click("#catch");
  await page.waitForSelector("#ptr");
  await sleep(200);

  let stopped = false;
  for (let i = 0; i < 150; i++) {
    const hit = await page.evaluate(() => {
      const ptr = document.getElementById("ptr");
      const zone = document.getElementById("zone");
      if (!ptr || !zone) return false;
      const p = ptr.getBoundingClientRect();
      const z = zone.getBoundingClientRect();
      const cx = p.left + p.width / 2;
      return cx >= z.left - 1 && cx <= z.right + 1;
    });
    if (hit) {
      await page.click("#stop");
      stopped = true;
      break;
    }
    await sleep(40);
  }
  if (!stopped) await page.click("#stop");

  await sleep(500);
  const success = await page.$("#album");
  if (success) {
    await page.screenshot({ path: path.join(outDir, "04-success.png") });
    await page.click("#album");
  } else {
    await page.screenshot({ path: path.join(outDir, "04-flee.png") });
    await page.evaluate(() => {
      localStorage.setItem(
        "baos_album_v1",
        JSON.stringify({
          "niu-ma": {
            creatureId: "niu-ma",
            count: 1,
            firstCaughtAt: Date.now(),
            firstCaughtScene: "office",
          },
        }),
      );
    });
    await page.goto("http://127.0.0.1:5173/", { waitUntil: "networkidle0" });
    const p2 = await page.$("#privacy-ok");
    if (p2) await p2.click();
    await page.click("#btn-album");
  }

  await page.waitForSelector(".album-grid");
  await sleep(300);
  await page.screenshot({ path: path.join(outDir, "05-album.png") });

  const cell = await page.$(".album-cell:not(.locked)");
  if (cell) {
    await cell.click();
    await sleep(300);
    await page.screenshot({ path: path.join(outDir, "06-detail.png") });
  }

  await browser.close();
  console.log("screenshots:", fs.readdirSync(outDir).join(", "));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
