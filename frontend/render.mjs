import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const args = process.argv.slice(2)
const mode = args[0]
const inputPath = args[1]
assert(['test', 'render', 'thumbnail'].includes(mode) && inputPath, 'Cách dùng: node render.mjs <test|render|thumbnail> <input.json> [output.png]')

let assetsPath = null
let sceneIndex = null
let width = 1920
let height = 1080
let outputPng = args[2]

for (let i = 2; i < args.length; i++) {
  if (args[i] === '--assets' && args[i + 1]) assetsPath = args[++i]
  else if (args[i] === '--scene-index' && args[i + 1]) sceneIndex = Number(args[++i])
  else if (args[i] === '--width' && args[i + 1]) width = Number(args[++i])
  else if (args[i] === '--height' && args[i + 1]) height = Number(args[++i])
}

const inputData = JSON.parse(await readFile(inputPath, 'utf8'))
const assetManifest = assetsPath ? JSON.parse(await readFile(assetsPath, 'utf8')) : {}
const assetUrls = Object.fromEntries(
  Object.keys(assetManifest).map(id => [id, `/assets/${encodeURIComponent(id)}`]),
)

if (mode === 'thumbnail') {
  width = 1280
  height = 720
}

let fixture = inputData
if (mode !== 'thumbnail') {
  if (sceneIndex !== null) {
    assert(Number.isInteger(sceneIndex) && sceneIndex >= 0 && sceneIndex < inputData.scenes.length)
    fixture = { ...inputData, scenes: [inputData.scenes[sceneIndex]] }
  }
  if (fixture.aspect === '9:16' && !args.includes('--width')) {
    width = 1080
    height = 1920
  }
}

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
}

process.env.PLAYWRIGHT_BROWSERS_PATH = fileURLToPath(new URL('../.playwright-browsers/', import.meta.url))
const { chromium } = await import('playwright')
const browser = await chromium.launch()
process.once('SIGTERM', () => { void browser.close() })

try {
  const page = await browser.newPage({ viewport: { width, height } })
  const origin = 'http://renderer.local'
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/') {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><canvas width="${width}" height="${height}"></canvas><script type="module" src="/browser"></script>`,
      })
    }
    if (url.pathname.startsWith('/assets/')) {
      const id = decodeURIComponent(url.pathname.slice('/assets/'.length))
      const filePath = assetManifest[id]
      if (!filePath) return route.abort()
      const buf = await readFile(filePath)
      const ext = path.extname(filePath).toLowerCase()
      return route.fulfill({
        contentType: MIME_BY_EXT[ext] ?? 'application/octet-stream',
        body: buf,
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

  if (mode === 'thumbnail') {
    await page.addInitScript(({ spec, urls }) => {
      window.thumbSpec = spec
      window.assetUrls = urls
    }, { spec: inputData, urls: assetUrls })
    await page.goto(origin)
    await page.waitForFunction(() => typeof window.drawThumb === 'function')
    const base64 = await page.evaluate(() => {
      window.drawThumb()
      return document.querySelector('canvas').toDataURL('image/png').split(',')[1]
    })
    assert(outputPng, 'Thiếu đường dẫn output PNG cho mode thumbnail')
    await writeFile(outputPng, Buffer.from(base64, 'base64'))
  } else {
    const frameCount = fixture.scenes.reduce((total, scene) => total + scene.duration_frames, 0)
    await page.addInitScript(({ data, urls }) => {
      window.fixture = data
      window.assetUrls = urls
    }, { data: fixture, urls: assetUrls })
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
  }
} finally {
  await browser.close()
}
