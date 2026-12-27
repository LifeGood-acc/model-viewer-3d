// A/B comparison, stage 2 (editor/compare.js and its wiring in viewer.js): the section in world coordinates on both models, B's shading and
// opacity, and the overlay (B inside A's scene, A grey, B orange, what sticks out). A's own materials are never touched by any of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import * as THREE from '../editor/vendor/three.module.js'
import { cleanLook, comparisonScale, contrastRatio, createCompareView, OVERLAY_GREY, OVERLAY_TINT, overlayOffset, overlayOffsetFor, placeBeside, unionFit, worldSectionPlane } from '../editor/compare.js'
import { clipPlane, niceStep, STRINGS } from '../editor/lib.js'
import { ORCA_BG } from '../editor/shared/prefs-core.js'

const editor = join(dirname(fileURLToPath(import.meta.url)), '..', 'editor')
const read = (f) => readFileSync(join(editor, f), 'utf8')
globalThis.requestAnimationFrame ||= () => 0
globalThis.cancelAnimationFrame ||= () => {}

function harness() {
  const log = { rendered: 0, rendererDispose: 0 }
  const canvas = Object.assign(new EventTarget(), { hidden: true, classList: { toggle() {} } })
  class FakeControls {
    constructor(cam) {
      this.object = cam
      this.target = new THREE.Vector3()
    }
    addEventListener() {}
    update() {}
    dispose() {}
  }
  const view = createCompareView({
    THREE,
    OrbitControls: FakeControls,
    canvas,
    niceStep,
    makeRenderer: () => ({ setPixelRatio() {}, setSize() {}, render: () => log.rendered++, dispose: () => log.rendererDispose++, forceContextLoss() {} }),
    disposeObject: (root) =>
      root.traverse((o) => {
        if (o.geometry) o.geometry.dispose()
        if (o.material) o.material.dispose()
      })
  })
  return { view, log, canvas }
}
function box(w, h, d) {
  const g = new THREE.Group()
  const geo = new THREE.BoxGeometry(w, h, d)
  const mat = new THREE.MeshStandardMaterial({ color: 0x336699 })
  const state = { geo: 0, mat: 0 }
  geo.addEventListener('dispose', () => state.geo++)
  mat.addEventListener('dispose', () => state.mat++)
  const mesh = new THREE.Mesh(geo, mat)
  g.add(mesh)
  return { obj: g, mesh, mat, state }
}
const meta = (up = 'y') => ({ name: 'b.glb', type: 'glb', bytes: 1, unit: { short: 'mm' }, up, tris: 12 })
const aBox = { min: { x: -1, y: 0, z: -1 }, max: { x: 1, y: 2, z: 1 } }

test('100 mm and 0.1 m share world bounds with the view-scale option and keep the original geometry', () => {
  const { view } = harness()
  const b = box(0.1, 0.1, 0.1)
  const a = new THREE.Box3(new THREE.Vector3(-50, -50, -50), new THREE.Vector3(50, 50, 50))
  const mm = { short: 'mm' }, m = { short: 'm' }, units = { mm: 0.001, m: 1 }
  assert.equal(comparisonScale({ ...mm, assumed: true }, m, units), null)
  assert.equal(comparisonScale({ short: 'constructor' }, m, units), null)
  view.setModel(b.obj, { ...meta(), unit: m }, a)
  const sourceSize = view.info().size
  view.setDisplayScale(comparisonScale(mm, m, units), a)
  assert.ok(view.box.min.distanceTo(a.min) < 1e-5)
  assert.ok(view.box.max.distanceTo(a.max) < 1e-5)
  assert.equal(Math.abs(worldSectionPlane('x', 0.5, [a, view.box], false).constant), 0)
  assert.ok(view.overlayOn(new THREE.Scene(), { aBox: a, align: 'origin' }))
  assert.ok(view.box.getSize(new THREE.Vector3()).distanceTo(a.getSize(new THREE.Vector3())) < 1e-5)
  assert.deepEqual(view.info().size, sourceSize)
  assert.deepEqual(b.mesh.scale.toArray(), [1, 1, 1])
  view.overlayChange({ align: 'floor' })
  const movedA = a.clone().translate(new THREE.Vector3(10, 0, 0))
  view.setDisplayScale(comparisonScale(mm, m, units), movedA, true)
  assert.ok(view.box.getCenter(new THREE.Vector3()).distanceTo(movedA.getCenter(new THREE.Vector3())) < 1e-5,
    'world bounds follow a changed reference placement at the same scale')
  view.overlayChange({ align: 'origin' })
  view.setDisplayScale(1, a)
  assert.deepEqual(view.box.getSize(new THREE.Vector3()).toArray(), sourceSize)
  view.end()
})

