#!/usr/bin/env node
// End-to-end test of the A/B comparison (stage 1) in headless Chrome through the plugin's harness: B is added with a second file, the two views
// sit side by side, the cameras are linked (and can be parted), a unit that differs is marked, nothing is scaled, B is released on Close B and on
// Close, a replacement that cannot be read leaves the old B, and the single view is as before once the comparison ends.   node dev/e2e-compare.mjs  (needs Playwright's Chromium; not part of `npm test`)
// Only Playwright's own Chromium is started (own temporary profile, own debugging port). Never Google Chrome, never a running Chrome session, no
// other browser, and nothing is installed: when Playwright's Chromium is not there the script says so and ends with status 1.
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// The newest Playwright Chromium on this machine (Playwright's browser folders only), or null. It only looks, it never installs.
function findPlaywrightChromium() {
  const roots = []
  if (process.env.PLAYWRIGHT_BROWSERS_PATH && process.env.PLAYWRIGHT_BROWSERS_PATH !== '0') roots.push(process.env.PLAYWRIGHT_BROWSERS_PATH)
  roots.push(join(homedir(), 'Library', 'Caches', 'ms-playwright'), join(homedir(), '.cache', 'ms-playwright'))
  const found = []
  for (const root of roots) {
    let names = []
    try { names = readdirSync(root) } catch { continue }
    for (const name of names) {
      const m = /^(chromium|chromium_headless_shell)-(\d+)$/.exec(name)
      if (!m) continue
      const base = join(root, name)
      let subs = []
      try { subs = readdirSync(base) } catch { continue }
      for (const sub of subs) {
        const candidates = m[1] === 'chromium'
          ? [join(base, sub, 'Chromium.app', 'Contents', 'MacOS', 'Chromium'), join(base, sub, 'chrome')]
          : [join(base, sub, 'chrome-headless-shell')]
        for (const exe of candidates) if (existsSync(exe)) found.push({ exe, rev: Number(m[2]), shell: m[1] !== 'chromium' })
      }
    }
  }
  found.sort((a, b) => b.rev - a.rev || Number(a.shell) - Number(b.shell))
  return found[0] || null
}
const browser = findPlaywrightChromium()
if (!browser) {
  console.error('dev/e2e-compare.mjs: Playwright Chromium was not found (looked in PLAYWRIGHT_BROWSERS_PATH and the ms-playwright folders of the user cache).')
  console.error('This script starts only Playwright Chromium: no other browser, not even an installed one, no automatic install. Install it yourself (npx playwright install chromium) and run the script again.')
  process.exit(1)
}

