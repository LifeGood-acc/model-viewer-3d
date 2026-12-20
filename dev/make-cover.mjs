#!/usr/bin/env node
// Renders the catalog cover after the viewer verifies the clamp mesh. See docs/COVER.md.
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import renderClamp from './cover-scene.mjs'
import { browserPath } from './browser.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const plugin = resolve(here, '..')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// The browser binary: dev/browser.mjs decides (CHROME, else the newest Playwright headless shell; links into an .app are refused too).
export const findChrome = browserPath

const freePort = () => new Promise((res, rej) => { const s = createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)) }) })

async function launch(dir) {
  const port = await freePort()
  const cport = await freePort()
  const server = spawn('python3', [join(here, 'harness_server.py'), String(port), '--sample-dir', dir], { stdio: 'ignore' })
  const chrome = spawn(findChrome(), [`--remote-debugging-port=${cport}`, '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', '--window-size=1280,800', `--user-data-dir=${join(dir, 'profile')}`, 'about:blank'], { stdio: 'ignore' })
  let targets
  for (let i = 0; i < 100; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${cport}/json`)).json(); if (targets.find((t) => t.type === 'page')) break } catch { /* not up yet */ }
    await sleep(100)
  }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)))
  let id = 0
  const pend = new Map()
  const events = []
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id) } else if (d.method) events.push(d) }
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  await send('Page.enable')
  await send('Runtime.enable')
  const b = {
    send,
    async resize(w, h, scale = 1) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false }) },
    async open(path) { await send('Page.navigate', { url: /^(http|file):/.test(path) ? path : `http://127.0.0.1:${port}${path}` }); await sleep(300) },
    async ev(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text))
      return r.result?.result?.value
    },
    async waitFor(expr, ms = 60000, what = expr) {
      const t0 = Date.now()
      while (Date.now() - t0 < ms) { try { if (await b.ev(expr)) return } catch { /* page still loading */ } await sleep(100) }
      throw new Error('timeout waiting for ' + what)
    },
    // mouse-wheel steps (zoom in) at the middle of the largest canvas
    async zoom(steps, pause = 60) {
      const r = await b.ev(`(() => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0].getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2] })()`)
      for (let i = 0; i < steps; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: r[0], y: r[1], deltaX: 0, deltaY: -120 }); await sleep(pause) }
    },
    async shot(file) { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(file, Buffer.from(r.result.data, 'base64')) },
    errors() { return events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text) },
    async close() { try { ws.close() } catch { /* closed */ } chrome.kill(); server.kill(); await sleep(300) }
  }
  return b
}

// Repack the readable mesh source with the original float and index widths.
function writeClamp(path, fixture, open = false) {
  const { gltf, positions, triangles } = fixture
  const doc = structuredClone(gltf)
  if (open) doc.accessors[1].count -= 3
  const [vertices, indices] = doc.bufferViews
  const bin = Buffer.alloc(doc.buffers[0].byteLength)
  positions.flat().forEach((value, i) => bin.writeFloatLE(value, vertices.byteOffset + 4 * i))
  triangles.flat().forEach((value, i) => bin.writeUInt16LE(value, indices.byteOffset + 2 * i))
  const json = Buffer.from(JSON.stringify(doc))
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20)
  json.copy(padded)
  const header = Buffer.alloc(20)
  header.write('glTF')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(header.length + padded.length + 8 + bin.length, 8)
  header.writeUInt32LE(padded.length, 12)
  header.write('JSON', 16)
  const binHeader = Buffer.alloc(8)
  binHeader.writeUInt32LE(bin.length, 0)
  binHeader.write('BIN', 4)
  writeFileSync(path, Buffer.concat([header, padded, binHeader, bin]))
}

async function checkClamp(browser, filename) {
  await browser.open('/h/index.html?lang=en&theme=dark&file=' + encodeURIComponent(filename))
  await browser.waitFor("document.documentElement.dataset.state === 'ok'", 25000, 'mesh imported')
  await browser.ev("document.getElementById('tl-check-btn').click()")
  await browser.waitFor("document.documentElement.dataset.tools === 'idle' && !document.getElementById('tl-check').hidden", 25000, 'mesh check')
  return browser.ev(`({
    rows: [...document.getElementById('tl-check').children].map(node => node.textContent),
    meshes: window.__h.parts.filter(part => part.kind === 'mesh').length
  })`)
}

export async function makeCover(outDir = join(plugin, 'docs', 'images')) {
  const fixture = JSON.parse(readFileSync(join(here, 'cover-clamp.json'), 'utf8'))
  const dir = mkdtempSync(join(tmpdir(), 'viewer-clamp-'))
  let browser
  try {
    writeClamp(join(dir, 'pipe-clamp.glb'), fixture)
    writeClamp(join(dir, 'pipe-clamp-open.glb'), fixture, true)
    browser = await launch(dir)
    await browser.resize(1600, 1000)
    const open = await checkClamp(browser, 'pipe-clamp-open.glb')
    if (!open.rows.includes('Closed (watertight): no')) {
      throw new Error('Viewer did not reject the open mesh: ' + JSON.stringify(open))
    }
    const closed = await checkClamp(browser, 'pipe-clamp.glb')
    if (closed.meshes !== 1 || !closed.rows.includes('Closed (watertight): yes') ||
        !closed.rows.includes('Separate pieces: 1') ||
        !closed.rows.includes('Triangles: ' + fixture.triangles.length.toLocaleString('en-US'))) {
      throw new Error('Viewer did not confirm the closed clamp: ' + JSON.stringify(closed))
    }
    await browser.ev(`(async () => {
      const THREE = await import('/h/vendor/three.module.js')
      return (${renderClamp})(THREE, 'Watertight')
    })()`)
    if (browser.errors().length) throw new Error(browser.errors().join('\n'))

    mkdirSync(outDir, { recursive: true })
    await browser.shot(join(outDir, 'cover.png'))
    console.log('wrote cover.png')
  } finally {
    if (browser) await browser.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await makeCover(process.argv[2] ? resolve(process.argv[2]) : undefined)
}
