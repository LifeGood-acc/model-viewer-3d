#!/usr/bin/env node
// End-to-end test of the A/B comparison, stage 2, in Playwright's own headless Chromium through the plugin's harness: the section cuts A and B at the
// same place in the world, B has its own shading and opacity, and the overlay draws B inside A's scene (A grey, B orange) and gives everything back.
//   node dev/e2e-compare2.mjs  (needs Playwright's Chromium; not part of `npm test`)
// Only Playwright's own Chromium is started (own temporary profile, own debugging port). Never Google Chrome, no other browser, nothing is installed.
import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runDeviationCases } from './e2e-deviation-cases.mjs'
import { browserPath } from './browser.mjs'

const deviation = process.argv.includes('--deviation')

const browser = browserPath()
const here = dirname(fileURLToPath(import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'studio-e2e-'))
const samples = join(dir, 'samples')
const profile = join(dir, 'profile')
const fixturePort = join(dir, 'fixture-port')
const modelFile = join(samples, 'parts.glb') // A: a GLB (meters)
const fileB = join(samples, 'bracket.stl') // B: an STL (its unit is not stated, so it differs from A's)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const START_MS = 15_000
const CDP_MS = 15_000
const CLEANUP_MS = 1500
let port
let interrupted = null
function startProcess(name, program, args) {
  // Each launch owns a new process group. Chromium can leave workers after its leader exits.
  const child = spawn(program, args, { detached: true, stdio: ['ignore', 'ignore', 'pipe'] })
  const group = child.pid
  let diagnostics = ''
  let launchError = null
  let closed = false
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (text) => { diagnostics = (diagnostics + text).slice(-4096) })
  child.stderr.on('error', (error) => { diagnostics = (diagnostics + '\n' + error.message).slice(-4096) })
  child.on('error', (error) => { launchError = error.message })
  child.once('close', () => { closed = true })
  const stopped = () => launchError || child.exitCode !== null || child.signalCode !== null
  function signalGroup(signal) {
    if (!group) return false
    try {
      process.kill(-group, signal)
      return true
    } catch (error) {
      if (error.code === 'ESRCH') return false
      throw error
    }
  }
  async function waitForEnd() {
    const deadline = Date.now() + CLEANUP_MS
    do {
      if (closed && !signalGroup(0)) return true
      await sleep(50)
    } while (Date.now() < deadline)
    return closed && !signalGroup(0)
  }
  return {
    stopped,
    report: () => [`${name}: ${launchError ?? child.signalCode ?? child.exitCode ?? 'running'}`, diagnostics.trim()].filter(Boolean).join('\n'),
    async stop() {
      try {
        signalGroup('SIGTERM')
        if (await waitForEnd()) return
        signalGroup('SIGKILL')
        if (!await waitForEnd()) throw new Error(`${name} did not close its process group and stderr within the cleanup limit.`)
      } finally {
        child.stderr.destroy()
        child.unref()
      }
    },
  }
}

// Load the existing fixture handler and publish the port only after the kernel binds it to this process.
const serveFixture = String.raw`
from http.server import ThreadingHTTPServer
from pathlib import Path
import runpy
import sys

handler = runpy.run_path(sys.argv[1])["H"]
handler.sample_dir = str(Path(sys.argv[2]).resolve(strict=True))
with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
    Path(sys.argv[3]).write_text(f"{server.server_port}\n", encoding="ascii")
    server.serve_forever()
`
let server
let chrome

