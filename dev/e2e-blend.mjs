#!/usr/bin/env node
// End-to-end check of a .blend file in the viewer (item 1250): a huge backdrop surface is hidden at the start and does not decide the framing, so the
// model fills the view. Needs a real file:   BLEND_SAMPLE=<file.blend> node dev/e2e-blend.mjs [out.png]   (without BLEND_SAMPLE it says so and ends)
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, existsSync, copyFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { browserPath } from './browser.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'view-e2e-'))
const samples = join(dir, 'samples')
execFileSync('mkdir', ['-p', samples])
const sample = process.env.BLEND_SAMPLE
if (!sample || !existsSync(sample)) {
  rmSync(dir, { recursive: true, force: true })
  console.log('BLEND_SAMPLE names no file: nothing to check')
  process.exit(0)
}
const modelFile = join(samples, 'model.blend')
copyFileSync(sample, modelFile)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const rnd = Math.floor(Math.random() * 80)
const port = 8900 + rnd
const chromePort = 9400 + rnd
const server = spawn('python3', [join(here, 'harness_server.py'), String(port)], { stdio: 'ignore' })
const chrome = spawn(browserPath(), [
  '--headless=new', `--remote-debugging-port=${chromePort}`, '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--no-first-run',
  `--user-data-dir=${join(dir, 'profile')}`, 'about:blank'
], { stdio: 'ignore' })
let failures = 0
let total = 0
const check = (ok, what) => {
  total++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures++
}
let ws
let id = 0
const pend = new Map()
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
async function ev(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text))
  return r.result?.result?.value
}
async function waitFor(expr, ms = 60000, what = expr) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    if (await ev(expr)) return
    await sleep(100)
  }
  throw new Error(`timeout waiting for ${what}`)
}
const open = async (file, extra = '') => {
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/h/index.html?file=${encodeURIComponent(file)}&lang=en${extra}` })
  await sleep(300)
  await waitFor(`document.documentElement.dataset.state === 'ok'`, 90000, `${file} to load`)
  await sleep(400)
}
const setWidth = async (w, h = 800) => {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await sleep(300)
}
try {
  let tries = 0
  let targetsList
  while (tries++ < 50) {
    targetsList = await fetch(`http://127.0.0.1:${chromePort}/json`).then((r) => r.json()).catch(() => null)
    if (targetsList) break
    await sleep(200)
  }
  ws = new WebSocket(targetsList.find((t) => t.type === 'page').webSocketDebuggerUrl)
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)({ result: d.result, error: d.error }); pend.delete(d.id) } }
  await new Promise((r) => (ws.onopen = r))
  await send('Page.enable')
  await send('Runtime.enable')
  await setWidth(1200)
  await open(modelFile, `&lang=${process.env.LANG_UI || 'en'}`)
  const dist = await ev(`(() => { const { camera, controls } = window.__h; return camera.position.distanceTo(controls.target) })()`)
  const text = await ev(`document.body.innerText`)
  check(/helper surface|Hilfsfl/.test(text), 'the file note names the hidden backdrop')
  check(dist < 40, `the camera stands ${dist.toFixed(1)} units from the target (a framing on a 200 m plane would be about 300 or more)`)
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  const out = process.argv[2] || join(dir, 'blend.png')
  writeFileSync(out, Buffer.from(shot.result.data, 'base64'))
  console.log('screenshot', out)
} catch (e) {
  console.error(e)
  failures++
} finally {
  chrome.kill()
  server.kill()
  await sleep(300)
  rmSync(dir, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} check(s) failed` : `\nall ${total} checks passed`)
process.exit(failures ? 1 : 0)
