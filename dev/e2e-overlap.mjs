#!/usr/bin/env node
// End-to-end test of the card "Fit" (overlaps between parts) and of the explode slider in headless Chromium through the plugin's harness.
// Works in both viewers.   node dev/e2e-overlap.mjs
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { browserPath } from './browser.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const plugin = join(here, '..')
const isStep = existsSync(join(plugin, 'samples', 'assembly.step'))
const dir = mkdtempSync(join(tmpdir(), 'studio-e2e-'))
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
const port = 8700 + rnd
const chromePort = 9600 + rnd
const server = spawn('python3', [join(here, 'harness_server.py'), String(port)], { stdio: 'ignore' })
const chrome = spawn(browserPath(), [
  '--headless=new', `--remote-debugging-port=${chromePort}`, '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--no-first-run',
  `--user-data-dir=${join(dir, 'profile')}`, 'about:blank'
], { stdio: 'ignore' })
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
const press = (id) => ev(`document.getElementById(${JSON.stringify(id)}).click()`)
const text = (id) => ev(`(document.getElementById(${JSON.stringify(id)}) || {}).textContent || ''`)
const frames = () => sleep(200)
const slide = (n) => ev(`(() => { const e = document.getElementById('explode'); e.value = '${n}'; e.dispatchEvent(new Event('input', { bubbles: true })) })()`)
// the middle of every part's box in the view, three.js' own numbers
const middles = () => ev(`(async () => { const THREE = await import('three'); return window.__h.parts.map((p) => { p.obj.updateWorldMatrix(true, false); return new THREE.Box3().setFromObject(p.obj).getCenter(new THREE.Vector3()).toArray() }) })()`)
const differ = (a, b) => Math.max(...a.map((p, i) => Math.hypot(...p.map((x, k) => x - b[i][k]))))
const answer = async () => {
  await press('ov-go')
  await waitFor(`document.documentElement.dataset.overlaps === 'idle'`, 60000, 'the end of the check')
  return text('ov-status')
}
const rows = () => ev(`[...document.querySelectorAll('#ov-out > .ov-list .ov-row')].map((r) => ({ text: r.textContent, pressed: r.getAttribute('aria-pressed') }))`)
const noFitAnswer = () => ev(`!document.querySelector('#ov-out .ov-row') && document.getElementById('ov-status').textContent === ''`)
const clickPair = () => ev(`document.querySelector('#ov-out .ov-row').click()`)
const explodeValue = () => ev(`document.getElementById('explode').value`)
const mark = () => ev(`(() => { let g = null; window.__h.scene.traverse((o) => { if (o.name === 'overlap') g = o }); return g ? { inModel: false, body: g.children.some((c) => c.isMesh), parts: window.__h.parts.some((p) => p.obj === g) } : null })()`)
const selectedRows = () => ev(`document.querySelectorAll('.part.sel').length`)
// moves one part in the scene onto another one (the test's own way to make an overlap; the viewers cannot move parts)
const push = (from, onto) => ev(`(async () => { const THREE = await import('three'); const { parts } = window.__h; const mid = (o) => { o.updateWorldMatrix(true, false); return new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()) }; const o = parts[${from}].obj; const d = mid(parts[${onto}].obj); const h = mid(o); const l = o.parent.worldToLocal(d.clone()).sub(o.parent.worldToLocal(h.clone())); if (o.matrixAutoUpdate) o.position.add(l); else o.matrix.premultiply(new THREE.Matrix4().makeTranslation(l.x, l.y, l.z)); o.updateMatrixWorld(true) })()`)
try {
  let tries = 0
  let targets
  while (tries++ < 100) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${chromePort}/json`)).json()
      if (targets.some((x) => x.type === 'page')) break
    } catch {
      // not up yet
    }
    await sleep(100)
  }
  ws = new WebSocket(targets.find((x) => x.type === 'page').webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  const errors = []
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pend.has(d.id)) {
      pend.get(d.id)(d)
      pend.delete(d.id)
    } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)
  }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false })
  await open(modelFile)
  await ev(`window.__h.chrome.tabs.select('parts')`)
  await ev(`document.getElementById('ov-card').open = true`)
  await frames()

  // ----- explode: a view only
  const home = await middles()
  await slide(60)
  await frames()
  const apart = await middles()
  check(differ(home, apart) > 1e-3, `the slider pulls the parts apart (${differ(home, apart).toFixed(3)})`)

  // ----- the numbers of the part card stay those of the assembly
  const cardNumbers = () => ev(`[...document.querySelectorAll('#part-card dd, #part-card .pc-dist')].map((e) => e.textContent)`)
  const pick = (i, mods) => ev(`document.querySelector('.part[data-i="${i}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, ...${JSON.stringify(mods || {})} }))`)
  const leaves = await ev(isStep ? `window.__h.rows.map((r, i) => (r.meshes.length === 1 && !r.group ? i : -1)).filter((i) => i >= 0)` : `window.__h.parts.map((_, i) => i)`)
  await slide(0)
  await pick(leaves[0])
  await pick(leaves[1], { metaKey: true })
  await frames()
  const calm = await cardNumbers()
  await slide(60)
  await frames()
  check(calm.length > 2 && JSON.stringify(await cardNumbers()) === JSON.stringify(calm), 'the card of two parts shows the same numbers while they are pulled apart')

  // ----- the check looks at the assembled model, also while the parts are apart
  const first = await answer()
  check(await ev(`document.documentElement.dataset.toolsRunner`) === 'worker', 'the check ran in the worker, not on the page')
  check(/\d+ parts checked/.test(first), `the answer names how many parts were checked ("${first}")`)
  check(await explodeValue() === '60' && differ(apart, await middles()) < 1e-9, 'the check leaves the parts pulled apart')
  const firstRows = await rows()
  await slide(0)
  await frames()
  check(differ(home, await middles()) < 1e-6, 'the slider at 0 puts every part back')
  check((await answer()) === first && (await rows()).length === firstRows.length, 'the same answer for the assembled view')

  // ----- an overlap: two parts at the same place
  const n = await ev(`window.__h.parts.length`)
  check(n >= 2, `the sample has several parts (${n})`)
  await push(0, 1)
  const found = await answer()
  const list = await rows()
  check(/pairs? overlaps?/.test(found) && list.length > firstRows.length, `a part inside another one is found ("${found}", ${list.length} rows)`)
  check(/deep/.test(list[0].text) && /\d/.test(list[0].text) && !/NaN|undefined/.test(list[0].text), `a row names the parts, the volume and the depth ("${list[0].text}")`)
  await clickPair()
  await frames()
  const m = await mark()
  check(m && m.body && !m.parts, 'a click on the pair shows the shared body, which is no part of the model')
  check((await rows())[0].pressed === 'true' && (await selectedRows()) >= 1, 'the row is pressed and the parts are selected')
  await slide(40)
  await frames()
  if (isStep) {
    check((await mark()) === null && (await rows())[0]?.pressed === 'false', 'pulling STEP parts apart takes the mark away and keeps the answer')
    await clickPair()
    await frames()
    check((await mark()) !== null && await explodeValue() === '0', 'a STEP pair puts the model together and shows the mark')
  } else {
    check((await mark()) === null && await noFitAnswer(), 'pulling the parts apart clears the mark, rows and status')
    check(await answer() === found && (await rows()).length === list.length && await explodeValue() === '40', 'checking again restores the answer and leaves the parts pulled apart')
    await ev(`window.__h.chrome.hooks.clearSelection()`)
    await clickPair()
    await frames()
    check(await explodeValue() === '0' && (await mark()) === null && await noFitAnswer() && (await selectedRows()) === 0, 'assembling on a pair click discards its answer without marking or selecting the stale pair')
    check(await answer() === found && (await rows()).length === list.length, 'checking the assembled model supplies fresh rows')
    await clickPair()
    await frames()
    check((await mark())?.body && (await rows())[0]?.pressed === 'true' && (await selectedRows()) >= 1, 'a fresh pair marks the overlap and selects its parts')
  }
  await clickPair()
  await frames()
  check((await mark()) === null, 'a second click takes the mark away')

  // ----- hidden parts are left out
  await press('l-none')
  check(/Fewer than two/.test(await answer()), 'with every part hidden there is nothing to compare')
  await press('l-all')

  // ----- cancel: the button is there while the check runs, and the card is ready again afterwards
  await ev(`(() => { document.getElementById('ov-go').focus(); document.getElementById('ov-go').click(); window.__stop = { shown: !document.getElementById('ov-stop').hidden, focus: document.activeElement.id }; document.getElementById('ov-stop').click() })()`)
  await waitFor(`document.documentElement.dataset.overlaps === 'idle'`, 10000, 'the end of the cancelled check')
  const stop = await ev(`window.__stop`)
  check(stop.shown && stop.focus === 'ov-stop', 'Cancel is shown and has the focus while the check runs')
  check(/Cancelled/.test(await text('ov-status')) && (await rows()).length === 0 && (await ev(`document.activeElement.id`)) === 'ov-go', 'after Cancel: it says so, no old rows, the focus is back on the button')

  // ----- a tool changes the model: the old answer is gone
  await answer()
  await press('tl-center')
  await sleep(600)
  check((await text('ov-status')) === '' && (await rows()).length === 0, 'a tool that changes the model takes the answer away')

  // ----- wide window: the frame of the Parts card goes around everything that is folded out in it
  await answer()
  await ev(`document.getElementById('bom-card').open = true`)
  await frames()
  const reach = await ev(`(() => { const b = (q) => document.querySelector(q).getBoundingClientRect().bottom; return [b('#tp-parts'), b('#ov-card'), b('#bom-card')] })()`)
  check(reach[0] >= Math.max(reach[1], reach[2]), `the Parts card is as tall as its content (${reach.map(Math.round)})`)
  await ev(`document.getElementById('bom-card').open = false`)

  // ----- narrow window: the card stays inside
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 800, deviceScaleFactor: 1, mobile: false })
  await sleep(400)
  await ev(`window.__h.chrome.tabs.select('parts')`)
  await answer()
  await frames()
  const outside = await ev(`[...document.querySelectorAll('#ov-card, #ov-go, #ov-status, .ov-row')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1) }).length`)
  check(outside === 0, 'at 420 px nothing of the card is outside the window')
  check(errors.length === 0, `no errors on the page (${errors.slice(0, 2).join(' | ')})`)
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
