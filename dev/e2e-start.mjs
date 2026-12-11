#!/usr/bin/env node
// End-to-end test of two things that were only checked in the source before: (V3) an empty new .3dview file shows the start page (drop area, no
// error box), and (V1) the Info card of a model with several parts shows Parts and Objects without the console complaint "no origin declared".
// Headless Chrome through the plugin's harness.   node dev/e2e-start.mjs
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { browserPath } from './browser.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const plugin = join(here, '..')
const isStep = existsSync(join(plugin, 'samples', 'assembly.step'))
const dir = mkdtempSync(join(tmpdir(), 'start-e2e-'))
const samples = join(dir, 'samples')
execFileSync('mkdir', ['-p', samples])
let modelFile
if (isStep) modelFile = join(plugin, 'samples', 'assembly.step')
else {
  execFileSync('python3', [join(here, 'make_samples.py'), '--out', samples], { stdio: 'ignore' })
  modelFile = join(samples, 'parts.glb')
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const rnd = Math.floor(Math.random() * 80)
const port = 8800 + rnd
const chromePort = 9300 + rnd
const server = spawn('python3', [join(here, 'harness_server.py'), String(port)], { stdio: 'ignore' })
const chrome = spawn(browserPath(), [
  '--headless=new', `--remote-debugging-port=${chromePort}`, '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--no-first-run',
  `--user-data-dir=${join(dir, 'profile')}`, 'about:blank'
], { stdio: 'ignore' })
const consoleLines = []
let failures = 0
const results = []
const check = (ok, what) => {
  results.push(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  console.log(results.at(-1))
  if (!ok) failures++
}
let ws
let id = 0
const pend = new Map()
const shotDir = process.env.CHROME_SHOTS || '' // pictures for a report: CHROME_SHOTS=<folder> node dev/e2e-chrome.mjs
if (shotDir) mkdirSync(shotDir, { recursive: true })
const shot = async (name) => {
  if (!shotDir) return
  const r = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(shotDir, `${name}.png`), Buffer.from(r.result.data, 'base64'))
}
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
}
// the studio section's controls, as a person would use them
const setCtl = (id, value) => ev(`(() => { const e = document.getElementById(${JSON.stringify(id)}); if (e.type === 'checkbox') e.checked = ${JSON.stringify(value)}; else e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event(e.tagName === 'SELECT' || e.type === 'checkbox' ? 'change' : 'input', { bubbles: true })) })()`)
const preset = (p) => setCtl('st-preset', p)
// draws a frame and reads the canvas in the same task (the drawing buffer is not kept): { w, h, px(x, y), data }
const frame = `(() => { const { renderer, scene, camera } = window.__h; renderer.render(scene, camera); const c = renderer.domElement; const cv = new OffscreenCanvas(c.width, c.height); const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0); return g.getImageData(0, 0, c.width, c.height) })()`
const pixels = (extra = '') => ev(`(() => { const d = ${frame}; const at = (x, y) => [...d.data.slice(4 * (y * d.width + x), 4 * (y * d.width + x) + 4)]; ${extra} })()`)
const corners = () => pixels(`return { w: d.width, h: d.height, tl: at(2, 2), bl: at(2, d.height - 3), tr: at(d.width - 3, 2), c: at(d.width >> 1, d.height >> 1) }`)
// frames are kept in the page (a canvas is millions of numbers: not sent through the debugger)
const snap = (name) => ev(`(() => { window.__f = window.__f || {}; window.__f[${JSON.stringify(name)}] = ${frame}.data; return true })()`)
// how many red-channel values of A are darker than B by more than `by` (in B's opaque pixels)
const darker = (a, b, by = 12) => ev(`(() => { const A = window.__f[${JSON.stringify(a)}], B = window.__f[${JSON.stringify(b)}]; let n = 0; for (let i = 0; i < A.length; i += 4) if (B[i] - A[i] > ${by} && A[i + 3] === 255) n++; return n })()`)
// the largest difference of the red channel between two frames, and how many values differ by more than `by`
const diff = (a, b, by = 20) => ev(`(() => { const A = window.__f[${JSON.stringify(a)}], B = window.__f[${JSON.stringify(b)}]; let n = 0, max = 0; for (let i = 0; i < A.length; i += 4) { const d = Math.abs(A[i] - B[i]); if (d > max) max = d; if (d > ${by}) n++ } return { n, max } })()`)