// ---------- the section in world coordinates ----------
test('the world section over A alone is the plane the viewer always had (clipPlane of lib.js), for every axis, side and position', () => {
  const min = [-3, 1, -2]
  const max = [5, 4, 9]
  const b = { min: { x: -3, y: 1, z: -2 }, max: { x: 5, y: 4, z: 9 } }
  for (const axis of ['x', 'y', 'z']) {
    for (const flip of [false, true]) {
      for (const t of [0, 0.25, 0.5, 1, 7, -1]) {
        assert.deepEqual(worldSectionPlane(axis, t, [b, null], flip), clipPlane(axis, t, min, max, flip), `${axis} ${flip} ${t}`)
      }
    }
  }
  assert.equal(worldSectionPlane('w', 0.5, [b], false), null)
  assert.equal(worldSectionPlane('x', 0.5, [null], false), null)
})

test('with B shown the range of the section is the box around A and B (a larger B can be cut through)', () => {
  const a = { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }
  const b = { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 3, z: 1 } }
  const pl = worldSectionPlane('y', 1, [a, b], false)
  assert.equal(pl.constant, -3, 'the top of the slider is the top of the larger model')
  assert.equal(worldSectionPlane('y', 0, [a, b], false).constant, -0)
})

test('one world plane cuts B whatever its "up" is: the cut is in the world, the up choice of B only turns B below the placement', () => {
  for (const up of ['y', 'z', '-y']) {
    const { view } = harness()
    view.open()
    const b = box(2, 4, 6)
    view.setModel(b.obj, meta(up), aBox)
    const plane = { normal: [0, 1, 0], constant: -1 }
    view.setClip(plane)
    assert.equal(b.mat.clippingPlanes.length, 1, up)
    assert.deepEqual([b.mat.clippingPlanes[0].normal.toArray(), b.mat.clippingPlanes[0].constant], [[0, 1, 0], -1])
    // the plane is the same object-space-free world plane: the part of B that is kept is decided by world y, whichever way the file's y points
    view.box && assert.ok(view.box.max.y > view.box.min.y)
    view.setClip(null)
    assert.equal(b.mat.clippingPlanes, null, 'no section: nothing clipped')
    view.end()
  }
})

test('a B loaded after the section was set is cut at once; a replaced B takes over the plane', () => {
  const { view } = harness()
  view.open()
  view.setClip({ normal: [1, 0, 0], constant: 0.5 })
  const first = box(1, 1, 1)
  view.setModel(first.obj, meta(), aBox)
  assert.equal(first.mat.clippingPlanes[0].constant, 0.5)
  const second = box(2, 2, 2)
  view.setModel(second.obj, meta(), aBox)
  assert.equal(second.mat.clippingPlanes[0].constant, 0.5)
  view.end()
})

// ---------- B's own look ----------
test('cleanLook never lets a bad value through', () => {
  assert.deepEqual(cleanLook({ shading: 'matcap', opacity: 'x' }), { shading: 'original', opacity: 1 })
  assert.deepEqual(cleanLook({ shading: 'xray', opacity: 0 }), { shading: 'xray', opacity: 0.05 })
  assert.deepEqual(cleanLook({ shading: 'solid', opacity: 5 }), { shading: 'solid', opacity: 1 })
  assert.deepEqual(cleanLook(null), { shading: 'original', opacity: 1 })
})

test('B opacity fades the file\'s own material, and 100 % gives it back exactly as the file had it', () => {
  const { view } = harness()
  view.open()
  const b = box(1, 1, 1)
  b.mat.opacity = 0.8
  view.setModel(b.obj, meta(), aBox)
  view.setLook({ opacity: 0.5 })
  assert.equal(b.mat.transparent, true)
  assert.ok(Math.abs(b.mat.opacity - 0.4) < 1e-9, 'the file\'s 0.8 is multiplied, not replaced')
  assert.equal(b.mat.depthWrite, false)
  view.setLook({ opacity: 1 })
  assert.equal(b.mat.transparent, false)
  assert.equal(b.mat.opacity, 0.8)
  assert.equal(b.mat.depthWrite, true)
  view.end()
})

