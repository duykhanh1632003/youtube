import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const [mode, fixturePath] = process.argv.slice(2)
assert(['test', 'render'].includes(mode) && fixturePath)
const fixture = JSON.parse(await readFile(fixturePath, 'utf8'))
const frameCount = fixture.scenes.reduce((total, scene) => total + scene.duration_frames, 0)
process.env.PLAYWRIGHT_BROWSERS_PATH = fileURLToPath(new URL('../.playwright-browsers/', import.meta.url))
const { chromium } = await import('playwright')
const browser = await chromium.launch()
process.once('SIGTERM', () => { void browser.close() })
try {
  const page = await browser.newPage()
  const origin = 'http://renderer.local'
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/') {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><canvas width="1920" height="1080"></canvas><script type="module" src="/browser"></script>',
      })
    }
    if (!/^\/(browser|assets|clock|draw|fonts|motion|rig)$/.test(url.pathname)) return route.abort()
    const source = await readFile(new URL(`../renderer${url.pathname}.ts`, import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    })
    return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: outputText })
  })
  page.on('pageerror', error => console.error(error.message))
  await page.addInitScript(data => { window.fixture = data }, fixture)
  await page.goto(origin)
  await page.waitForFunction(() => typeof window.drawFrame === 'function')
  if (!(await page.evaluate(() => window.notoSansJP))) {
    console.error('Không tìm thấy Noto Sans JP. Đang dùng font tiếng Nhật của hệ thống.')
  }
  if (mode === 'test') {
    const hash = async frame => {
      const pixels = await page.evaluate(index => {
        window.drawFrame(index)
        const canvas = document.querySelector('canvas')
        const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        let bytes = ''
        for (let start = 0; start < rgba.length; start += 8192) {
          bytes += String.fromCharCode(...rgba.subarray(start, start + 8192))
        }
        return btoa(bytes)
      }, frame)
      return createHash('sha256').update(pixels, 'base64').digest('hex')
    }
    for (const frame of [95, 449, 824]) {
      const first = await hash(frame)
      assert.equal(await hash(frame), first)
      assert.notEqual(await hash(0), first)
      assert.equal(await hash(frame), first)
      console.log(`T10 khung ${frame}: ${first}`)
    }
  } else {
    await page.evaluate(() => window.drawFrame(0))
    for (let frame = 0; frame < frameCount; frame++) {
      const png = await page.evaluate(index => {
        window.drawFrame(index)
        return document.querySelector('canvas').toDataURL('image/png').split(',')[1]
      }, frame)
      if (!process.stdout.write(Buffer.from(png, 'base64'))) await once(process.stdout, 'drain')
      if ((frame + 1) % fixture.fps === 0) console.error(`Đã gửi ${frame + 1}/${frameCount} khung`)
    }
  }
} finally {
  await browser.close()
}