const key = (k) => ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true }))`)
const clickRow = (i, mods = {}) => ev(`document.querySelector('.part[data-i="${i}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, ...${JSON.stringify(mods)} }))`)
const selectedRows = () => ev(`[...document.querySelectorAll('.part.sel')].map((r) => Number(r.dataset.i))`)
const press = (id) => ev(`document.getElementById(${JSON.stringify(id)}).click()`)
const tabsNow = () => ev(`[...document.querySelectorAll('#side-tabs .tab')].filter((b) => !b.hidden).map((b) => b.id.replace(/^tab-\\d+-/, ''))`)
const tabLabel = (id) => ev(`[...document.querySelectorAll('#side-tabs .tab')].find((b) => b.id.endsWith(${JSON.stringify('-' + id)})).textContent`)
const current = () => ev(`document.querySelector('#side-tabs .tab[aria-selected="true"]').id.replace(/^tab-\\d+-/, '')`)
const visibleIn = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const r = e.getBoundingClientRect(); return !e.closest('[hidden]') && r.width > 0 && r.height > 0 })()`)
try {
  let tries = 0
  let targets
  while (tries++ < 50) {
    targets = await fetch(`http://127.0.0.1:${chromePort}/json`).then((r) => r.json()).catch(() => null)
    if (targets) break
    await sleep(200)
  }
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.consoleAPICalled') consoleLines.push(`${d.params.type}: ${(d.params.args || []).map((x) => x.value ?? x.description ?? '').join(' ')}`); if (d.method === 'Runtime.exceptionThrown') console.error('PAGE ERROR', d.params.exceptionDetails.exception?.description); if (d.id && pend.has(d.id)) { pend.get(d.id)({ result: d.result, error: d.error }); pend.delete(d.id) } }
  await new Promise((r) => (ws.onopen = r))
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 760, deviceScaleFactor: 1, mobile: false })
  const empty = join(dir, 'new.3dview')
  writeFileSync(empty, '')
  // V3: the file Orca creates for "new 3D viewer" is empty; it is handed over as text with the file type 3dview
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/h/index.html?file=${encodeURIComponent(empty)}&astext=1&lang=en` })
  await sleep(300)
  await waitFor(`document.documentElement.dataset.state === 'start'`, 30000, 'the start page for an empty .3dview')
  check(await visibleIn('#drop'), 'an empty .3dview shows the drop area (the start page)')
  check(!(await ev(`document.getElementById('msg').className.includes('err')`)), 'and no error box ("contains no geometry")')
  check((await ev(`document.getElementById('drop-title').textContent`)).length > 0, 'the start page has its title')
  // the same empty file as a .obj stays an error: an empty model file is not a start file
  const emptyObj = join(dir, 'empty.obj')
  writeFileSync(emptyObj, '')
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/h/index.html?file=${encodeURIComponent(emptyObj)}&astext=1&lang=en` })
  await sleep(300)
  await waitFor(`['error', 'start'].includes(document.documentElement.dataset.state)`, 30000, 'the empty .obj to settle')
  check((await ev(`document.documentElement.dataset.state`)) === 'error', 'an empty .obj is still reported as an error, not shown as a start page')
  // V1: a model with several parts; the Info card has its rows, none without an origin
  consoleLines.length = 0
  await open(modelFile)
  const rows = await ev(`[...document.querySelectorAll('dd[data-src]')].map((d) => ({ label: d.previousElementSibling?.textContent, src: d.dataset.src }))`)
  const labels = rows.map((r) => r.label)
  check(labels.includes('Parts'), `the Info card shows "Parts" (${labels.join(', ')})`)
  check(rows.every((r) => ['file', 'derived', 'ui'].includes(r.src)), 'every row has one of the three origins')
  check(rows.find((r) => r.label === 'Parts')?.src === 'file', '"Parts" is a number the file itself states')
  check(!consoleLines.some((l) => /no origin declared/.test(l)), `no "no origin declared" in the console (${consoleLines.length} console lines)`)
  console.log(failures ? `\n${failures} check(s) failed` : `\nall ${results.length} checks passed`)
} catch (e) {
  console.error('ERROR', e.message)
  failures++
} finally {
  chrome.kill()
  server.kill()
  await sleep(500)
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}
process.exit(failures ? 1 : 0)
