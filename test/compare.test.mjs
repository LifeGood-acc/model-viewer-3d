// A/B comparison, stage 1 (editor/compare.js and its wiring in viewer.js): the combined memory limit, the release of B, the camera link,
// real sizes, and that the single view is not touched while the comparison is off.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import * as THREE from '../editor/vendor/three.module.js'
import { copyPose, createCompareView, createPoseLink, createViewportProjection, placeBeside, planCompare, samePose, unionFit, unitCompare } from '../editor/compare.js'
import { GATE_BYTES, HARD_MAX_BYTES, niceStep, STRINGS } from '../editor/lib.js'
import { KEEP_MAX_BYTES } from '../editor/shared/session-store.js'

const editor = join(dirname(fileURLToPath(import.meta.url)), '..', 'editor')
const read = (f) => readFileSync(join(editor, f), 'utf8')
const limits = { hardMax: HARD_MAX_BYTES, gate: GATE_BYTES }

// ---------- limits ----------
test('the one-file limits of the viewer are unchanged (the comparison reuses them, it does not add or raise any)', () => {
  assert.equal(GATE_BYTES, 150e6)
  assert.equal(HARD_MAX_BYTES, 1.5e9)
  assert.equal(KEEP_MAX_BYTES, 200 * 1024 * 1024)
})

test('B alone is checked against the same hard limit as any file', () => {
  assert.equal(planCompare({ aBytes: 0, bBytes: HARD_MAX_BYTES + 1, limits }).action, 'toobig')
  assert.equal(planCompare({ aBytes: 10e6, bBytes: HARD_MAX_BYTES + 1, limits }).action, 'toobig')
  assert.equal(planCompare({ aBytes: 10e6, bBytes: 10e6, limits }).action, 'load')
})

test('A plus B is checked against the same limits: two files that are fine alone can be too much together', () => {
  // each below the hard limit, the sum above it
  const a = 1.0e9
  const b = 0.6e9
  assert.ok(a <= HARD_MAX_BYTES && b <= HARD_MAX_BYTES && a + b > HARD_MAX_BYTES)
  assert.equal(planCompare({ aBytes: a, bBytes: b, limits, approved: true }).action, 'toobig_sum', 'a yes to the question does not lift the hard limit')
  // exactly at the limit is still allowed (the single-file rule is "above")
  assert.equal(planCompare({ aBytes: HARD_MAX_BYTES - 5, bBytes: 5, limits, approved: true }).action, 'load')
})

test('A plus B above the gate asks first; a yes loads; below the gate nothing is asked', () => {
  const r = planCompare({ aBytes: 100e6, bBytes: 60e6, limits })
  assert.equal(r.action, 'gate')
  assert.equal(r.total, 160e6)
  assert.equal(planCompare({ aBytes: 100e6, bBytes: 60e6, limits, approved: true }).action, 'load')
  assert.equal(planCompare({ aBytes: 100e6, bBytes: 40e6, limits }).action, 'load')
  // a B that is over the gate alone asks, like a single file
  assert.equal(planCompare({ aBytes: 0, bBytes: GATE_BYTES + 1, limits }).action, 'gate')
})

test('no gate in the limits means no question (as planOpen)', () => {
  assert.equal(planCompare({ aBytes: 1e9, bBytes: 1e8, limits: { hardMax: HARD_MAX_BYTES } }).action, 'load')
})