test('B shading replaces the material for the look only: the file\'s material comes back, and is the one that is disposed with the file', () => {
  const { view } = harness()
  view.open()
  const b = box(1, 1, 1)
  view.setModel(b.obj, meta(), aBox)
  view.setLook({ shading: 'solid' })
  assert.notEqual(b.mesh.material, b.mat)
  assert.equal(b.mesh.material.isMeshStandardMaterial, true)
  view.setLook({ shading: 'xray' })
  assert.equal(b.mesh.material.transparent, true)
  view.setLook({ shading: 'original' })
  assert.equal(b.mesh.material, b.mat)
  view.setLook({ shading: 'normals' })
  view.release()
  assert.equal(b.mesh.material, b.mat, 'the file\'s own material is back before the file is released')
  assert.equal(b.state.mat, 1, 'and it is disposed exactly once')
  assert.equal(b.state.geo, 1)
  view.end()
})

test('points and lines keep their own material under a B shading (only meshes are re-shaded)', () => {
  const { view } = harness()
  view.open()
  const g = new THREE.Group()
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1], 3))
  const pm = new THREE.PointsMaterial()
  g.add(new THREE.Points(geo, pm))
  view.setModel(g, meta(), aBox)
  view.setLook({ shading: 'solid' })
  assert.equal(g.children[0].material, pm)
  view.end()
})

// ---------- the overlay ----------
test('overlay offsets: "same origin" moves nothing, "floor and middle" is the same move as beside A, never a scale', () => {
  const bb = { min: { x: 5, y: 3, z: 5 }, max: { x: 9, y: 7, z: 9 } }
  assert.deepEqual(overlayOffset('origin', aBox, bb), { x: 0, y: 0, z: 0 })
  assert.deepEqual(overlayOffset('origin', null, bb), { x: 0, y: 0, z: 0 })
  assert.deepEqual(overlayOffset('floor', aBox, bb), placeBeside(aBox, bb))
  assert.deepEqual(overlayOffset('nonsense', aBox, bb), { x: 0, y: 0, z: 0 }, 'an unknown choice never moves B')
})

test('what sticks out: the side that must win on coincident surfaces is pushed the right way', () => {
  assert.ok(overlayOffsetFor('b').factor > 0 && overlayOffsetFor('b').units > 0, 'B pushed back: A wins, orange is only B beyond A')
  assert.ok(overlayOffsetFor('a').factor < 0 && overlayOffsetFor('a').units < 0, 'B pulled forward: B wins, grey is only A beyond B')
})

test('overlay: B stands in A\'s scene (the same objects), its own canvas is quiet, and switching off puts it back', () => {
  const { view, log, canvas } = harness()
  view.open()
  const b = box(2, 2, 2)
  view.setModel(b.obj, meta(), aBox)
  const aScene = new THREE.Scene()
  assert.equal(view.overlayOn(aScene, { align: 'origin', sticksOut: 'b', opacity: 0.5, aBox }), true)
  const placement = b.obj.parent.parent
  assert.equal(placement.parent, aScene, 'B is in A\'s scene, not a copy')
  assert.equal(canvas.hidden, true)
  assert.ok(view.overlay)
  assert.deepEqual(placement.position.toArray(), [0, 0, 0], 'the same origin: nothing moved')
  assert.equal(b.mesh.material.color.getHex(), OVERLAY_TINT, 'B is orange')
  assert.equal(b.mesh.material.polygonOffset, true)
  assert.ok(Math.abs(b.mesh.material.opacity - 0.5) < 1e-9)
  const before = log.rendered
  view.render(aScene)
  assert.equal(log.rendered, before, 'B\'s own renderer draws nothing in the overlay')
  assert.equal(view.overlayOn(aScene, {}), false, 'no second switch-on')
  const want = placeBeside(aBox, new THREE.Box3().setFromObject(b.obj)) // B's box while it stands at the origin
  view.overlayChange({ align: 'floor' })
  assert.deepEqual(placement.position.toArray(), [want.x, want.y, want.z], 'floor and middle')
  view.overlayOff(aBox)
  assert.equal(placement.parent, view.scene, 'B is back in its own scene')
  assert.equal(b.mesh.material, b.mat, 'with its own material')
  assert.equal(b.mat.polygonOffset, false)
  assert.equal(canvas.hidden, false)
  assert.equal(view.overlay, null)
  view.end()
})