const here = dirname(fileURLToPath(import.meta.url))
const plugin = join(here, '..')
const dir = mkdtempSync(join(tmpdir(), 'studio-e2e-'))
const samples = join(dir, 'samples')
execFileSync('mkdir', ['-p', samples])
execFileSync('python3', [join(here, 'make_samples.py'), '--out', samples], { stdio: 'ignore' })
const modelFile = join(samples, 'parts.glb') // A: a GLB (meters)
const fileB = join(samples, 'bracket.stl') // B: an STL (its unit is not stated, so it differs from A's)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const rnd = Math.floor(Math.random() * 80)
const port = 9000 + rnd
const chromePort = 9500 + rnd
const server = spawn('python3', [join(here, 'harness_server.py'), String(port)], { stdio: 'ignore' })
const chrome = spawn(browser.exe, [
  ...(browser.shell ? ['--headless'] : ['--headless=new']), `--remote-debugging-port=${chromePort}`, '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--no-first-run',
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
const count = (expr) => ev(`(${expr}).length`)
// B is handed over through its file input, as the picker does: the harness serves the bytes
const addB = (file, name) => ev(`(async () => {
  const bytes = await (await fetch('/file?p=' + encodeURIComponent(${JSON.stringify(file)}))).arrayBuffer()
  const dt = new DataTransfer(); dt.items.add(new File([bytes], ${JSON.stringify(name)}))
  const input = document.getElementById('file-input-b'); input.files = dt.files; input.dispatchEvent(new Event('change'))
})()`)
const bShown = (ms = 60000) => waitFor(`window.__h.compare.hasModel`, ms, 'B to be shown')
const poses = () => ev(`(() => { const h = window.__h, c = h.compare; return { a: h.camera.position.toArray(), b: c.camera ? c.camera.position.toArray() : null } })()`)
const near = (u, v) => u && v && u.every((x, i) => Math.abs(x - v[i]) < 1e-6)
try {
  let tries = 0
  let targets
  while (tries++ < 50) {
    targets = await fetch(`http://127.0.0.1:${chromePort}/json`).then((r) => r.json()).catch(() => null)
    if (targets) break
    await sleep(200)
  }
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') console.error('PAGE ERROR', d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); if (d.id && pend.has(d.id)) { pend.get(d.id)({ result: d.result, error: d.error }); pend.delete(d.id) } }
  await new Promise((r) => (ws.onopen = r))
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
  await open(modelFile)
  await sleep(400)

  const cubeTop0 = await ev(`Math.round(document.getElementById('viewcube').getBoundingClientRect().top - document.getElementById('stage').getBoundingClientRect().top)`) // the cube's own place in the single view
  // single view first: one canvas in use, no comparison parts showing
  check(await ev(`document.getElementById('gl-b').hidden && document.getElementById('cmp').hidden && !document.getElementById('stage').classList.contains('cmp-on')`), 'single view: the second canvas and the comparison bar are hidden')
  check(await ev(`window.__h.compare.active === false && window.__h.compare.renderer === null`), 'single view: no second renderer exists')
  const w0 = await ev(`document.getElementById('gl').clientWidth`)
  const stageW = await ev(`document.getElementById('stage').clientWidth`)
  check(Math.abs(w0 - stageW) <= 1, `single view: the canvas takes the whole stage (${w0} of ${stageW})`)
  check(await ev(`!document.getElementById('b-compare').disabled && document.getElementById('b-compare').getAttribute('aria-pressed') === 'false'`), 'the Compare button is there once a file is open')

  // turn the comparison on (the picker would open: here B is handed over directly)
  await ev(`document.getElementById('file-input-b').click = () => {}`) // headless Chrome has no file dialog
  await press('b-compare')
  await sleep(300)
  check(await ev(`document.getElementById('stage').classList.contains('cmp-on') && !document.getElementById('gl-b').hidden && document.getElementById('b-compare').getAttribute('aria-pressed') === 'true'`), 'Compare: the stage is in comparison mode')
  const halves = await ev(`(() => { const a = document.getElementById('gl').getBoundingClientRect(), b = document.getElementById('gl-b').getBoundingClientRect(); return { aw: a.width, bw: b.width, aRight: a.right, bLeft: b.left } })()`)
  check(Math.abs(halves.aw - halves.bw) <= 2 && halves.aRight <= halves.bLeft + 1, `two views side by side, equal widths (${JSON.stringify(halves)})`)
  check(/B:/.test(await ev(`document.getElementById('cmp-b').textContent`)), 'B says how to fill it while empty')

  await addB(fileB, 'bracket.stl')
  await bShown()
  await sleep(300)
  const heads = await ev(`({ a: document.getElementById('cmp-a').textContent, b: document.getElementById('cmp-b').textContent, units: document.getElementById('cmp-units').hidden ? '' : document.getElementById('cmp-units').textContent })`)
  check(/^A · /.test(heads.a) && /GLB/.test(heads.a), `the head of A names the file and its type (${heads.a})`)
  check(/^B · bracket\.stl · STL · /.test(heads.b), `the head of B names the file and its type (${heads.b})`)
  check(/At least one unit is unconfirmed/.test(heads.units) && /Confirm the units to compare sizes or measure distances/.test(heads.units), `units that differ or are guessed are marked (${heads.units})`)
  const nums = await ev(`(() => { const d = document.getElementById('cmp-nums'); d.open = true; return { hidden: d.hidden, rows: [...document.querySelectorAll('#cmp-nums-table tr')].map((tr) => [...tr.children].map((c) => c.textContent)), note: document.getElementById('cmp-nums-note').textContent } })()`)
  check(!nums.hidden && nums.rows.length >= 2, `the numbers of A and B are shown (${JSON.stringify(nums.rows.slice(0, 3))})`)
  check(nums.rows.some((r) => r[0] === 'Triangles' && /^[+\u2212]|^0$/.test(r[3])) && !nums.rows.some((r) => /^Size|^Volume/.test(r[0])), 'a GLB in metres against an STL without a unit: triangles are compared, sizes and volume are not')
  check(/requires the same confirmed unit for both models/.test(nums.note), 'the table says why the sizes are not compared')
  const sizes = await ev(`(() => { const c = window.__h.compare, i = c.info(); const s = c.model.scale; return { size: i.size, scale: [s.x, s.y, s.z] } })()`)
  check(sizes.scale.join() === '1,1,1', 'B is not scaled')
  // the size B shows is the size of the file: the same number as a single view of that file would give
  const own = await ev(`(() => { const c = window.__h.compare, b = c.box; return [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z].map((v) => Math.round(v * 1e6) / 1e6) })()`)
  check(own.every((v) => v > 0), 'B has a real size in the scene')
  check(await ev(`window.__h.compare.scene !== window.__h.scene`), 'each view has its own scene')
  check((await ev(`document.documentElement.dataset.state`)) === 'ok', 'the viewer is in a good state with both files shown')

  // the orientation cube lies under the headers and the unit note (one line or several), in a wide window and a narrow one, and is still hit by a click
  const overlap = (r, q) => r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom
  const surfaces = () => ev(`(() => { const R = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } }; const cube = document.getElementById('viewcube'); const u = document.getElementById('cmp-units'); const c = cube.querySelector('canvas'); const cr = c.getBoundingClientRect(); const hit = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2); return { cube: R(cube), a: R(document.getElementById('cmp-a')), b: R(document.getElementById('cmp-b')), units: u.hidden ? null : R(u), unitsLines: u.hidden ? 0 : Math.round(u.getBoundingClientRect().height / (parseFloat(getComputedStyle(u).lineHeight) || 16)), shown: !cube.hidden, hit: !!hit && cube.contains(hit) } })()`)
  for (const [w, h] of [[1200, 800], [900, 700], [520, 800]]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    await sleep(500)
    const f = await surfaces()
    check(f.shown && f.units && !overlap(f.cube, f.a) && !overlap(f.cube, f.b) && !overlap(f.cube, f.units), `${w} px wide: the cube (${Math.round(f.cube.top)}-${Math.round(f.cube.bottom)}) does not overlap the headers or the unit note (${f.unitsLines} line(s), bottom ${Math.round(f.units ? f.units.bottom : 0)})`)
    check(f.hit, `${w} px wide: a click at the middle of the cube hits the cube`)
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
  await sleep(400)

  // the cameras are linked: moving A moves B
  await ev(`(() => { const { camera, controls } = window.__h; camera.position.x += 0.37; controls.update() })()`)
  await sleep(200)
  let p = await poses()
  check(near(p.a, p.b), `linked: B follows A (${JSON.stringify(p)})`)
  await ev(`(() => { const c = window.__h.compare; c.camera.position.y += 0.21; c.controls.update() })()`)
  await sleep(200)
  p = await poses()
  check(near(p.a, p.b), 'linked: A follows B')
  // parted: they move on their own
  await ev(`(() => { const e = document.getElementById('cmp-link'); e.checked = false; e.dispatchEvent(new Event('change')) })()`)
  await ev(`(() => { const { camera, controls } = window.__h; camera.position.x += 0.5; controls.update() })()`)
  await sleep(200)
  p = await poses()
  check(!near(p.a, p.b), 'parted: B stays where it is when A moves')
  await ev(`(() => { const e = document.getElementById('cmp-link'); e.checked = true; e.dispatchEvent(new Event('change')) })()`)
  p = await poses()
  check(near(p.a, p.b), 'linked again: B takes the view of A')

  // B is not kept for the next start
  const kept = await ev(`indexedDB.databases ? indexedDB.databases().then((l) => l.length) : -1`)
  const keepText = await ev(`document.getElementById('keep-text').textContent`)
  check(!/bracket/.test(keepText), `the kept-file note does not name B (${JSON.stringify(keepText)}; ${kept} databases)`)

  // replace B with a file that is not a model: the old B stays until a new one has been read and checked, and the person is told why
  const oldB = await ev(`window.__h.compare.model.uuid`)
  const oldHead = await ev(`document.getElementById('cmp-b').textContent`)
  await ev(`(async () => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(10)], 'nothing.glb')); const i = document.getElementById('file-input-b'); i.files = dt.files; i.dispatchEvent(new Event('change')) })()`)
  await waitFor(`document.getElementById('cmp-status').dataset.kind === 'error' && document.getElementById('cmp-cancel-b').hidden`, 20000, 'the message for a file that cannot be read')
  const why = await ev(`(() => { const e = document.getElementById('cmp-status'); return { text: e.textContent, shown: e.getClientRects().length > 0 } })()`)
  check(why.shown && /This GLB file \(.+\) cannot be read\./.test(why.text), `a file that cannot be read is said so (${JSON.stringify(why.text)})`)
  const kept1 = await ev(`(() => { const c = window.__h.compare; return { has: c.hasModel, uuid: c.model && c.model.uuid, inScene: Boolean(c.model && c.model.parent), head: document.getElementById('cmp-b').textContent, button: document.getElementById('cmp-open').textContent } })()`)
  check(kept1.has && kept1.uuid === oldB && kept1.inScene && kept1.head === oldHead && /bracket\.stl/.test(kept1.head) && kept1.button === 'Replace B…', `and the old B stays (${kept1.head})`)

  // a replacement that can be read takes the place of the old B
  await addB(fileB, 'bracket.stl')
  await waitFor(`window.__h.compare.model && window.__h.compare.model.uuid !== ${JSON.stringify(oldB)}`, 60000, 'the new B in place of the old one')
  check(await ev(`document.getElementById('cmp-status').hidden`), 'a readable replacement takes the place of the old B and the message goes')

  // Close B: the file is given back, the view stays
  await press('cmp-close-b')
  check((await ev(`window.__h.compare.hasModel === false && window.__h.compare.active === true`)), 'Close B: B is gone, the comparison stays open')
  check(await ev(`document.getElementById('cmp-nums').hidden`), 'Close B: the numbers go with B')
  const geoAfter = await ev(`window.__h.compare.renderer.info.memory.geometries`)
  check(geoAfter <= 3, `Close B: B's geometries are not held on the GPU (${geoAfter} left, only helpers)`)

  // End: everything back, the single view as before
  await addB(fileB, 'bracket.stl')
  await bShown()
  await press('b-compare')
  await sleep(300)
  check(await ev(`window.__h.compare.active === false && document.getElementById('gl-b').hidden && document.getElementById('cmp').hidden && !document.getElementById('stage').classList.contains('cmp-on')`), 'ending: the second view is closed and hidden')
  const w1 = await ev(`document.getElementById('gl').clientWidth`)
  check(Math.abs(w1 - stageW) <= 1, `ending: A is back to the whole stage (${w1} of ${stageW})`)
  check(await ev(`!document.getElementById('stage').style.getPropertyValue('--cmp-cube-top') && Math.round(document.getElementById('viewcube').getBoundingClientRect().top - document.getElementById('stage').getBoundingClientRect().top)`) === cubeTop0, `ending: the cube is back at its own place (${cubeTop0} px from the top of the view, as before the comparison)`)
  check((await ev(`document.documentElement.dataset.state`)) === 'ok' && (await count(`window.__h.parts`)) > 0, 'ending: A is still shown')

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