test('A and B use the same file limits and only A goes to the session store', () => {
  const js = read('viewer.js')
  assert.ok(/planCompare\(\{ aBytes: otherBytes, bBytes: bytes, limits: \{ hardMax: HARD_MAX_BYTES, gate: GATE_BYTES \}/.test(js))
  const block = js.slice(js.indexOf('// ---------- A/B comparison'), js.indexOf('new ResizeObserver(resize)'))
  assert.ok(block.length > 1000, 'the comparison block is found')
  assert.ok(!/sessionStore|rememberFile|keepView|indexedDB|localStorage|savePrefs/.test(block), 'B stays in memory: nothing of the comparison block is stored')
  assert.ok(!/indexedDB|localStorage|sessionStorage/.test(read('compare.js')), 'compare.js stores nothing')
  assert.ok(/rememberFile\(file\.name, separateFiles \? null : buf, kind, separateFiles\)/.test(js), 'A is still kept, subject to companion-file availability')
})

// ---------- units and sizes ----------
test('units: differing units are marked, equal ones are not, a guessed unit is flagged; nothing is scaled', () => {
  assert.deepEqual(unitCompare({ short: 'mm' }, { short: 'm' }), { differ: true, assumed: false, a: 'mm', b: 'm' })
  assert.equal(unitCompare({ short: 'mm' }, { short: 'mm' }).differ, false)
  assert.equal(unitCompare({ short: 'm', assumed: true }, { short: 'm' }).assumed, true)
  assert.equal(unitCompare(null, { short: 'm' }).differ, true)
})

test('placement moves B to A\'s floor and middle and never scales it', () => {
  const a = { min: { x: -1, y: 0.5, z: -2 }, max: { x: 3, y: 2, z: 2 } }
  const b = { min: { x: 10, y: -4, z: 20 }, max: { x: 12, y: 0, z: 26 } }
  const o = placeBeside(a, b)
  assert.deepEqual(o, { x: 1 - 11, y: 0.5 - -4, z: 0 - 23 })
  assert.deepEqual(placeBeside(null, b), { x: -11, y: 4, z: -23 })
})

test('the common fit holds both boxes', () => {
  const f = unionFit([{ min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }, null, { min: { x: -1, y: 0, z: 0 }, max: { x: 0, y: 5, z: 1 } }])
  assert.deepEqual(f.center, [0, 2.5, 0.5])
  assert.ok(Math.abs(f.diag - Math.hypot(2, 5, 1)) < 1e-12)
  assert.equal(unionFit([null]), null)
})

// ---------- the camera link ----------
function pose(x) {
  return { camera: { position: new THREE.Vector3(x, 1, 1), up: new THREE.Vector3(0, 1, 0), zoom: 1, updateProjectionMatrix() {} }, controls: { target: new THREE.Vector3(0, 0, 0), updates: 0, update() { this.updates++ } } }
}
test('linked cameras follow each other without echo; unlinked ones stay apart; force copies A to B', () => {
  const a = pose(5)
  const b = pose(9)
  let linked = true
  const link = createPoseLink(a, b, () => linked)
  assert.equal(link.fromA(), true)
  assert.ok(samePose(a, b))
  assert.equal(b.controls.updates, 1)
  assert.equal(link.fromA(), false, 'nothing to copy when they agree')
  b.camera.position.x = 2
  assert.equal(link.fromB(), true)
  assert.equal(a.camera.position.x, 2)
  // a copy that fires the other view's change event does not start a copy back
  let echoes = 0
  b.controls.update = () => {
    b.controls.updates++
    echoes += link.fromB() ? 1 : 0
  }
  a.camera.position.x = 7
  link.fromA()
  assert.equal(echoes, 0)
  linked = false
  a.camera.position.x = 100
  assert.equal(link.fromA(), false)
  assert.notEqual(b.camera.position.x, 100)
  assert.equal(link.force(), true, 'a view preset is for both views')
  assert.equal(b.camera.position.x, 100)
  assert.equal(copyPose(a, b), false)
})

test('resizing keeps the chosen frustum, camera pose and zoom, without accumulating lens changes', () => {
  const camera = new THREE.PerspectiveCamera(50, 0.8, 0.1, 200)
  camera.position.set(1, 2, 10)
  camera.lookAt(0, 0, 0)
  camera.zoom = 1.2
  camera.updateMatrixWorld(true)
  const projection = createViewportProjection(camera)
  projection.reset(true)

  const position = camera.position.clone()
  const quaternion = camera.quaternion.clone()
  const edge = new THREE.Vector3(0.95, 0.95, 0).unproject(camera)
  const visible = (point) => point.clone().project(camera).toArray().every((n) => Math.abs(n) < 1)
  for (const aspect of [0.4, 0.3, 0.6, 1.5, 0.8]) {
    projection.resize(aspect)
    assert.ok(visible(edge), `previously visible point at aspect ${aspect}`)
    assert.ok(camera.position.equals(position))
    assert.ok(camera.quaternion.equals(quaternion))
    assert.equal(camera.zoom, 1.2)
  }
  assert.equal(camera.fov, 50)

  // A deliberate view change at the narrower size makes its current projection the reference.
  projection.resize(0.4)
  camera.position.z -= 2
  camera.updateMatrixWorld(true)
  projection.remember()
  const closerEdge = new THREE.Vector3(0.95, 0.95, 0).unproject(camera)
  const newFov = camera.fov
  projection.resize(0.25)
  assert.ok(visible(closerEdge))
  projection.resize(0.4)
  assert.equal(camera.fov, newFov)
  projection.reset(false)
  projection.resize(0.3)
  assert.equal(camera.fov, 50, 'an explicit new single-view fit restores the ordinary lens')
})

// ---------- the second view and its resources ----------
globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 0)
globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id)
function harness() {
  const log = { renderers: 0, rendererDispose: 0, contextLoss: 0, controlsDispose: 0, geo: 0, mat: 0, disposedObjects: 0 }
  const canvas = Object.assign(new EventTarget(), { hidden: true, classList: { toggle() {} } })
  class FakeControls {
    constructor(cam) {
      this.object = cam
      this.target = new THREE.Vector3()
      this.listeners = {}
    }
    addEventListener(n, f) {
      ;(this.listeners[n] ||= []).push(f)
    }
    update() {}
    dispose() {
      log.controlsDispose++
    }
  }
  const view = createCompareView({
    THREE,
    OrbitControls: FakeControls,
    canvas,
    niceStep,
    makeRenderer: () => {
      log.renderers++
      return { setPixelRatio() {}, setSize() {}, render() {}, dispose: () => log.rendererDispose++, forceContextLoss: () => log.contextLoss++ }
    },
    disposeObject: (root) => {
      log.disposedObjects++
      root.traverse((o) => {
        if (o.geometry) o.geometry.dispose()
        if (o.material) o.material.dispose()
      })
    }
  })
  return { view, log, canvas }
}
function box(w, h, d) {
  const g = new THREE.Group()
  const geo = new THREE.BoxGeometry(w, h, d)
  const mat = new THREE.MeshStandardMaterial()
  const state = { geo: 0, mat: 0 }
  geo.addEventListener('dispose', () => state.geo++)
  mat.addEventListener('dispose', () => state.mat++)
  g.add(new THREE.Mesh(geo, mat))
  return { obj: g, state }
}
const meta = (name) => ({ name, type: 'glb', bytes: 1, unit: { short: 'mm' }, up: 'y', tris: 12 })
const aBox = { min: { x: -1, y: 0, z: -1 }, max: { x: 1, y: 2, z: 1 } }

