import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const args = process.argv.slice(2)
const mode = args[0]
const inputPath = args[1]
assert(
  ['test', 'render', 'thumbnail', 'render-v2', 'thumbnail-v2', 'render-worker-v2'].includes(mode)
  && (mode === 'render-worker-v2' || inputPath),
  'Cách dùng: node render.mjs <test|render|thumbnail|render-v2|thumbnail-v2|render-worker-v2> [input.json] [output.png]',
)

let assetsPath = null
let sceneIndex = null
let width = 1920
let height = 1080
let transparent = false
let outputPng = args[2]

for (let i = (mode === 'render-worker-v2' ? 1 : 2); i < args.length; i++) {
  if (args[i] === '--assets' && args[i + 1]) assetsPath = args[++i]
  else if (args[i] === '--scene-index' && args[i + 1]) sceneIndex = Number(args[++i])
  else if (args[i] === '--width' && args[i + 1]) width = Number(args[++i])
  else if (args[i] === '--height' && args[i + 1]) height = Number(args[++i])
  else if (args[i] === '--transparent') transparent = true
}

const inputData = mode === 'render-worker-v2' ? {} : JSON.parse(await readFile(inputPath, 'utf8'))
let currentAssetManifest = assetsPath ? JSON.parse(await readFile(assetsPath, 'utf8')) : {}
const assetUrls = Object.fromEntries(
  Object.keys(currentAssetManifest).map(id => [id, `/assets/${encodeURIComponent(id)}`]),
)

if (mode === 'thumbnail' || mode === 'thumbnail-v2') {
  width = 1280
  height = 720
}

let fixture = inputData
if (mode !== 'thumbnail' && mode !== 'thumbnail-v2' && mode !== 'render-worker-v2') {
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
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
}

process.env.PLAYWRIGHT_BROWSERS_PATH = fileURLToPath(new URL('../.playwright-browsers/', import.meta.url))
const { chromium } = await import('playwright')
let browser
try {
  browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  })
} catch {
  browser = await chromium.launch()
}
process.once('SIGTERM', () => { void browser.close() })