test('overlay: ending the comparison or closing B inside the overlay leaves nothing in A\'s scene and gives everything back', () => {
  for (const how of ['end', 'release']) {
    const { view, log } = harness()
    view.open()
    const b = box(1, 1, 1)
    view.setModel(b.obj, meta(), aBox)
    const aScene = new THREE.Scene()
    view.overlayOn(aScene, { aBox })
    if (how === 'end') {
      view.end()
      assert.equal(aScene.children.length, 0, 'A\'s scene has nothing of B left')
      assert.equal(log.rendererDispose, 1)
    } else {
      view.release()
      assert.equal(b.mesh.material, b.mat)
      assert.equal(b.state.mat, 1)
      view.end()
    }
    assert.equal(b.state.geo, 1)
    assert.equal(aScene.children.length, 0)
  }
})

test('overlay: a B that is replaced while the overlay is on stays in A\'s scene, placed by the overlay rule and tinted', () => {
  const { view } = harness()
  view.open()
  view.setModel(box(1, 1, 1).obj, meta(), aBox)
  const aScene = new THREE.Scene()
  view.overlayOn(aScene, { align: 'origin', aBox })
  const next = box(3, 3, 3)
  view.setModel(next.obj, meta(), aBox)
  assert.equal(next.obj.parent.parent.parent, aScene)
  assert.deepEqual(next.obj.parent.parent.position.toArray(), [0, 0, 0])
  assert.equal(next.mesh.material.color.getHex(), OVERLAY_TINT)
  view.end()
})

test('overlay: different "up" axes of A and B are not corrected: Z-up B stands turned by its own up choice and nothing else', () => {
  const { view } = harness()
  view.open()
  const b = box(1, 2, 4)
  view.setModel(b.obj, meta('z'), aBox)
  view.overlayOn(new THREE.Scene(), { align: 'origin', aBox })
  const bb = view.box
  // Z up is turned to Y up (x rotation of -90 degrees): the file's z (4) becomes the height
  assert.ok(Math.abs(bb.max.y - bb.min.y - 4) < 1e-9)
  assert.ok(Math.abs(bb.max.x - bb.min.x - 1) < 1e-9)
  view.end()
})

// ---------- strings and wiring ----------
test('the stage 2 strings exist in both languages with the same placeholders, and German is German', () => {
  const keys = ['cmp_b_look', 'cmp_b_opacity', 'cmp_overlay', 'cmp_overlay_tip', 'cmp_align_origin', 'cmp_align_floor', 'cmp_align_tip', 'cmp_sticks_b', 'cmp_sticks_a', 'cmp_legend_b', 'cmp_legend_a', 'cmp_overlay_note', 'cmp_section_note']
  for (const k of keys) {
    assert.ok(STRINGS.en[k] && STRINGS.de[k], k)
    assert.notEqual(STRINGS.de[k], STRINGS.en[k], `de.${k} is still English`)
  }
  assert.match(STRINGS.en.cmp_overlay_note, /origin/)
  assert.match(STRINGS.en.cmp_overlay_note, /unit/)
})

test('the viewer wires stage 2: one plane for both, the overlay takes A grey and gives A\'s look back, and the single view is unchanged', () => {
  const js = read('viewer.js')
  assert.ok(js.includes('worldSectionPlane(m.axis, tt, [boundsBox, cmpView.hasModel ? cmpView.box : null]'), 'the section range covers B while B is shown')
  assert.ok(js.includes('if (cmpView.active) cmpView.setClip('), 'the same plane goes to B')
  assert.ok(/cmp\.savedShading = state\.shading\s+state\.shading = 'solid'/.test(js), 'A turns grey for the overlay')
  assert.ok(/state\.shading === 'solid'\) \{\s+state\.shading = cmp\.savedShading/.test(js), 'A\'s look is only given back if the person did not choose another one meanwhile')
  assert.ok(/if \(cmpView\.overlay\) setOverlay\(false\)\s+cmpView\.end\(\)|if \(cmpView\.overlay\) setOverlay\(false\)\n/.test(js), 'ending the comparison switches the overlay off first')
  assert.ok(js.includes("cmpView.active && cmpView.hasModel && !cmpView.overlay"), 'no camera link in the overlay (one camera)')
  assert.ok(js.includes('cmpView.active && model && !cmpView.overlay'), 'a drop on the right half is not B in the overlay')
  assert.equal(read('index.html'), read('panel.html'))
  for (const id of ['cmp-overlay', 'cmp-shading', 'cmp-opacity', 'cmp-align', 'cmp-sticks', 'cmp-legend']) assert.ok(read('panel.html').includes(`id="${id}"`), id)
  // A's own materials are not touched by B's look: the stage 2 code names no allMaterials/state of A except the grey of the overlay
  const stage2 = js.slice(js.indexOf('// ---------- stage 2:'), js.indexOf("$('file-input-b').accept ="))
  assert.ok(!/allMaterials/.test(stage2))
})