test('no second renderer exists until the comparison is opened (the single view owns one WebGL context)', () => {
  const { view, log, canvas } = harness()
  assert.equal(view.active, false)
  assert.equal(log.renderers, 0)
  assert.equal(canvas.hidden, true)
  view.end() // ending a view that was never opened is harmless
  assert.equal(log.rendererDispose, 0)
})

test('B keeps its real size: no scaling, only a move onto A\'s floor and middle', () => {
  const { view } = harness()
  view.open()
  const { obj } = box(2, 3, 4)
  const info = view.setModel(obj, meta('b.glb'), aBox)
  assert.deepEqual(info.size.map((v) => Math.round(v * 1e9) / 1e9), [2, 3, 4])
  assert.deepEqual([obj.scale.x, obj.scale.y, obj.scale.z], [1, 1, 1])
  assert.equal(view.box.min.y, aBox.min.y)
  assert.equal(Math.round((view.box.max.y - view.box.min.y) * 1e9) / 1e9, 3, 'the box of B is as tall as the file says')
  assert.equal((view.box.min.x + view.box.max.x) / 2, 0)
  view.end()
})

test('assigning B a unit updates metadata without moving, scaling or modifying its geometry', () => {
  const { view } = harness()
  const { obj } = box(2, 3, 4)
  const source = { ...meta('b.ply'), unit: { short: 'm', assumed: true } }
  const info = view.setModel(obj, source, aBox)
  const positions = obj.children[0].geometry.attributes.position.array.slice()
  const placement = obj.parent.parent.position.clone()
  view.assignUnit('mm')
  assert.deepEqual(view.info().unit, { short: 'mm', assigned: true })
  assert.deepEqual(source.unit, { short: 'm', assumed: true })
  assert.deepEqual(view.info().size, info.size)
  assert.deepEqual(obj.children[0].geometry.attributes.position.array, positions)
  assert.ok(obj.parent.parent.position.equals(placement))
  assert.equal(view.model, obj)
  view.setModel(box(1, 1, 1).obj, source, aBox)
  assert.deepEqual(view.info().unit, source.unit, 'a new B does not inherit the previous assignment')
  view.end()
})