try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const origin = 'http://renderer.local'
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/') {
      if (mode === 'render-v2' || mode === 'thumbnail-v2' || mode === 'render-worker-v2') {
        const scriptBody = mode === 'thumbnail-v2'
          ? `import { renderThumbnailV2Html } from '/v2/stage';
             window.renderThumbV2 = () => {
               document.getElementById('stage').innerHTML = renderThumbnailV2Html(window.thumbSpec, window.assetUrls || {});
             };`
          : `import { renderSceneV2Html } from '/v2/stage';
             import { isThreeTemplate, ThreeSceneController } from '/v3_3d/engine';
             let threeCtrl = null;
             let threeW = ${width};
             let threeH = ${height};
             const applyStageScale = (nw, nh) => {
               const stage = document.getElementById('stage');
               const logicalW = nw < nh ? 1080 : 1920;
               const logicalH = nw < nh ? 1920 : 1080;
               stage.style.width = logicalW + 'px';
               stage.style.height = logicalH + 'px';
               stage.style.transformOrigin = 'top left';
               stage.style.transform = (nw !== logicalW || nh !== logicalH)
                 ? \`scale(\${nw / logicalW}, \${nh / logicalH})\`
                 : 'none';
             };
             applyStageScale(threeW, threeH);
             window.resetV2CanvasSize = (nw, nh, isTrans) => {
               const root = document.getElementById('frame-root');
               const canvas = document.getElementById('three-bg');
               root.style.width = nw + 'px';
               root.style.height = nh + 'px';
               document.documentElement.style.width = nw + 'px';
               document.documentElement.style.height = nh + 'px';
               document.body.style.width = nw + 'px';
               document.body.style.height = nh + 'px';
               document.body.style.background = isTrans ? 'transparent' : '#000000';
               applyStageScale(nw, nh);
               if (nw !== threeW || nh !== threeH) {
                 if (threeCtrl) { threeCtrl.dispose(); threeCtrl = null; }
                 threeW = nw; threeH = nh;
                 canvas.width = nw; canvas.height = nh;
               }
             };
             window.renderFrameV2 = async (frame) => {
               const s = window.fixture.scenes[0];
               const fps = window.fixture.fps || 30;
               const runtime = {
                 assetUrls: window.assetUrls || {},
                 aspect: window.fixture.aspect || '16:9',
                 palette: window.fixture.palette || { background: '#FFFFFF', ink: '#111111', accent: '#F5C518', muted: '#9A9A9A' },
                 channelName: window.fixture.channel_name || '',
                 burnSubtitles: window.fixture.burn_subtitles !== false,
                 showProgressBar: window.fixture.show_progress_bar !== false,
                 sceneIndex: window.v2SceneIndex || 0,
                 totalScenes: window.v2TotalScenes || window.fixture.scenes.length,
                 transparent: Boolean(window.v2Transparent),
                 visualTheme: window.fixture.visual_theme || 'auto',
                 variantSeed: window.fixture.variant_seed || 0,
               };
               const canvas = document.getElementById('three-bg');
               if (isThreeTemplate(s.template, s.custom_code_mode)) {
                 canvas.style.display = 'block';
                 if (!threeCtrl) {
                   threeCtrl = new ThreeSceneController(canvas, threeW, threeH);
                 }
                 await threeCtrl.renderFrame(s, frame, fps, runtime);
               } else {
                 canvas.style.display = 'none';
               }
               document.getElementById('stage').innerHTML = renderSceneV2Html(s, frame, fps, runtime);
             };`
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: `<!doctype html><html><head><meta charset="utf-8">
            <script type="importmap">{"imports":{"three":"/vendor/three.module.js","three/examples/jsm/":"/vendor/addons/"}}</script>
            <style>
              * { box-sizing: border-box; margin: 0; padding: 0; }
              html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: ${transparent ? 'transparent' : '#000000'}; }
              .v2-fx-layer { position: absolute; inset: 0; pointer-events: none; z-index: 15; }
            </style></head><body>
            <div id="frame-root" style="position:relative; width:${width}px; height:${height}px; overflow:hidden;">
              <canvas id="three-bg" width="${width}" height="${height}" style="position:absolute; inset:0; z-index:2; display:none;"></canvas>
              <div id="stage" style="position:relative; width:${width}px; height:${height}px; z-index:5;"></div>
            </div>
            <script type="module">${scriptBody}</script></body></html>`,
        })
      }
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><canvas width="${width}" height="${height}"></canvas><script type="module" src="/browser"></script>`,
      })
    }
    if (url.pathname.startsWith('/assets/')) {
      const id = decodeURIComponent(url.pathname.slice('/assets/'.length))
      const filePath = currentAssetManifest[id]
      if (!filePath) return route.abort()
      const buf = await readFile(filePath)
      const ext = path.extname(filePath).toLowerCase()
      return route.fulfill({
        contentType: MIME_BY_EXT[ext] ?? 'application/octet-stream',
        body: buf,
      })
    }
    if (url.pathname === '/vendor/three.module.js') {
      const js = await readFile(new URL('./node_modules/three/build/three.module.js', import.meta.url), 'utf8')
      return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: js })
    }
    if (url.pathname === '/vendor/three.core.js') {
      const js = await readFile(new URL('./node_modules/three/build/three.core.js', import.meta.url), 'utf8')
      return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: js })
    }
    if (url.pathname.startsWith('/vendor/addons/')) {
      const rel = url.pathname.slice('/vendor/addons/'.length).replace(/\.\./g, '')
      const js = await readFile(new URL(`./node_modules/three/examples/jsm/${rel}`, import.meta.url), 'utf8')
      return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: js })
    }
    if (!/^\/(browser|assets|clock|draw|fonts|motion|rig|types|v2\/(stage|templates|thumbnail|fx|easing|characters|environments|icons|stingers|themes)|v3_3d\/engine)$/.test(url.pathname)) {
      return route.abort()
    }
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
  } else if (mode === 'thumbnail-v2') {
    await page.addInitScript(({ spec, urls }) => {
      window.thumbSpec = spec
      window.assetUrls = urls
    }, { spec: inputData, urls: assetUrls })
    await page.goto(origin)
    await page.waitForFunction(() => typeof window.renderThumbV2 === 'function')
    await page.evaluate(() => window.renderThumbV2())
    await page.evaluate(() => document.fonts.ready)
    const pngBuf = await page.locator('#stage').screenshot({ type: 'png' })
    assert(outputPng, 'Thiếu đường dẫn output PNG cho mode thumbnail-v2')
    await writeFile(outputPng, pngBuf)
  } else if (mode === 'render-v2') {
    const frameCount = fixture.scenes[0].duration_frames
    await page.addInitScript(({ data, urls, trans }) => {
      window.fixture = data
      window.assetUrls = urls
      window.v2Transparent = trans
      window.v2SceneIndex = data._v2_scene_index ?? 0
      window.v2TotalScenes = data._v2_total_scenes ?? data.scenes.length
    }, { data: fixture, urls: assetUrls, trans: transparent })
    await page.goto(origin)
    await page.waitForFunction(() => typeof window.renderFrameV2 === 'function')
    await page.evaluate(() => document.fonts.ready)
    const stageLoc = page.locator('#frame-root')
    for (let frame = 0; frame < frameCount; frame++) {
      await page.evaluate(index => window.renderFrameV2(index), frame)
      const buf = await stageLoc.screenshot({ type: 'png', omitBackground: transparent })
      if (!process.stdout.write(buf)) await once(process.stdout, 'drain')
      if ((frame + 1) % fixture.fps === 0) console.error(`v2 Đã gửi ${frame + 1}/${frameCount} khung`)
    }
  } else if (mode === 'render-worker-v2') {
    await page.goto(origin)
    await page.waitForFunction(() => typeof window.renderFrameV2 === 'function')
    await page.evaluate(() => document.fonts.ready)
    let curW = width
    let curH = height
    const stageLoc = page.locator('#frame-root')
    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
    for await (const rawLine of rl) {
      const trimmed = rawLine.trim()
      if (!trimmed) continue
      let job
      try {
        job = JSON.parse(trimmed)
      } catch (err) {
        process.stdout.write(`${JSON.stringify({ ok: false, error: `Invalid JSON: ${err}` })}\n`)
        continue
      }
      if (job.cmd === 'quit') break
      try {
        const jobData = JSON.parse(await readFile(job.fixturePath, 'utf8'))
        currentAssetManifest = job.manifestPath ? JSON.parse(await readFile(job.manifestPath, 'utf8')) : {}
        const jobAssetUrls = Object.fromEntries(
          Object.keys(currentAssetManifest).map(id => [id, `/assets/${encodeURIComponent(id)}`]),
        )
        const jw = Number(job.width || width)
        const jh = Number(job.height || height)
        const isTrans = Boolean(job.transparent)
        if (jw !== curW || jh !== curH) {
          await page.setViewportSize({ width: jw, height: jh })
          curW = jw
          curH = jh
        }
        await page.evaluate(({ data, urls, trans, nw, nh }) => {
          window.fixture = data
          window.assetUrls = urls
          window.v2Transparent = trans
          window.v2SceneIndex = data._v2_scene_index ?? 0
          window.v2TotalScenes = data._v2_total_scenes ?? data.scenes.length
          if (typeof window.resetV2CanvasSize === 'function') {
            window.resetV2CanvasSize(nw, nh, trans)
          }
        }, { data: jobData, urls: jobAssetUrls, trans: isTrans, nw: jw, nh: jh })
        await page.evaluate(() => document.fonts.ready)

        const ff = spawn(job.ffmpegPath, job.ffmpegArgs, { stdio: ['pipe', 'ignore', 'pipe'] })
        let ffErr = ''
        ff.stderr.on('data', chunk => { ffErr += chunk.toString('utf8') })
        const exitPromise = new Promise((resolve, reject) => {
          ff.once('error', reject)
          ff.once('close', code => resolve(code))
        })

        const frameCount = jobData.scenes[0].duration_frames
        for (let frame = 0; frame < frameCount; frame++) {
          await page.evaluate(index => window.renderFrameV2(index), frame)
          const buf = await stageLoc.screenshot({ type: 'png', omitBackground: isTrans })
          if (!ff.stdin.write(buf)) await once(ff.stdin, 'drain')
        }
        ff.stdin.end()
        const ffCode = await exitPromise
        if (ffCode !== 0) {
          throw new Error(`FFmpeg exit ${ffCode}: ${ffErr.slice(-300)}`)
        }
        process.stdout.write(`${JSON.stringify({ ok: true, scene_id: jobData.scenes[0].scene_id })}\n`)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        process.stdout.write(`${JSON.stringify({ ok: false, error: msg })}\n`)
      }
    }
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