async function waitForLaunchFile(file, validate, owner) {
  const deadline = Date.now() + START_MS
  do {
    if (interrupted) throw interrupted
    if (owner.stopped()) throw new Error(`Process exited before publishing ${file}.`)
    try {
      const value = validate(readFileSync(file, 'utf8'))
      if (value) return value
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    await sleep(50)
  } while (Date.now() < deadline)
  throw new Error(`Timed out waiting for ${file}.`)
}
const parsePort = (text) => /^\d{1,5}\n?$/.test(text) && Number(text) > 0 && Number(text) <= 65535 ? Number(text) : null
function browserEndpoint(text) {
  const lines = text.trim().split(/\r?\n/)
  const port = parsePort(lines[0])
  const path = lines[1]
  return lines.length === 2 && port && /^\/devtools\/browser\/[a-f0-9-]{36}$/i.test(path) ? `ws://127.0.0.1:${port}${path}` : null
}
let failures = 0
const results = []
const check = (ok, what) => {
  results.push(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  console.log(results.at(-1))
  if (!ok) failures++
}
function connectCdp(url) {
  const socket = new WebSocket(url)
  const pending = new Map()
  let nextId = 0
  let failed = null
  let settleOpen
  let rejectOpen
  const ready = new Promise((resolve, reject) => { settleOpen = resolve; rejectOpen = reject })
  const openTimer = setTimeout(() => close(new Error('Timed out opening the Chromium WebSocket.')), START_MS)
  function close(error = new Error('Chromium WebSocket closed by the harness.')) {
    if (failed) return
    failed = error
    clearTimeout(openTimer)
    rejectOpen(error)
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer)
      reject(error)
    }
    pending.clear()
    if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) socket.close()
  }
  socket.addEventListener('open', () => { clearTimeout(openTimer); settleOpen() })
  socket.addEventListener('error', () => close(new Error('Chromium WebSocket failed.')))
  socket.addEventListener('close', ({ code, reason }) => close(new Error(`Chromium WebSocket closed (${code}${reason ? `: ${reason}` : ''}).`)))
  socket.addEventListener('message', ({ data }) => {
    if (failed) return
    try {
      const response = JSON.parse(data)
      if (response.method === 'Runtime.exceptionThrown' && response.sessionId === session) {
        const detail = response.params.exceptionDetails
        console.error('PAGE ERROR', detail.exception?.description || detail.text)
      }
      if ((response.method === 'Target.detachedFromTarget' && response.params.sessionId === session) ||
          (response.method === 'Inspector.detached' && response.sessionId === session)) {
        close(new Error('Chromium detached the test tab.'))
        return
      }
      const request = pending.get(response.id)
      if (!request) return
      if (response.sessionId !== request.sessionId) throw new Error(`Unexpected CDP session for ${request.method}.`)
      pending.delete(response.id)
      clearTimeout(request.timer)
      if (response.error) request.reject(new Error(`${request.method}: ${response.error.message}`))
      else request.resolve(response)
    } catch (error) {
      close(error)
    }
  })
  return {
    ready,
    close,
    send(method, params, sessionId) {
      return new Promise((resolve, reject) => {
        if (failed || socket.readyState !== WebSocket.OPEN) {
          reject(failed ?? new Error(`Chromium WebSocket unavailable for ${method}.`))
          return
        }
        const id = ++nextId
        const timer = setTimeout(() => close(new Error(`CDP timed out: ${method}.`)), CDP_MS)
        pending.set(id, { method, sessionId, resolve, reject, timer })
        try {
          socket.send(JSON.stringify({ id, method, params, sessionId }))
        } catch (error) {
          close(error)
        }
      })
    },
  }
}
let cdp
let session
const send = (method, params = {}) => cdp.send(method, params, session)
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    interrupted ??= new Error(`Interrupted by ${signal}.`)
    cdp?.close(interrupted)
  })
}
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
const open = async (file, extra = '&lang=en') => {
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/h/index.html?file=${encodeURIComponent(file)}${extra}` })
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

async function testOverlay() {
  await open(modelFile)
  await sleep(400)

  const stageW = await ev(`document.getElementById('stage').clientWidth`)
  await ev(`document.getElementById('file-input-b').click = () => {}`) // headless Chrome has no file dialog
  await press('b-compare')
  await sleep(300)
  await addB(fileB, 'bracket.stl')
  await bShown()
  await sleep(500)
  // pixels of a canvas as the page draws them now: render, read in the same task (no preserveDrawingBuffer needed); returns { n: drawn pixels, orange, grey, maxA }
  const px = (id, which) => ev(`(async () => {
    const h = window.__h, c = h.compare
    const sc = ${JSON.stringify(which)} === 'b' ? c.scene : h.scene, bg = sc.background
    sc.background = null // the background would make every pixel count
    const hid = []
    if (${JSON.stringify(which)} === 'b') for (const o of c.scene.children) if (o.visible && o !== c.model.parent.parent && !o.isCamera) { o.visible = false; hid.push(o) } // only B itself: the helper lines (grid, axes, box) are no part of the look
    if (${JSON.stringify(which)} === 'b') c.renderer.render(c.scene, c.camera); else h.renderer.render(h.scene, h.camera)
    const cv = document.getElementById(${JSON.stringify(id)})
    const url = cv.toDataURL('image/png'); sc.background = bg
    for (const o of hid) o.visible = true
    const img = new Image(); img.src = url; await img.decode()
    const k = document.createElement('canvas'); k.width = cv.width; k.height = cv.height
    const g = k.getContext('2d'); g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, k.width, k.height).data
    let n = 0, orange = 0, maxA = 0, opaque = 0
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3]
      if (a > 8) { n++; if (a > maxA) maxA = a }
      if (a > 200) opaque++
      if (a > 200 && d[i] > d[i + 2] + 50 && d[i] > d[i + 1]) orange++ // B's dark orange (OVERLAY_TINT), lit
    }
    return { n, orange, maxA, opaque }
  })()`)
  const bMats = () => ev(`(() => { const r = []; window.__h.compare.model.traverse((o) => { if (o.isMesh) r.push(o.material) }); return r.length })()`)
  const planeOf = (who) => ev(`(() => { const out = []; const f = (o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.clippingPlanes && m.clippingPlanes[0]) out.push([m.clippingPlanes[0].normal.toArray(), m.clippingPlanes[0].constant]) }; ${who === 'a' ? 'window.__h.parts.forEach((p) => f(p.obj))' : 'window.__h.compare.model.traverse(f)'}; return out })()`)

  // ---- the section on both
  const b0 = await px('gl-b', 'b')
  check(b0.n > 200, `B is drawn (${b0.n} pixels)`)
  await ev(`(() => { const s = document.getElementById('sec-axis'); s.value = 'y'; s.dispatchEvent(new Event('change')); const p = document.getElementById('sec-pos'); p.value = '50'; p.dispatchEvent(new Event('input')) })()`)
  await sleep(300)
  const pa = await planeOf('a')
  const pb = await planeOf('b')
  check(pa.length > 0 && pb.length > 0 && JSON.stringify(pa[0]) === JSON.stringify(pb[0]), `the same world plane is on A and on B (${JSON.stringify(pa[0])} / ${JSON.stringify(pb[0])})`)
  const b1 = await px('gl-b', 'b')
  check(b1.n < b0.n * 0.95, `the section cuts B: fewer pixels (${b0.n} -> ${b1.n})`)
  await ev(`(() => { const f = document.getElementById('sec-flip'); f.checked = true; f.dispatchEvent(new Event('change')) })()`)
  await sleep(200)
  const pb2 = await planeOf('b')
  check(pb2.length > 0 && pb2[0][0][1] === -pb[0][0][1], 'Flip side flips the plane on B too')

  // ---- B's shading and opacity
  await ev(`(() => { const s = document.getElementById('sec-axis'); s.value = ''; s.dispatchEvent(new Event('change')) })()`)
  await sleep(200)
  check((await planeOf('b')).length === 0 && (await planeOf('a')).length === 0, 'section off: nothing clipped on A or B')
  const colorB = await ev(`(() => { let c = null; window.__h.compare.model.traverse((o) => { if (o.isMesh && !c) c = o.material.color && o.material.color.getHex() }); return c })()`)
  await ev(`(() => { const s = document.getElementById('cmp-shading'); s.value = 'solid'; s.dispatchEvent(new Event('change')) })()`)
  const solidB = await ev(`(() => { let c = null; window.__h.compare.model.traverse((o) => { if (o.isMesh && !c) c = o.material.color && o.material.color.getHex() }); return c })()`)
  check(solidB === 0xc8ccd2, `B shading "solid gray" (${colorB && colorB.toString(16)} -> ${solidB && solidB.toString(16)})`)
  const aShading = await ev(`document.getElementById('shading').value`)
  check(aShading === 'original', 'A\'s own shading is not touched by B\'s')
  const bSolid = await px('gl-b', 'b')
  await ev(`(() => { const o = document.getElementById('cmp-opacity'); o.value = '30'; o.dispatchEvent(new Event('input')) })()`)
  await sleep(200)
  const b2 = await px('gl-b', 'b')
  check(b2.n > 100 && b2.opaque < bSolid.opaque * 0.15, `B at 30 % opacity is see-through (${bSolid.opaque} opaque pixels -> ${b2.opaque})`)
  await ev(`(() => { const s = document.getElementById('cmp-shading'); s.value = 'original'; s.dispatchEvent(new Event('change')); const o = document.getElementById('cmp-opacity'); o.value = '100'; o.dispatchEvent(new Event('input')) })()`)

  // ---- the overlay
  const aMatsBefore = await ev(`JSON.stringify(window.__h.parts.map((p) => [].concat(p.obj.material).map((m) => [m.polygonOffset, m.transparent, m.opacity])))`)
  await ev(`(() => { const c = document.getElementById('cmp-overlay'); c.checked = true; c.dispatchEvent(new Event('change')) })()`)
  await sleep(500)
  const glw = await ev(`document.getElementById('gl').getBoundingClientRect().width`)
  check(Math.abs(glw - stageW) <= 1 && (await ev(`document.getElementById('gl-b').hidden`)), `overlay: one view over the whole stage (${glw} of ${stageW}), B's canvas is quiet`)
  check(await ev(`document.getElementById('shading').value === 'solid' && !document.getElementById('cmp-legend').hidden`), 'overlay: A turns grey and the legend says what the colours mean')
  check(await ev(`window.__h.compare.overlay && window.__h.compare.model.parent.parent.parent === window.__h.modelRoot.parent && window.__h.modelRoot.parent.parent === window.__h.scene`), 'overlay: B stands in A\'s scene (no copy), under the turntable with A')
  const o1 = await px('gl', 'a')
  check(o1.n > 200 && o1.orange > 0, `overlay: orange pixels of B appear in A's view (${o1.orange} of ${o1.n})`)
  await ev(`(() => { const s = document.getElementById('cmp-sticks'); s.value = 'a'; s.dispatchEvent(new Event('change')) })()`)
  await sleep(200)
  check(await ev(`document.getElementById('cmp-legend').textContent.startsWith('Orange: B, or equal')`), 'overlay: "what A has beyond B" changes the legend')
  await ev(`(() => { const s = document.getElementById('cmp-align'); s.value = 'floor'; s.dispatchEvent(new Event('change')) })()`)
  await sleep(200)
  check(await ev(`window.__h.compare.overlay.align === 'floor'`), 'overlay: floor and middle is the choice of the person, never automatic')
  // a section in the overlay cuts both (one scene)
  await ev(`(() => { const s = document.getElementById('sec-axis'); s.value = 'y'; s.dispatchEvent(new Event('change')) })()`)
  await sleep(200)
  const pa3 = await planeOf('a')
  const pb3 = await planeOf('b')
  check(pa3.length > 0 && pb3.length > 0 && JSON.stringify(pa3[0]) === JSON.stringify(pb3[0]), 'overlay: the section cuts A and B with one plane')
  await ev(`(() => { const s = document.getElementById('sec-axis'); s.value = ''; s.dispatchEvent(new Event('change')) })()`)

  // switching off: everything back
  await ev(`(() => { const c = document.getElementById('cmp-overlay'); c.checked = false; c.dispatchEvent(new Event('change')) })()`)
  await sleep(500)
  const glw2 = await ev(`document.getElementById('gl').getBoundingClientRect().width`)
  check(Math.abs(glw2 - stageW / 2) <= 2 && !(await ev(`document.getElementById('gl-b').hidden`)), `overlay off: side by side again (${glw2})`)
  check(await ev(`document.getElementById('shading').value === 'original'`), 'overlay off: A\'s own shading is back')
  const aMatsAfter = await ev(`JSON.stringify(window.__h.parts.map((p) => [].concat(p.obj.material).map((m) => [m.polygonOffset, m.transparent, m.opacity])))`)
  check(aMatsAfter === aMatsBefore, 'overlay off: A\'s materials are exactly as before (offset, transparency, opacity)')
  check(await ev(`window.__h.compare.model.parent.parent.parent === window.__h.compare.scene`), 'overlay off: B is back in its own scene')
  const b3 = await px('gl-b', 'b')
  check(b3.n > 200, 'overlay off: B is drawn in its own view again')

  // ---- review 1 (URTEIL-1137): one check per point
  const ovOn = async (on) => { await ev(`(() => { const c = document.getElementById('cmp-overlay'); c.checked = ${on}; c.dispatchEvent(new Event('change')) })()`); await sleep(400) }
  // point 1: at 360 px and at 1200 px nothing of the bottom of the comparison lies on anything else (numbers open, legend, B's bar, the bar)
  const overlaps = () => ev(`(() => {
    const els = ['cmp-nums', 'cmp-status', 'cmp-legend', 'cmp-btools'].map((id) => document.getElementById(id)).concat([document.querySelector('#cmp-dock > .cmp-tools:not(.cmp-btools)')])
    const rs = els.filter((e) => e && !e.hidden && e.getClientRects().length).map((e) => [e.id || 'cmp-tools', e.getBoundingClientRect()])
    const st = document.getElementById('stage').getBoundingClientRect()
    const bad = []
    for (let i = 0; i < rs.length; i++) {
      const [n, r] = rs[i]
      if (r.left < st.left - 0.5 || r.right > st.right + 0.5) bad.push(n + ' leaves the stage')
      for (let j = i + 1; j < rs.length; j++) { const [m, q] = rs[j]; if (r.left < q.right - 0.5 && q.left < r.right - 0.5 && r.top < q.bottom - 0.5 && q.top < r.bottom - 0.5) bad.push(n + ' / ' + m) }
    }
    return { n: rs.length, bad }
  })()`)
  await ovOn(true)
  await ev(`document.getElementById('cmp-nums').open = true`)
  for (const [w, hgt] of [[360, 700], [1200, 800]]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: hgt, deviceScaleFactor: 1, mobile: false })
    await sleep(500)
    const o = await overlaps()
    check(o.n >= 4 && o.bad.length === 0, `point 1: at ${w} px the numbers, the legend and both bars do not overlap (${o.n} shown; ${o.bad.join(', ') || 'none'})`)
  }
  await ev(`document.getElementById('cmp-nums').open = false`)
  // point 3: the view kept when the panel is hidden holds A's own look, not the grey of the overlay
  check(await ev(`window.__h.state.shading === 'solid' && window.__h.viewState().shading === 'original'`), 'point 3: the kept view says "original" while A is grey for the overlay')
  // point 5: the turntable turns A and B together
  const spun = await ev(`(() => {
    const h = window.__h, sp = h.modelRoot.parent, T = h.camera.position.constructor
    const pa = new T(), pb = new T(), qa = new T(), qb = new T()
    let mb = null; h.compare.model.traverse((o) => { if (!mb && o.geometry) mb = o })
    const ma = h.parts[0].obj
    sp.updateMatrixWorld(true); ma.getWorldPosition(pa); mb.getWorldPosition(pb)
    const keep = sp.matrix.clone(), auto = sp.matrixAutoUpdate
    sp.matrixAutoUpdate = false; sp.matrix.makeRotationY(1.0); sp.updateMatrixWorld(true)
    ma.getWorldPosition(qa); mb.getWorldPosition(qb)
    sp.matrix.copy(keep); sp.matrixAutoUpdate = auto; sp.updateMatrixWorld(true)
    const rot = (p) => p.clone().applyMatrix4(keep.clone().makeRotationY(1.0))
    return { a: rot(pa).distanceTo(qa), b: rot(pb).distanceTo(qb), moved: pb.distanceTo(qb) }
  })()`)
  check(spun.a < 1e-6 && spun.b < 1e-6, `point 5: a turn of the turntable turns B exactly as A (error A ${spun.a}, B ${spun.b}; B moved ${spun.moved.toFixed(3)})`)
  // point 6: grey and orange measured as drawn, on Orca's light and dark backgrounds (mean relative luminance of each class of pixels)
  for (const [name, hex] of [['light', 0xeceef1], ['dark', 0x15171a]]) {
    const m = await ev(`(async () => {
      const h = window.__h, sc = h.scene, bg = sc.background
      const C = h.parts[0].obj.material.color.constructor // three.js Color (A is solid grey now)
      sc.background = new C(${hex})
      const grab = async (hide, frame) => {
        const v = hide.visible, cam = h.camera, p0 = cam.position.clone(), q0 = cam.quaternion.clone()
        hide.visible = false
        if (frame) {
          // the same direction of view (the light comes from the camera), close enough that the model fills the view: no edge pixels mixed with the ground
          const B3 = h.compare.box.constructor, bx = new B3().setFromObject(frame), c = bx.getCenter(p0.clone()), r = bx.getSize(p0.clone()).length() / 2
          const dir = p0.clone().sub(h.controls.target).normalize()
          cam.position.copy(c).addScaledVector(dir, r * 1.2); cam.lookAt(c); cam.updateMatrixWorld(true)
        }
        h.renderer.render(sc, h.camera)
        cam.position.copy(p0); cam.quaternion.copy(q0); cam.updateMatrixWorld(true)
        const url = document.getElementById('gl').toDataURL('image/png')
        hide.visible = v
        const img = new Image(); img.src = url; await img.decode()
        return img
      }
      // each model alone, seen from the same direction and filling the view (A is small next to B in this example: drawn together, B would cover it)
      const imgs = [await grab(h.modelRoot, h.compare.model), await grab(h.compare.model.parent.parent, h.modelRoot)]
      sc.background = bg
      const cv = document.getElementById('gl')
      const data = imgs.map((img) => { const k = document.createElement('canvas'); k.width = cv.width; k.height = cv.height; const g = k.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, k.width, k.height).data })
      const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
      const L = (d, i) => 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2])
      const bgc = [(${hex} >> 16) & 255, (${hex} >> 8) & 255, ${hex} & 255]
      const isBg = (d, i) => Math.abs(d[i] - bgc[0]) + Math.abs(d[i + 1] - bgc[1]) + Math.abs(d[i + 2] - bgc[2]) < 12
      let so = 0, no = 0, sg = 0, ng = 0
      const [dO, dG] = data // B alone (A hidden), A alone (B hidden)
      for (let i = 0; i < dO.length; i += 4) if (dO[i + 3] >= 250 && !isBg(dO, i) && dO[i] > dO[i + 2] + 50 && dO[i] > dO[i + 1]) { so += L(dO, i); no++ }
      for (let i = 0; i < dG.length; i += 4) if (dG[i + 3] >= 250 && !isBg(dG, i) && Math.abs(dG[i] - dG[i + 2]) < 24 && Math.abs(dG[i] - dG[i + 1]) < 24) { sg += L(dG, i); ng++ }
      const lo = so / Math.max(1, no), lg = sg / Math.max(1, ng)
      const c = (x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
      const bgx = [(${hex} >> 16) & 255, (${hex} >> 8) & 255, ${hex} & 255].map(lin)
      return { no, ng, og: c(lo, lg), ob: c(lo, 0.2126 * bgx[0] + 0.7152 * bgx[1] + 0.0722 * bgx[2]) }
    })()`)
    console.log(`MEASURE point 6, ${name} background: orange pixels ${m.no}, grey pixels ${m.ng}, orange:grey ${m.og.toFixed(2)}, orange:background ${m.ob.toFixed(2)}`)
    check(m.no > 1000 && m.ng > 1000 && m.og >= 3 && m.ob >= 2.5, `point 6: on the ${name} background orange and grey differ in lightness as drawn (orange:grey ${m.og.toFixed(2)}, orange:background ${m.ob.toFixed(2)})`)
  }
  // point 2: B's camera follows A when the overlay ends (it stood still meanwhile)
  await ev(`(() => { const h = window.__h; h.camera.position.set(h.camera.position.x * 1.3 + 0.7, h.camera.position.y * 0.8 + 0.3, h.camera.position.z * 1.1); h.controls.update(); h.controls.dispatchEvent({ type: 'change' }) })()`)
  await ovOn(false)
  const pz = await poses()
  check(near(pz.a, pz.b), `point 2: after the overlay B shows A's view again (${JSON.stringify(pz)})`)

  // ---- the comparison ends while the overlay is on: nothing is left
  await ev(`(() => { const c = document.getElementById('cmp-overlay'); c.checked = true; c.dispatchEvent(new Event('change')) })()`)
  await sleep(300)
  await press('b-compare')
  await sleep(400)
  check(await ev(`window.__h.compare.active === false && document.getElementById('shading').value === 'original' && !document.getElementById('stage').classList.contains('cmp-overlay')`), 'end in the overlay: A\'s look is back and the overlay class is gone')
  const sceneKids = await ev(`window.__h.scene.children.length`)
  await open(modelFile)
  const sceneKids0 = await ev(`window.__h.scene.children.length`)
  check(sceneKids === sceneKids0, `end in the overlay: A's scene has the same number of children as a fresh load (${sceneKids} / ${sceneKids0})`)
  const wEnd = await ev(`document.getElementById('gl').clientWidth`)
  check(Math.abs(wEnd - stageW) <= 1, `end: A has the whole stage (${wEnd})`)
}