test('a file whose "Up is" is Z is stood up without changing its extent in the file\'s own axes', () => {
  const { view } = harness()
  view.open()
  const { obj } = box(2, 3, 4)
  const info = view.setModel(obj, { ...meta('z.stl'), up: 'z' }, null)
  assert.deepEqual(info.size.map((v) => Math.round(v * 1e9) / 1e9), [2, 3, 4], 'the size is the file\'s own x, y, z, as in the details of A')
  assert.ok(Math.abs(view.box.max.y - view.box.min.y - 4) < 1e-9, 'standing on its z side, it is 4 tall')
  view.end()
})

test('replacing B gives the old file back (geometry and material), and the view stays open', () => {
  const { view, log } = harness()
  view.open()
  const first = box(1, 1, 1)
  view.setModel(first.obj, meta('one.glb'), aBox)
  assert.equal(first.state.geo, 0)
  const second = box(2, 2, 2)
  view.setModel(second.obj, meta('two.glb'), aBox)
  assert.equal(first.state.geo, 1)
  assert.equal(first.state.mat, 1)
  assert.equal(first.obj.parent, null)
  assert.equal(second.state.geo, 0, 'the new one is alive')
  assert.equal(view.active, true)
  assert.equal(log.renderers, 1, 'replacing B does not make a new renderer')
  view.end()
})

test('a file without usable geometry fails before anything is replaced: the old B stays alive', () => {
  const { view } = harness()
  view.open()
  const first = box(1, 1, 1)
  view.setModel(first.obj, meta('one.glb'), aBox)
  assert.throws(() => view.setModel(new THREE.Group(), meta('empty.glb'), aBox), /no_geometry/)
  assert.equal(first.state.geo, 0)
  assert.equal(view.model, first.obj)
  const bad = box(1, 1, 1)
  bad.obj.children[0].geometry.attributes.position.array[0] = NaN
  bad.obj.children[0].geometry.computeBoundingBox()
  assert.throws(() => view.setModel(bad.obj, meta('nan.glb'), aBox), /bad_coords/)
  assert.equal(first.state.geo, 0)
  assert.equal(view.model, first.obj)
  view.end()
})

test('Close B gives the file back and keeps the view; ending gives everything back (renderer, WebGL context, controls, helpers)', () => {
  const { view, log, canvas } = harness()
  view.open()
  assert.equal(canvas.hidden, false)
  const b = box(1, 1, 1)
  view.setModel(b.obj, meta('b.glb'), aBox)
  assert.ok(view.scene.children.length > 0)
  const helperCount = view.scene.children.find((c) => c.isGroup && c.children.some((h) => h.userData.kind === 'grid'))
  assert.ok(helperCount, 'the floor grid of B exists while B is shown')
  view.release()
  assert.equal(b.state.geo, 1)
  assert.equal(b.state.mat, 1)
  assert.equal(view.hasModel, false)
  assert.equal(helperCount.children.length, 0, 'the helpers of B are gone with it')
  assert.equal(view.active, true)
  assert.equal(log.rendererDispose, 0)
  const again = box(1, 1, 1)
  view.setModel(again.obj, meta('c.glb'), aBox)
  view.end()
  assert.equal(again.state.geo, 1, 'ending releases the file too')
  assert.equal(log.rendererDispose, 1)
  assert.equal(log.contextLoss, 1)
  assert.equal(log.controlsDispose, 1)
  assert.equal(view.active, false)
  assert.equal(view.hasModel, false)
  assert.equal(canvas.hidden, true)
  view.end()
  assert.equal(log.rendererDispose, 1, 'a second end does nothing')
  // opened again later: a fresh renderer, nothing left over
  view.open()
  assert.equal(log.renderers, 2)
  assert.equal(view.hasModel, false)
  view.end()
  assert.equal(log.rendererDispose, 2)
})

