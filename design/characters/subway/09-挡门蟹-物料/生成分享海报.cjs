// 从游戏实际使用的资源与「晒一下」画布生成审稿图。
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '../../../..')
const game = require('node:module').createRequire(path.join(root, 'game/package.json'))
const { getCreature } = require('../../../../minigame/src/data/creatures.js')
const { IMAGES } = require('../../../../minigame/src/data/images.js')

async function main() {
  const creature = getCreature('dangmen-xie')
  const bundle = await game('esbuild').build({
    entryPoints: [path.join(root, 'minigame/src/platform/shareCard.js')],
    bundle: true, format: 'iife', globalName: 'shareCard', write: false
  })
  const browser = await game('puppeteer-core').launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  })
  try {
    const page = await browser.newPage()
    await page.addScriptTag({content: bundle.outputFiles[0].text})
    const { png, content } = await page.evaluate(async ({creature, art, title}) => {
      async function load(src) {
        const image = new Image()
        image.src = src
        await image.decode()
        return image
      }
      const canvas = document.createElement('canvas')
      canvas.width = shareCard.CARD_WIDTH
      canvas.height = shareCard.CARD_HEIGHT
      const content = shareCard.drawShareCard(canvas.getContext('2d'), {
        creature, sceneLabel: '地铁车门口', image: await load(art), logo: await load(title)
      })
      return {png: canvas.toDataURL().split(',')[1], content}
    }, {creature, art: IMAGES[creature.image], title: IMAGES['doodle/logo.jpg']})
    assert.equal(content.artSource, 'image')
    assert.equal(content.name, '挡门蟹')
    const bytes = Buffer.from(png,'base64')
    assert.equal(bytes.readUInt32BE(16),750)
    assert.equal(bytes.readUInt32BE(20),1200)
    fs.writeFileSync(path.join(__dirname,'分享海报第二稿.png'),bytes)
    console.log(content.caption)
  } finally { await browser.close() }
}
main().catch(err=>{console.error(err);process.exitCode=1})