try {
  mkdirSync(samples)
  mkdirSync(profile)
  execFileSync('python3', ['-B', join(here, deviation ? 'make_deviation_samples.py' : 'make_samples.py'), '--out', samples], {
    timeout: 30_000, killSignal: 'SIGKILL', stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: 64 * 1024,
  })
  server = startProcess('Fixture server', 'python3', ['-B', '-c', serveFixture, join(here, 'harness_server.py'), samples, fixturePort])
  port = await waitForLaunchFile(fixturePort, (text) => text.endsWith('\n') && parsePort(text), server)
  chrome = startProcess('Playwright Chromium Headless Shell', browser, [
    '--headless', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--use-angle=metal',
    '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--no-first-run', `--user-data-dir=${profile}`, 'about:blank',
  ])
  // The random browser endpoint comes from this launch's new private profile.
  const endpoint = await waitForLaunchFile(join(profile, 'DevToolsActivePort'), browserEndpoint, chrome)
  cdp = connectCdp(endpoint)
  await cdp.ready
  if (chrome.stopped()) throw new Error('Chromium exited before the test tab was created.')
  const { result: { targetId } } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  if (!targetId) throw new Error('Chromium did not create the test tab.')
  const attached = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  session = attached.result?.sessionId
  if (!session) throw new Error('Chromium did not attach the test tab.')
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: deviation ? 1180 : 1200, height: 800, deviceScaleFactor: 1, mobile: false })
  if (deviation) {
    const chooseFile = (id, name) => ev(`(async () => {
      const r = await fetch('/file?p=' + encodeURIComponent(${JSON.stringify(name)}))
      if (!r.ok) throw new Error('test sample unavailable')
      const dt = new DataTransfer()
      dt.items.add(new File([await r.arrayBuffer()], ${JSON.stringify(name)}))
      const input = document.getElementById(${JSON.stringify(id)})
      input.files = dt.files
      input.dispatchEvent(new Event('change'))
    })()`)
    await runDeviationCases({ ev, open, check, waitFor, chooseFile, send })
  } else await testOverlay()
  console.log(failures ? `\n${failures} check(s) failed` : `\nall ${results.length} checks passed`)
} catch (e) {
  console.error('ERROR', e.message)
  if (e.stderr?.length) console.error(String(e.stderr).slice(-4096).trim())
  failures++
} finally {
  cdp?.close()
  const children = [chrome, server].filter(Boolean)
  for (const result of await Promise.allSettled(children.map((child) => child.stop()))) {
    if (result.status === 'fulfilled') continue
    console.error('ERROR', result.reason.message)
    failures++
  }
  if (interrupted && !failures) {
    console.error('ERROR', interrupted.message)
    failures++
  }
  if (failures) for (const child of children) console.error(child.report())
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  } catch (error) {
    console.error('ERROR', error.message)
    failures++
  }
}
process.exit(failures ? 1 : 0)
