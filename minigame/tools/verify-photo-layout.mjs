import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { CREATURES } from "../src/data/creatures.js";
import { IMAGES } from "../src/data/images.js";

const require = createRequire(new URL("../../game/package.json", import.meta.url));
const puppeteer = require("puppeteer-core");
const executablePath = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
const browser = await puppeteer.launch({executablePath, headless:true, args:["--no-sandbox"]});
try {
  const page = await browser.newPage();
  await page.addScriptTag({path:fileURLToPath(new URL("../src/photoLayout.js", import.meta.url))});
  const stats = await page.evaluate(async (creatures, images) => {
    const sheet = document.createElement("canvas");
    sheet.width = 840;
    sheet.height = 120 * Math.ceil(creatures.length / 7) * 2;
    document.body.style.margin = "0";
    document.body.appendChild(sheet);
    const ctx = sheet.getContext("2d");
    async function load(src) {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img;
    }
    const results = {};
    for (const [i, c] of creatures.entries()) {
      const art = await load(images[c.image]);
      const mask = await load(images["doodle/locked/"+c.id+".png"]);
      const sticker = BaosPhoto.sticker(document.createElement("canvas"), art, mask);
      const pixels = sticker.getContext("2d").getImageData(0,0,sticker.width,sticker.height).data;
      let transparent = 0;
      for (let j=3; j<pixels.length; j+=4) if (pixels[j] === 0) transparent++;
      results[c.id] = transparent * 4 / pixels.length;
      for (const dark of [false,true]) {
        const x = (i%7)*120, y = Math.floor(i/7)*120 + (dark ? sheet.height/2 : 0);
        ctx.fillStyle = dark ? "#22283b" : "#f4e5cc";
        ctx.fillRect(x,y,120,120);
        const r = BaosPhoto.fit({x:x+4,y:y+4,w:112,h:112},sticker.width,sticker.height);
        ctx.drawImage(sticker,r.x,r.y,r.w,r.h);
      }
    }
    return results;
  },CREATURES,IMAGES);
  await (await page.$("canvas")).screenshot({path:process.argv[2] || "stickers-preview.png"});
  for (const [id, fraction] of Object.entries(stats)) assert.ok(fraction > 0.05 && fraction < 0.95, id);
  console.log(Object.keys(stats).length, "stickers checked");
} finally { await browser.close(); }
