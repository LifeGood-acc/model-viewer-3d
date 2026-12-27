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
  if (r.error && !/Execution context was destroyed|Cannot find (?:default )?context/i.test(r.error.message)) throw new Error(r.error.message)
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
async function waitForMeshEdges(what) {
  try {
    await waitFor(`!!window.__h.modelRoot.getObjectByName('mesh-issue-edges')`, 15000, what)
  } catch (error) {
    const status = await ev(`({ model: window.__h?.parts[0]?.name,
      message: document.querySelector('.mesh-issue-host [role=status]')?.textContent,
      busy: document.querySelector('.mesh-issue-host button')?.hasAttribute('aria-busy') })`)
    throw new Error(`${error.message}: ${JSON.stringify(status)}`, { cause: error })
  }
}
const open = async (file, extra = '') => {
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/h/index.html?file=${encodeURIComponent(file)}&lang=en${extra}` })
  await sleep(300)
  await waitFor(`document.documentElement.dataset.state === 'ok'`, 90000, `${file} to load`)
}
const sendDocument = (fileType, content) => ev(`(() => {
  const handler = window.__handler
  if (new URLSearchParams(location.search).has('nodoc') || typeof handler !== 'function') {
    throw new Error('Orca document update requires an editor frame: ' + location.search + ' (handler: ' + typeof handler + ')')
  }
  return handler(${JSON.stringify({ version: 1, readOnly: true, fileType, content })})
})()`)
const afterFrame = () => ev(`new Promise((resolve) => requestAnimationFrame(() => resolve()))`)
const scaleLabel = `document.querySelector('#scalebar:not([hidden]) .sb-label span')?.textContent.trim()`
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
const pick = (files, inputId = 'file-input') => ev(`(() => {
  const dt = new DataTransfer();
  for (const [name, data] of ${JSON.stringify(files)}) dt.items.add(new File([typeof data === 'string' ? data : Uint8Array.from(data)], name));
  const input = document.getElementById(${JSON.stringify(inputId)}); input.files = dt.files; input.dispatchEvent(new Event('change'));
})()`)
const stored = `(await import('/h/shared/session-store.js')).createSessionStore().load()`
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

  const old = 'o Kept\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'
  await pick([['kept.obj', old]])
  await waitFor(`(async () => (await ${stored})?.meta.name === 'kept.obj')()`, 15000, 'the saved OBJ')
  await pick([['kept.obj', 'broken']])
  await waitFor(`!document.getElementById('drop-note').hidden`, 10000, 'the replacement error')
  check(await ev(`(async () => new TextDecoder().decode((await ${stored}).bytes) === ${JSON.stringify(old)} && window.__h.parts[0].name === 'Kept')()`), 'a broken replacement with the same name preserves both the view and the saved bytes')

  consoleLines.length = 0
  await ev(`(() => {
    const stream = File.prototype.stream;
    File.prototype.stream = function() {
      if (this.name !== 'cancel.stl') return stream.call(this);
      return new ReadableStream({ cancel() { File.prototype.stream = stream; window.__readCancelled = true } });
    };
    const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(5 * 1024 * 1024)], 'cancel.stl'));
    const input = document.getElementById('file-input'); input.files = dt.files; input.dispatchEvent(new Event('change'));
  })()`)
  await waitFor(`!document.getElementById('b-load-cancel').hidden`, 10000, 'the active reader')
  await press('b-load-cancel')
  await waitFor(`window.__readCancelled && document.documentElement.dataset.state === 'ok'`, 10000, 'the cancelled read')
  check(await ev(`window.__h.parts[0].name === 'Kept' && document.getElementById('drop').hidden`), 'cancelling the read keeps the previous view with no error notice')
  check(!consoleLines.some((l) => l.startsWith('error:')), 'cancelling the read does not log an error')

  const positions = [...new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer)]
  const gltf = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'External' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], buffers: [{ uri: 'mesh.bin', byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }] }
  await ev(`(() => {
    const size = Object.getOwnPropertyDescriptor(Blob.prototype, 'size').get
    Object.defineProperty(File.prototype, 'size', { configurable: true, get() {
      return this.name === 'large-neighbor.bin' ? 160000000 : size.call(this)
    } })
  })()`)
  await pick([['ask.gltf', JSON.stringify({ ...gltf, buffers: [{ uri: 'large-neighbor.bin', byteLength: 36 }] })], ['large-neighbor.bin', positions]])
  await waitFor(`!!document.querySelector('#confirm [role], #confirm .confirm-buttons')`, 15000, 'the glTF companion-size dialog')
  await sendDocument('obj', { kind: 'text', text: old })
  await waitFor(`!document.getElementById('confirm') && document.documentElement.dataset.state === 'ok' && window.__h.parts[0]?.name === 'Kept'`, 15000, 'the next document replaces the suspended load')
  await ev(`delete File.prototype.size`)

  await ev(`(async () => {
    const { GLTFLoader } = await import('/h/vendor/addons/loaders/GLTFLoader.js')
    const parse = GLTFLoader.prototype.parse
    GLTFLoader.prototype.parse = function (bytes, path, done, failed) {
      GLTFLoader.prototype.parse = parse
      return parse.call(this, bytes, path, (g) => {
        g.scene.traverse((obj) => obj.geometry?.addEventListener('dispose', () => { window.__lateDisposed = true }))
        window.__finishDecode = () => done(g)
      }, failed)
    }
  })()`)
  await pick([['late.gltf', JSON.stringify(gltf)], ['mesh.bin', positions]])
  await waitFor(`typeof window.__finishDecode === 'function'`, 15000, 'a decoded GLTFLoader result held back from the viewer')
  await press('b-load-cancel')
  await pick([['next.obj', old.replace('Kept', 'Next')]])
  await waitFor(`window.__h.parts[0]?.name === 'Next'`, 15000, 'the next model without waiting for the cancelled glTF')
  await ev(`window.__finishDecode()`)
  await waitFor(`window.__lateDisposed`, 15000, 'late geometry disposal')
  check(await ev(`window.__h.parts[0]?.name === 'Next'`), 'the late glTF result cannot replace the next model')

  const hardLimit = await ev(`import('/h/lib.js').then(({ HARD_MAX_BYTES }) => HARD_MAX_BYTES)`)
  await sendDocument('glb', { kind: 'bytes', bytes: { byteLength: hardLimit } })
  await waitFor(`!document.getElementById('drop-note').hidden`, 10000, 'the document replacement budget')
  check(await ev(`document.getElementById('drop-note').textContent.includes('already in memory') && window.__h.parts[0]?.name === 'Next'`),
    'an Orca document uses the same resident-size limit before decoding as the file picker')

  await pick([['external.gltf', JSON.stringify(gltf)], ['mesh.bin', positions]])
  await waitFor(`(async () => document.documentElement.dataset.state === 'ok' && window.__h.parts[0]?.name === 'External' && !(await ${stored}))()`, 15000, 'external glTF replaces the saved session')
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/h/index.html?lang=en&nodoc=1` })
  await waitFor(`new URLSearchParams(location.search).has('nodoc') && document.documentElement.dataset.state === 'start'`, 15000, 'reopened panel')
  check(await ev(`window.__h.parts.length === 0`), 'reopening after a glTF with companions does not bring back the previous OBJ')
  let panelUpdateError
  try {
    await sendDocument('obj', { kind: 'text', text: old })
  } catch (error) {
    panelUpdateError = error.message
  }
  check(panelUpdateError?.includes('Orca document update requires an editor frame: ?lang=en&nodoc=1 (handler: undefined)'),
    `the document test driver rejects a document update in the reopened panel (${panelUpdateError ?? 'no error'})`)

  const defect = 'o Defect\nv 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 -1 0\nv 0 0 1\nf 1 2 3\nf 2 1 4\nf 1 2 5\n'
  await pick([['defect.obj', defect]])
  await waitFor(`document.documentElement.dataset.state === 'ok' && window.__h.parts[0]?.name === 'Defect'`, 15000, 'mesh with edge defects')
  await ev(`document.querySelector('.mesh-issue-host button').click()`)
  await waitForMeshEdges('the marked edges')
  check(await ev(`document.querySelector('.mesh-issue-host [role=status]').textContent.includes('6 open and 1 non-manifold')`), 'the mesh check distinguishes open and non-manifold edges')
  await ev(`(() => {
    const select = document.querySelector('.mesh-issue-host select'); select.selectedIndex = 1; select.dispatchEvent(new Event('change'));
  })()`)
  check(await ev(`window.__h.controls.target.distanceTo({x: 0.5, y: 0, z: 0}) < 1e-6`), 'selecting the non-manifold edge jumps to its midpoint')
  await press('b-shot')
  await waitFor(`window.__saved?.mime === 'image/png'`, 15000, 'the image with marked edges')
  check(await ev(`(async () => {
    const bitmap = await createImageBitmap(new Blob([window.__savedData], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height); const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0); bitmap.close();
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4) if (data[i] > 170 && data[i + 1] > 90 && data[i + 1] < 190 && data[i + 2] < 80) return true;
    return false;
  })()`), 'the saved PNG contains the orange open-edge annotation')
  await setCtl('sec-axis', 'y')
  await setCtl('sec-pos', '75')
  await ev(`(() => {
    window.__jumpTarget = window.__h.controls.target.clone()
    document.querySelector('.mesh-issue-host input').dispatchEvent(new Event('change'))
  })()`)
  check(await ev(`window.__jumpTarget.equals(window.__h.controls.target) && document.querySelector('.mesh-issue-host [role=status]').textContent.includes('outside the visible section')`),
    'a fully clipped edge cannot move the camera')
  const purplePng = async () => {
    await ev(`window.__savedData = null; window.__saved = null`)
    await press('b-shot')
    await waitFor(`window.__saved?.mime === 'image/png'`, 15000, 'the section PNG')
    return ev(`(async () => {
      const bitmap = await createImageBitmap(new Blob([window.__savedData], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const ctx = canvas.getContext('2d')
      ctx.drawImage(bitmap, 0, 0)
      bitmap.close()
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
      for (let i = 0; i < data.length; i += 4) if (data[i] > 145 && data[i + 1] < 105 && data[i + 2] > 200) return true
      return false
    })()`)
  }
  check(!(await purplePng()), 'the PNG excludes a non-manifold edge clipped by the section')
  await setCtl('sec-flip', true)
  check(await purplePng(), 'flipping the section brings the edge back in the PNG')
  await setCtl('sec-axis', '')
  await setCtl('sec-flip', false)
  await ev(`document.querySelectorAll('.mesh-issue-host button')[1].click()`)
  check(await ev(`!window.__h.modelRoot.getObjectByName('mesh-issue-edges')`), 'clearing mesh defects removes their scene objects')
  await ev(`document.querySelector('.mesh-issue-host button').click()`)
  await waitForMeshEdges('the second defect result')
  check(await ev(`(() => {
    const h = window.__h; const before = h.controls.target.clone();
    h.parts[0].obj.position.x += 2;
    document.querySelectorAll('.mesh-issue-host button')[2].click();
    return h.controls.target.equals(before) && !h.modelRoot.getObjectByName('mesh-issue-edges');
  })()`), 'an old result cannot jump to a stale edge after the same model moves')

  await ev(`(() => {
    const WorkerBefore = Worker;
    window.__workerBefore = WorkerBefore;
    window.Worker = class extends WorkerBefore {
      postMessage(message, transfer) {
        if (message.type !== 'analyze' || !message.payload.issueEdges) return super.postMessage(message, transfer);
        window.__delayedEdges = { worker: this, id: message.id, stopped: false };
      }
      terminate() {
        if (window.__delayedEdges?.worker === this) window.__delayedEdges.stopped = true;
        super.terminate();
      }
    };
    document.querySelector('.mesh-issue-host button').click();
  })()`)
  await waitFor(`!!window.__delayedEdges`, 15000, 'the dispatched edge worker')
  check(await ev(`(() => {
    document.getElementById('l-none').click(); document.getElementById('l-all').click();
    const { worker, id, stopped } = window.__delayedEdges;
    worker.dispatchEvent(new MessageEvent('message', { data: { id, type: 'done', result: { results: [] } } }));
    window.Worker = window.__workerBefore;
    return stopped && !window.__h.modelRoot.getObjectByName('mesh-issue-edges');
  })()`), 'hiding and showing the same model cancels a dispatched edge worker and discards a late reply')

  const instanceData = [...new Uint8Array(new Float32Array([
    0, 0, 0, 1, 0, 0, 0, 1, 0,
    0, 0, 0, 3, 0, 0,
    1, 1, 1, 2, 2, 2,
  ]).buffer)]
  const instancing = 'EXT_mesh_gpu_instancing'
  const instancedDoc = { ...gltf, extensionsUsed: [instancing], extensionsRequired: [instancing],
    nodes: [{ mesh: 0, name: 'Placed', extensions: { [instancing]: { attributes: { TRANSLATION: 1, SCALE: 2 } } } }],
    buffers: [{ uri: 'mesh.bin', byteLength: instanceData.length }],
    bufferViews: [gltf.bufferViews[0], { buffer: 0, byteOffset: 36, byteLength: 24 }, { buffer: 0, byteOffset: 60, byteLength: 24 }],
    accessors: [gltf.accessors[0], ...[1, 2].map((bufferView) => ({ bufferView, componentType: 5126, count: 2, type: 'VEC3' }))] }
  const packed = await ev(`(async () => {
    const { gltfToGlb } = await import('/h/gltf-pack.js');
    return [...new Uint8Array(gltfToGlb(${JSON.stringify(instancedDoc)}, () => Uint8Array.from(${JSON.stringify(instanceData)})).glb)];
  })()`)
  await pick([['instanced.glb', packed]])
  await waitFor(`window.__h.parts[0]?.obj.isInstancedMesh && document.documentElement.dataset.state === 'ok'`, 15000, 'the GLB with two GPU instances')
  const copies = await ev(String.raw`(async () => {
    const { exportCtx } = window.__h;
    const opts = { only: false, target: 'keep' };
    const stl = await exportCtx.buildMesh('stl', opts);
    const dv = new DataView(stl.buffer, stl.byteOffset, stl.byteLength);
    const obj = new TextDecoder().decode(await exportCtx.buildMesh('obj', opts));
    const vertices = obj.split('\n').filter((s) => s.startsWith('v ')).map((s) => Number(s.split(' ')[1]));
    const triangles = dv.getUint32(80, true);
    const stlX = Array.from({ length: triangles * 3 }, (_, i) => dv.getFloat32(84 + Math.floor(i / 3) * 50 + 12 + (i % 3) * 12, true));
    return { triangles, stlX, objX: vertices };
  })()`)
  check(copies.triangles === 2 && copies.stlX.join() === '0,1,0,3,5,3', 'STL includes both GPU instances and applies their translations and scales')
  check(copies.objX.join() === '0,1,0,3,5,3', 'OBJ includes both GPU instances at the same transformed positions')

  const weightGlb = await ev(`(async () => {
    const { writeGLB } = await import('/h/shared/export.js');
    const first = { name: 'Tetrahedron', kind: 'mesh', positions: new Float32Array([0,0,0, 0.01,0,0, 0,0.01,0, 0,0,0.01]),
      indices: new Uint32Array([0,2,1, 0,1,3, 1,2,3, 2,0,3]) };
    const second = { ...first, name: 'Other tetrahedron', positions: first.positions.map((value, i) => value + (i % 3 === 0 ? 0.006 : 0)) };
    const separate = { ...first, name: 'Separate tetrahedron', positions: first.positions.map((value, i) => value + (i % 3 === 0 ? 0.04 : 0)) };
    return [...writeGLB([first, second, separate])];
  })()`)
  await pick([['weight.glb', weightGlb]])
  await waitFor(`window.__h.parts[0]?.name === 'Tetrahedron' && document.documentElement.dataset.state === 'ok'`, 15000, 'the closed mesh with a known unit')
  await clickRow(0)
  await waitFor(`!!document.getElementById('pc-dens')`, 15000, 'the density selector')
  check(await ev(`!document.getElementById('pc-w-res')`), 'the weight card waits for a material density')
  await setCtl('pc-dens', 'steel')
  await waitFor(`!!document.getElementById('pc-w-res')`, 15000, 'the estimated mass')
  check(await ev(`document.querySelector('#pc-w-res .big').textContent.includes('1.31 g')`), 'the estimated weight uses the glTF unit, the closed volume and the chosen density')

  const fitRow = `document.querySelector('#ov-out .ov-row')`
  const placements = `JSON.stringify(window.__h.parts.map(({ obj }) => { obj.updateWorldMatrix(true, false); return obj.matrixWorld.toArray() }))`
  await setCtl('explode', '60')
  const exploded = await ev(placements)
  check(await ev(`(async () => {
    const { Box3 } = await import('three');
    const [a, b] = window.__h.parts.map(({ obj }) => new Box3().setFromObject(obj));
    return !a.intersectsBox(b);
  })()`), 'the explosion visibly separates the overlapping tetrahedra')
  await press('ov-go')
  await waitFor(`!!${fitRow}`, 15000, 'the fit result in the exploded view')
  check(await ev(`document.getElementById('explode').value === '60' && ${placements} === ${JSON.stringify(exploded)}`),
    'the fit check uses the assembled positions while leaving the exploded view in place')
  await setCtl('explode', '40')
  check(await ev(`!${fitRow} && !window.__h.modelRoot.getObjectByName('overlap')`),
    'moving the explosion slider clears the earlier fit result and mark')
  await ev(`window.__h.chrome.hooks.clearSelection()`)
  await press('ov-go')
  await waitFor(`!!${fitRow}`, 15000, 'the recalculated pair while exploded')
  await ev(`${fitRow}.click()`)
  const selectedIds = `[...document.querySelectorAll('.part.sel[data-i]')].map((row) => Number(row.dataset.i)).sort((a, b) => a - b)`
  check(await ev(`document.getElementById('explode').value === '0' && !${fitRow} &&
    !window.__h.modelRoot.getObjectByName('overlap') && (${selectedIds}).length === 0`),
    'assembling on a pair click discards the expired row without drawing or selecting its parts')
  await press('ov-go')
  await waitFor(`!!${fitRow}`, 15000, 'the new pair after assembly')
  await ev(`${fitRow}.click()`)
  const selectedPair = await ev(`({ ids: ${selectedIds}, marked: !!window.__h.modelRoot.getObjectByName('overlap') })`)
  check(selectedPair.ids.join(',') === '0,1' && selectedPair.marked,
    `the recalculated pair selects exactly 0,1 and marks the overlap (actual IDs: ${selectedPair.ids.join(',') || 'none'}, marked: ${selectedPair.marked})`)

  const tetra = 'o Closed\nv 0 0 0\nv 100 0 0\nv 0 100 0\nv 0 0 100\nf 1 3 2\nf 1 2 4\nf 2 3 4\nf 3 1 4\n'
  // The comparison also exercises document updates. Open A in a fresh editor frame after the panel cases.
  const closedFile = join(dir, 'closed.obj')
  writeFileSync(closedFile, tetra)
  await open(closedFile, '&astext=1')
  await waitFor(`location.search.includes('closed.obj') && typeof window.__handler === 'function' && window.__h.parts[0]?.name === 'Closed'`,
    15000, 'the editor document and its 100 mm model')
  await ev(`document.getElementById('file-input-b').click = () => {}`)
  await press('b-compare')
  await ev(`(async () => {
    const { writeGLB } = await import('/h/shared/export.js')
    const bytes = writeGLB([{ kind: 'mesh', name: 'Closed B', positions: new Float32Array([0,0,0, .1,0,0, 0,.1,0, 0,0,.1]),
      indices: new Uint32Array([0,2,1, 0,1,3, 1,2,3, 2,0,3]) }])
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'second.glb'))
    const input = document.getElementById('file-input-b')
    input.files = dt.files
    input.dispatchEvent(new Event('change'))
  })()`)
  await waitFor(`window.__h.compare.info()?.volume > 0`, 15000, 'the closed volume of B')
  await setCtl('cmp-unit-a', 'mm')
  await setCtl('cmp-physical', true)
  await press('tl-check-btn')
  const comparedVolume = `[...document.querySelectorAll('#cmp-nums-table tr')].find((r) => r.cells[0].textContent === 'Volume')`
  await waitFor(`document.documentElement.dataset.tools === 'idle'`, 15000, 'the check of A to finish')
  await afterFrame()
  const comparison = await ev(`(async () => {
    const { Box3 } = await import('three')
    const h = window.__h
    const a = new Box3().setFromObject(h.parts[0].obj)
    const b = h.compare.info()
    return { aWidth: a.max.x - a.min.x, bWidth: b.box.max.x - b.box.min.x,
      bFileWidth: b.size[0], bUnit: b.unit.short, bVolume: b.volume, scale: ${scaleLabel} ?? '',
      volumes: Array.from(${comparedVolume}?.cells ?? [], (cell) => cell.textContent) }
  })()`)
  check(Math.abs(comparison.aWidth - 100) < .001, `A spans 100 mm in the comparison (actual: ${comparison.aWidth})`)
  check(Math.abs(comparison.bWidth - 100) < .001, `B spans 100 mm in the comparison (actual: ${comparison.bWidth})`)
  check(comparison.bUnit === 'm', `B retains metres as its file unit (actual: ${comparison.bUnit})`)
  check(Math.abs(comparison.bFileWidth - .1) < 1e-8, `B retains its original file width of 0.1 m (actual: ${comparison.bFileWidth})`)
  check(Math.abs(comparison.bVolume - .001 / 6) < 1e-8, `B retains its closed volume (actual: ${comparison.bVolume} m³, expected: ${.001 / 6} m³)`)
  for (const [side, index] of [['A', 1], ['B', 2]]) {
    check(comparison.volumes[index]?.endsWith(' mm³'),
      `the comparison table reports the volume of ${side} in mm³ (actual: ${JSON.stringify(comparison.volumes[index] ?? null)})`)
  }
  check(comparison.scale.endsWith(' mm'), `the comparison scale bar shows mm (actual: ${JSON.stringify(comparison.scale)})`)
  const before = await ev(`${comparedVolume}?.textContent ?? null`)
  await pick([['closed.obj', 'damaged replacement']])
  await waitFor(`!document.getElementById('drop-note').hidden`, 15000, 'the failed A replacement')
  const after = await ev(`${comparedVolume}?.textContent ?? null`)
  check(before !== null && after === before, `the failed replacement keeps both comparison volumes (before: ${before}, after: ${after})`)
  await ev(`document.getElementById('drop').click()`)
  const largePoints = JSON.stringify({
    asset: { version: '2.0' }, accessors: [{ componentType: 5126, count: 25_000_000, type: 'VEC3' }],
    meshes: [{ primitives: [{ mode: 0, attributes: { POSITION: 0 } }] }], nodes: [{ mesh: 0 }], scenes: [{ nodes: [0] }],
  })
  await ev(`(async () => {
    const { GLTFLoader } = await import('/h/vendor/addons/loaders/GLTFLoader.js')
    const proto = GLTFLoader.prototype
    const parse = proto.parse
    window.__restoreParse = () => { proto.parse = parse }
    proto.parse = function (bytes, path, done, failed) {
      if (!window.__releaseBudgetDecoder) {
        window.__releaseBudgetDecoder = () => failed(new DOMException('Cancelled', 'AbortError'))
        return
      }
      window.__earlyDecode = true
      failed(new Error('the large points reached Three before warning'))
    }
  })()`)
  await pick([['pending.gltf', JSON.stringify(gltf)], ['mesh.bin', positions]])
  await waitFor(`typeof window.__releaseBudgetDecoder === 'function'`, 15000, 'an earlier glTF decode holding budget')
  await press('b-load-cancel')
  for (const source of ['editor', 'picker', 'comparison']) {
    await ev(`window.__earlyDecode = false`)
    if (source === 'editor') await sendDocument('gltf', { kind: 'text', text: largePoints })
    else await pick([['large-points.gltf', largePoints]], source === 'comparison' ? 'file-input-b' : 'file-input')
    await waitFor(`!!document.getElementById('confirm') || window.__earlyDecode`, 15000, 'point-load warning or premature decode')
    const budget = await ev(`({ earlyDecode: window.__earlyDecode, warning: document.getElementById('confirm-text')?.textContent ?? '' })`)
    check(/Including 3 models or decoders/.test(budget.warning) && /25,000,000 points/.test(budget.warning),
      `${source}: warns about 25,000,000 points alongside A, B and a retiring decoder (actual: ${JSON.stringify(budget.warning)})`)
    check(!budget.earlyDecode, `${source}: Three waits for the budget decision (premature decode: ${budget.earlyDecode})`)
    await ev(`document.querySelector('#confirm .confirm-buttons button:last-child')?.click()`)
    const cancelButton = source === 'comparison' ? 'cmp-cancel-b' : 'b-load-cancel'
    await waitFor(`!document.getElementById('confirm') && document.getElementById(${JSON.stringify(cancelButton)}).hidden`,
      15000, `${source}: the declined load to settle`)
  }
  await ev(`window.__restoreParse(); window.__releaseBudgetDecoder()`)
  const objText = `(async () => new TextDecoder().decode(await window.__h.exportCtx.buildMesh('obj', { only: false, target: 'keep' })))()`
  const rawExport = await ev(objText)
  await setCtl('sec-axis', 'x')
  await setCtl('sec-pos', '63')
  for (const [unit, width] of [['m', 0.1], ['µm', 100000], ['mm', 100]]) {
    await setCtl('tl-unit', unit)
    await press('tl-assign')
    await waitFor(`document.documentElement.dataset.tools === 'idle' && !document.getElementById('tl-assign').disabled`,
      15000, 'the unit assignment tool to finish')
    await afterFrame()
    const view = await ev(`(async () => {
      const { Box3, Vector3 } = await import('/h/vendor/three.module.js')
      const h = window.__h
      const a = new Box3().setFromObject(h.parts[0].obj)
      const b = new Box3().setFromObject(h.compare.model)
      function screenExtent(box, camera) {
        camera.updateMatrixWorld()
        let extent = 0
        for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
          const ndc = new Vector3(x, y, z).project(camera)
          const values = ndc.toArray()
          if (!values.every(Number.isFinite)) return null
          extent = Math.max(extent, ...values.map(Math.abs))
        }
        return extent
      }
      const lo = Math.min(a.min.x, b.min.x)
      const hi = Math.max(a.max.x, b.max.x)
      const cut = lo + .63 * (hi - lo)
      const aClip = h.parts[0].obj.material.clippingPlanes?.[0]
      const bClip = h.compare.clip
      const plane = (clip) => clip ? { constant: clip.constant, normal: clip.normal.toArray() } : null
      return { aExtent: screenExtent(a, h.camera), bExtent: screenExtent(b, h.compare.camera),
        bWidth: b.max.x - b.min.x, cut, aClip: plane(aClip), bClip: plane(bClip),
        unitNote: document.getElementById('cmp-units').textContent, scale: ${scaleLabel} ?? '' }
    })()`)
    for (const [side, extent] of [['A', view.aExtent], ['B', view.bExtent]]) {
      check(Number.isFinite(extent) && extent <= 1.001,
        `${unit}: ${side} fits its camera (maximum absolute projected coordinate: ${extent})`)
    }
    check(Math.abs(view.bWidth - width) < .005 * width, `${unit}: B spans ${width} ${unit} (actual: ${view.bWidth})`)
    const normalA = view.aClip?.normal.join(',')
    const normalB = view.bClip?.normal.join(',')
    check(view.aClip && view.bClip && normalA === normalB &&
      Math.abs(view.aClip.constant + view.cut) < 1e-4 && Math.abs(view.bClip.constant + view.cut) < 1e-4,
      `${unit}: both models use the common cut (expected constant: ${-view.cut}, A: ${JSON.stringify(view.aClip)}, B: ${JSON.stringify(view.bClip)})`)
    check(view.unitNote === `Shared scale in ${unit}.`, `${unit}: the comparison note shows the assigned unit (actual: ${JSON.stringify(view.unitNote)})`)
    check(view.scale.endsWith(' ' + unit), `${unit}: the scale bar shows the assigned unit (actual: ${JSON.stringify(view.scale)})`)
    const exportAfter = await ev(objText)
    check(exportAfter === rawExport, `${unit}: the comparison leaves the raw export unchanged (characters before: ${rawExport.length}, after: ${exportAfter.length})`)
  }

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 1, mobile: false })
  for (const [lang, label, checkName] of [['de', 'Kantennummer', 'Netzfehler lokalisieren'], ['en', 'Edge number', 'Locate mesh defects']]) {
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/h/index.html?lang=${lang}&nodoc=1` })
    await waitFor(`location.search.includes('lang=${lang}') && ['start', 'ok'].includes(document.documentElement.dataset.state)`, 15000, 'the narrow panel')
    const partName = `Defect-${lang}`
    await pick([['defect.obj', defect.replace('o Defect', `o ${partName}`)]])
    await waitFor(`window.__h.parts[0]?.name === ${JSON.stringify(partName)} && document.documentElement.dataset.state === 'ok'`, 15000, 'the narrow-panel model')
    await ev(`(() => {
      const host = document.querySelector('.mesh-issue-host')
      const panelToggle = document.getElementById('b-panel')
      if (panelToggle.getAttribute('aria-pressed') === 'false') panelToggle.click()
      const panel = host.closest('[role=tabpanel]')
      if (panel) document.getElementById(panel.getAttribute('aria-labelledby'))?.click()
      const section = host.closest('details')
      if (section) section.open = true
      host.querySelector('button').click()
    })()`)
    await waitForMeshEdges('edge choices in the narrow panel')
    const edgePanel = await ev(`(() => {
      const host = document.querySelector('.mesh-issue-host')
      const input = host.querySelector('input')
      const stage = host.getBoundingClientRect()
      input.focus()
      const controls = [...host.querySelectorAll('select, input, button')].filter((e) => e.getClientRects().length)
      return { viewport: innerWidth, focused: document.activeElement === input, source: input.dataset.src,
        label: input.getAttribute('aria-label'), checkName: host.querySelector('button').textContent,
        overflow: Math.max(0, ...controls.map((e) => e.getBoundingClientRect().right - stage.right)) }
    })()`)
    check(edgePanel.viewport === 390 && edgePanel.overflow <= 1,
      `${lang}: edge controls fit at 390 px (viewport: ${edgePanel.viewport}, overflow: ${edgePanel.overflow} px)`)
    check(edgePanel.source === 'ui' && edgePanel.label === label && edgePanel.checkName === checkName,
      `${lang}: the edge index and command have the expected origin and translation (${JSON.stringify(edgePanel)})`)
    check(edgePanel.focused, `${lang}: the edge index receives focus (focused: ${edgePanel.focused})`)
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
    const tabFocus = await ev(`({ reached: document.activeElement === document.querySelector('.mesh-issue-host input').nextElementSibling,
      actual: document.activeElement?.textContent.trim().slice(0, 40) })`)
    check(tabFocus.reached, `${lang}: Tab reaches the edge jump (focused text: ${JSON.stringify(tabFocus.actual)})`)
  }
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