test('unionFit still gives the box around several boxes (the fit of a preset with the overlay)', () => {
  const f = unionFit([aBox, { min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 1, z: 1 } }])
  assert.deepEqual(f.center, [1.5, 1, 0])
})

// ---------- review 1 (URTEIL-1137): one test per point ----------
test('review 1, point 4: points and lines of B are orange in the overlay too (the legend says "B orange"), and get their own back after it', () => {
  const { view } = harness()
  view.open()
  const g = new THREE.Group()
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1], 3))
  const pm = new THREE.PointsMaterial({ size: 3, color: 0x00ff00 })
  const lm = new THREE.LineBasicMaterial({ color: 0x0000ff })
  g.add(new THREE.Points(geo, pm), new THREE.Line(geo.clone(), lm))
  view.setModel(g, meta(), aBox)
  view.overlayOn(new THREE.Scene(), { aBox })
  const [pts, line] = g.children
  assert.equal(pts.material.color.getHex(), OVERLAY_TINT, 'points orange')
  assert.equal(pts.material.size, 3, 'points keep their size')
  assert.equal(line.material.color.getHex(), OVERLAY_TINT, 'lines orange')
  view.overlayOff(aBox)
  assert.equal(pts.material, pm)
  assert.equal(line.material, lm)
  view.end()
})

test('review 1, point 6: grey A and orange B differ by lightness (at least 3:1), and orange stands out on Orca\'s light and dark backgrounds and on white', () => {
  const shading = readFileSync(join(editor, 'shared', 'shading.js'), 'utf8')
  assert.ok(shading.includes('color: 0x' + OVERLAY_GREY.toString(16)), 'OVERLAY_GREY is the solid gray A turns to')
  const hex = (s) => parseInt(s.slice(1), 16)
  const pairs = { grey: OVERLAY_GREY, light: hex(ORCA_BG.light), dark: hex(ORCA_BG.dark), white: 0xffffff }
  for (const [name, c] of Object.entries(pairs)) assert.ok(contrastRatio(OVERLAY_TINT, c) >= 3, `orange against ${name}: ${contrastRatio(OVERLAY_TINT, c).toFixed(2)}`)
  assert.ok(contrastRatio(0xe8872a, OVERLAY_GREY) < 3, 'the orange of the first version was too close to the grey (1.64:1)')
  assert.ok(Math.abs(contrastRatio(0xffffff, 0x000000) - 21) < 1e-9)
})

test('review 1, points 2, 3 and 5: the viewer gives B the view of A after the overlay, keeps the own look of A in the kept view, and puts B on the turntable', () => {
  const js = read('viewer.js')
  const off = js.slice(js.indexOf('cmpView.overlayOff(boundsBox)'), js.indexOf('cmpView.overlayOff(boundsBox)') + 200)
  assert.ok(/if \(cmp\.linked\) cmpLink\.force\(\)/.test(off), 'point 2: linked again after the overlay, B takes A\'s camera')
  const vs = js.slice(js.indexOf('function viewState() {'), js.indexOf('function scheduleViewSave()'))
  assert.ok(vs.includes('cmpView.overlay && cmp.savedShading !== undefined ? cmp.savedShading : state.shading'), 'point 3: the grey of the overlay is not kept as A\'s shading')
  assert.ok(js.includes('cmpView.overlayOn(spinRoot, {'), 'point 5: B hangs under the turntable with A')
})