test('a terminal failure ends comparison and disposes A before publishing the error', () => {
  const js = read('viewer.js')
  const fail = js.slice(js.indexOf('function fail('), js.indexOf('// ---------- decoding ----------'))
  assert.match(fail, /endCompare\(\)[\s\S]*disposeModel\(\)[\s\S]*setHasModel\(false\)[\s\S]*setMsg\(text, true\)/)
})

test('an A replacement error shows the failure and returns before terminal teardown when a model exists', () => {
  const js = read('viewer.js')
  const reject = js.slice(js.indexOf('function reject('), js.indexOf('// `text` is given for OBJ files'))
  assert.match(reject, /if \(model\) \{[\s\S]*showStart\(text, true\)[\s\S]*setStateAttr\('ok'\)[\s\S]*return\s*}\s*fail\(text\)/)
  assert.doesNotMatch(reject, /(?:endCompare|disposeModel)\(/)
})

test('the viewer frees B on exit and only commits a decoded candidate that is still current', () => {
  const js = read('viewer.js')
  const end = js.slice(js.indexOf('function endCompare()'), js.indexOf('function compareErrorText('))
  const loadB = js.slice(js.indexOf('async function openCompareFile('), js.indexOf("$('b-compare').onclick"))
  assert.ok(/endCompare\(\)/.test(js.slice(js.indexOf('async function closeModel()'), js.indexOf('async function closeModel()') + 400)), 'Close ends the comparison')
  assert.ok(/addEventListener\('pagehide', \(\) => \{\s*endCompare\(\)/.test(js), 'the page going away gives B back')
  assert.ok(end.includes('cmp.seq++') && end.includes('cmpView.end()'), 'ending invalidates loads and releases the view')
  assert.ok(!loadB.includes('cmpView.release()'), 'replacement leaves the existing B alive during decoding')
  const decoded = loadB.indexOf('await decodeBuffer(')
  const guard = loadB.indexOf('if (seq !== cmp.seq || !cmpView.active || !model) return disposeObject(obj)')
  assert.ok(decoded >= 0 && decoded < guard && guard < loadB.indexOf('cmpView.setModel('), 'the decoded candidate is checked before it replaces B')
})

// ---------- the single view is not touched ----------
test('single view: the comparison changes nothing while it is off', () => {
  const js = read('viewer.js')
  assert.ok(/const wa = cmpView\.active && !cmpView\.overlay \? Math\.max\(1, Math\.floor\(w \/ 2\)\) : w/.test(js), 'full width unless the side-by-side comparison is on')
  assert.ok(/if \(cmpView\.active && !cmpView\.overlay\) cmpView\.resize\(w - wa, h\)/.test(js))
  assert.ok(/if \(cmpView\.active && !cmpView\.overlay\) cmpView\.render\(scene\)/.test(js), 'B is drawn only when it is open (and not stood in A\'s scene)')
  assert.ok(/const both = cmpView\.active && cmpView\.hasModel \? unionFit/.test(js), 'a preset fits A alone unless B is shown')
  assert.ok(/fitDistance\(both \? both\.radius : diag \/ 2, camera\.fov, camera\.aspect\)/.test(js))
  assert.ok(/await reviewDecodeLoad\(cost, meta\.signal\)\s+[\s\S]*?return decoder\.run\(/.test(js), 'the common load check precedes either decode')
  const refresh = js.slice(js.indexOf('function refreshModelView('), js.indexOf('function startCompare('))
  assert.match(refresh, /if \(cmpView\.active\) \{[\s\S]*cmpView\.setDisplayScale\([\s\S]*compareDepth\(\)\s*\}\s*updateClip\(\)\s*if \(refit\) resetView\(\)/)
  // the style rules for two views apply only under the class that is set while comparing
  const css = read('viewer.css')
  assert.ok(/#stage\.cmp-on #gl \{ right: 50%; width: 50%; \}/.test(css))
  const html = read('index.html')
  assert.ok(/<canvas id="gl-b" hidden /.test(html), 'the second canvas is hidden at first')
  assert.ok(/<div id="cmp" class="cmp" hidden>/.test(html), 'the bar of the comparison is hidden at first')
  assert.ok(/<canvas id="gl"><\/canvas>/.test(html), 'the first canvas is as it was')
  assert.equal(read('panel.html'), html, 'the panel page is the editor page')
})

test('the comparison does not touch the shared layout files', () => {
  assert.ok(!/b-compare|cmp-/.test(read('shared/chrome-layout.js') + read('shared/shell.js') + read('shared/core.js')))
})

// ---------- strings ----------
test('the comparison strings exist in both languages, with the same placeholders, and German is German', () => {
  const keys = Object.keys(STRINGS.en).filter((k) => k === 'compare' || k === 'tip_compare' || k.startsWith('cmp_'))
  assert.ok(keys.length >= 15)
  for (const k of keys) {
    assert.ok(STRINGS.de[k], `de.${k}`)
    if (k !== 'cmp_head') assert.notEqual(STRINGS.de[k], STRINGS.en[k], `de.${k} is still English`) // cmp_head is only placeholders
    const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',')
    assert.equal(ph(STRINGS.de[k]), ph(STRINGS.en[k]), k)
  }
  // every key the comparison code asks for
  const js = read('viewer.js')
  const block = js.slice(js.indexOf('// ---------- A/B comparison'), js.indexOf('new ResizeObserver(resize)'))
  for (const m of block.matchAll(/'((?:cmp_|compare)\w*)'/g)) assert.ok(m[1] in STRINGS.en, `missing string: ${m[1]}`)
  assert.ok(/units differ/i.test(STRINGS.en.cmp_units_differ) && /nothing is scaled/.test(STRINGS.en.cmp_units_differ), 'the unit warning says nothing is scaled')
})

test('dev/e2e-compare.mjs starts only Playwright Chromium: no Google Chrome, no CHROME override, no install, status 1 without it', () => {
  const src = readFileSync(join(editor, '..', 'dev', 'e2e-compare.mjs'), 'utf8')
  const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
  assert.ok(!/process\.env\.CHROME\b/.test(code), 'no CHROME override')
  assert.ok(!/\/Applications\//.test(code) && !/Google Chrome/.test(code), 'no path to Google Chrome or any app folder')
  assert.ok(!/['"]open['"]|--remote-debugging-port=9222|channel:\s*['"]chrome/.test(code), 'no other browser or running session')
  assert.ok(!/npx|npm|playwright install|execFileSync\(\s*['"](?:npm|npx)/.test(code.replace(/console\.error\([^\n]*\)/g, '')), 'no automatic install')
  assert.ok(/ms-playwright/.test(code) && /Chromium/.test(code), 'looks for Playwright Chromium')
  const find = code.indexOf('const browser = findPlaywrightChromium()')
  const missing = code.indexOf('process.exit(1)', find)
  assert.ok(find > 0 && missing > find, 'without Playwright Chromium the script ends with status 1')
  assert.ok(missing < code.indexOf('mkdtempSync(') && missing < code.indexOf("spawn('python3'"), 'it stops before a profile, a server or a browser is started')
  assert.ok(/spawn\(browser\.exe,/.test(code), 'the browser that is started is the one found')
})

// ---------- numbers A against B ----------
import { compareNumbers } from '../editor/compare.js'
const A1 = { tris: 1000, parts: 2, size: [10, 20, 30], volume: 6000 }
const sameUnit = unitCompare({ short: 'mm' }, { short: 'mm' })
const byKey = (r) => Object.fromEntries(r.rows.map((x) => [x.key, x]))

test('numbers: the same unit gives counts, three sizes and the volume with B minus A and the percent of A', () => {
  const r = compareNumbers(A1, { tris: 1030, parts: 2, size: [22, 20, 30], volume: 6480 }, sameUnit)
  assert.equal(r.lengths, true)
  assert.deepEqual(r.rows.map((x) => x.key), ['tris', 'parts', 'size_x', 'size_y', 'size_z', 'volume'])
  const k = byKey(r)
  assert.equal(k.tris.delta, 30)
  assert.ok(Math.abs(k.tris.pct - 3) < 1e-9)
  assert.equal(k.size_x.delta, 12)
  assert.equal(k.size_y.delta, 0)
  assert.ok(Math.abs(k.volume.pct - 8) < 1e-9)
  assert.equal(k.parts.delta, 0)
})

test('numbers: different units compare only the counts, an unknown unit too, and nothing is converted', () => {
  const b = { tris: 1500, parts: 3, size: [1, 1, 1], volume: 1 }
  for (const uc of [unitCompare({ short: 'mm' }, { short: 'm' }), unitCompare({ short: '' }, { short: '' }), unitCompare({ short: 'mm' }, { short: '' }), unitCompare({ short: 'm', assumed: true }, { short: 'm' }), null]) {
    const r = compareNumbers(A1, b, uc)
    assert.equal(r.lengths, false)
    assert.deepEqual(r.rows.map((x) => x.key), ['tris', 'parts'])
  }
})

test('numbers: a number that could not be worked out is left out, never shown as 0 (open mesh, too many triangles)', () => {
  const r = compareNumbers(A1, { tris: 1000, parts: 2, size: [10, 20, 30], volume: null }, sameUnit)
  assert.ok(!r.rows.some((x) => x.key === 'volume'))
  const r2 = compareNumbers({ ...A1, volume: undefined }, { tris: 1000, parts: 2, size: [10, 20, 30], volume: 5 }, sameUnit)
  assert.ok(!r2.rows.some((x) => x.key === 'volume'))
  const r3 = compareNumbers({ tris: 5, size: [1, 2, 3] }, { tris: 6, size: [1, 2, 3] }, sameUnit)
  assert.deepEqual(r3.rows.map((x) => x.key), ['tris', 'size_x', 'size_y', 'size_z'])
  assert.deepEqual(compareNumbers(null, null, sameUnit).rows, [])
  assert.ok(!compareNumbers({ tris: NaN }, { tris: 3 }, sameUnit).rows.length)
})

test('numbers: two point clouds have no triangle row, but mixed comparison retains it', () => {
  const cloud = { tris: 0, pointsOnly: true, parts: 1, size: [10, 20, 0] }
  const mesh = { ...cloud, tris: 2, pointsOnly: false }
  assert.deepEqual(compareNumbers(cloud, cloud, sameUnit).rows.map((r) => r.key), ['parts', 'size_x', 'size_y', 'size_z'])
  assert.equal(byKey(compareNumbers(cloud, mesh, sameUnit)).tris.delta, 2)
  assert.equal(byKey(compareNumbers(mesh, cloud, sameUnit)).tris.delta, -2)
})

test('numbers: A with 0 gives no percent (no division by zero), equal numbers give a difference of 0', () => {
  const r = compareNumbers({ tris: 0, size: [0, 1, 1], volume: 0 }, { tris: 10, size: [5, 1, 1], volume: 3 }, sameUnit)
  const k = byKey(r)
  assert.equal(k.tris.pct, null)
  assert.equal(k.tris.delta, 10)
  assert.equal(k.volume.pct, null)
  assert.equal(k.size_y.delta, 0)
  assert.equal(k.size_y.pct, 0)
})

test('numbers: the viewer feeds the table from A\'s parts and mesh check and from B\'s own numbers; the single view is not touched', () => {
  const js = read('viewer.js')
  assert.ok(js.includes('compareNumbers(a, {') && js.includes('measureBVolume(obj, probe, bTris)') && js.includes('updateCompareNumbers(u, scale)'))
  assert.ok(js.includes('if (cmpView.active) updateCompareHeads() // A\'s volume may arrive after B is shown'))
  for (const f of ['index.html', 'panel.html']) assert.ok(read(f).includes('id="cmp-nums"') && read(f).includes('id="cmp-nums-table"'), f)
  assert.equal(read('index.html'), read('panel.html'))
  assert.ok(!/innerHTML/.test(js.slice(js.indexOf('function updateCompareNumbers'), js.indexOf('// near and far for both cameras'))), 'the table is built with textContent only')
})
