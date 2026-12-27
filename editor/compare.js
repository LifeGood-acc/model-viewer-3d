// A/B comparison (stage 1): two views side by side, each with its own THREE.js scene. A is the viewer's own model; B is a second file
// that lives in memory only. This file holds the logic that needs no page (limits, units, camera link, placement) and the factory of the
// second view. viewer.js wires it in; with the comparison off nothing here runs and the single view is exactly what it was.

/** Whether B may be added. The limits are the viewer's own one-file limits (`limits.hardMax`, `limits.gate`, from lib.js); here they are
 *  applied to B alone and to the sum of A and B, because both files are in memory at the same time.
 *  `aBytes`: the file on the left (0: none); `bBytes`: the file to add; `approved`: the person already said yes to the question.
 *  Returns { action: 'toobig' | 'toobig_sum' | 'gate' | 'load', total }. */
export function planCompare({ aBytes, bBytes, limits, approved }) {
  const a = Math.max(0, Number(aBytes) || 0)
  const b = Math.max(0, Number(bBytes) || 0)
  const total = a + b
  if (b > limits.hardMax) return { action: 'toobig', total }
  if (total > limits.hardMax) return { action: 'toobig_sum', total }
  if (total > (limits.gate ?? Infinity) && !approved) return { action: 'gate', total }
  return { action: 'load', total }
}

/** Compares the units of the two files. Never scales anything: it only says whether the numbers are in the same unit.
 *  `a`, `b`: { short, assumed? } as the viewer keeps them. Returns { differ, assumed, a, b }:
 *  `differ`: the stated units are not the same (the sizes on screen are not comparable as they stand);
 *  `assumed`: at least one unit is a guess (PLY, OBJ, STL ... do not say), so equal numbers prove nothing. */
export function unitCompare(a, b) {
  const sa = a && a.short ? String(a.short) : ''
  const sb = b && b.short ? String(b.short) : ''
  return { differ: sa !== sb, assumed: !!((a && a.assumed) || (b && b.assumed)), a: sa, b: sb }
}

/** Display B in the world units of A. Confirmed metadata is required for both sides. */
export function comparisonScale(a, b, meters) {
  if (!a || !b || a.assumed || b.assumed || !Object.hasOwn(meters, a.short) || !Object.hasOwn(meters, b.short)) return null
  return meters[b.short] / meters[a.short]
}

// The numbers of A and B side by side. `a`, `b`: { tris, pointsOnly?, parts, size: [x, y, z], volume } (a number that could not be worked out is null or missing);
// `uc`: unitCompare(a.unit, b.unit). Returns { rows: [{ key, kind: 'count' | 'length' | 'volume', a, b, delta (B minus A), pct (of A, or null when A is 0) }], lengths }.
// Sizes and volume are only compared when both files state the same unit (`lengths`); with different or unknown units only the counts are compared, nothing is
// converted. A row whose number is missing on either side is left out, never shown as 0. The sizes are the extents as drawn (x, y, z of the view).
export function compareNumbers(a, b, uc) {
  const rows = []
  const add = (key, kind, x, y) => {
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return
    rows.push({ key, kind, a: x, b: y, delta: y - x, pct: x !== 0 ? ((y - x) / x) * 100 : null })
  }
  if (!(a?.pointsOnly && b?.pointsOnly)) add('tris', 'count', a?.tris, b?.tris)
  add('parts', 'count', a && a.parts, b && b.parts)
  const lengths = !!uc && !uc.assumed && !uc.differ && uc.a !== '' && uc.b !== ''
  if (lengths) {
    ;['x', 'y', 'z'].forEach((k, i) => add('size_' + k, 'length', a && a.size && a.size[i], b && b.size && b.size[i]))
    add('volume', 'volume', a && a.volume, b && b.volume)
  }
  return { rows, lengths }
}

const EPS = 1e-9
const same3 = (u, v) => Math.abs(u.x - v.x) < EPS && Math.abs(u.y - v.y) < EPS && Math.abs(u.z - v.z) < EPS
export function samePose(a, b) {
  return same3(a.camera.position, b.camera.position) && same3(a.controls.target, b.controls.target) && Math.abs(a.camera.zoom - b.camera.zoom) < EPS
}

/** Puts the camera of `src` where the camera of `dst` is: position, target and zoom (the lens and the depth range stay each view's own). */
export function copyPose(src, dst) {
  if (samePose(src, dst)) return false
  dst.camera.position.copy(src.camera.position)
  dst.camera.up.copy(src.camera.up)
  dst.camera.zoom = src.camera.zoom
  dst.controls.target.copy(src.controls.target)
  dst.camera.updateProjectionMatrix()
  dst.controls.update()
  return true
}

/** The link between the two cameras: moving one moves the other while `isLinked()` says so. The copy does not echo back. */
export function createPoseLink(a, b, isLinked) {
  let busy = false
  const run = (src, dst) => {
    if (busy || !isLinked()) return false
    busy = true
    try {
      return copyPose(src, dst)
    } finally {
      busy = false
    }
  }
  return {
    fromA: () => run(a, b),
    fromB: () => run(b, a),
    /** Both cameras to the pose of A, whether linked or not (a preset or "Show all" is for both). */
    force: () => {
      if (busy) return false
      busy = true
      try {
        return copyPose(a, b)
      } finally {
        busy = false
      }
    }
  }
}

/** Preserve the last chosen view through layout changes by keeping both of its opening angles.
 * The lens only widens when needed. The orbit position, target and zoom stay with the user,
 * and returning to the reference aspect restores its original projection. */
export function createViewportProjection(camera) {
  const defaultFov = camera.fov
  let reference = null
  const current = () => ({ fov: camera.fov, aspect: camera.aspect })
  return {
    reset(preserve) {
      camera.fov = defaultFov
      camera.updateProjectionMatrix()
      reference = preserve ? current() : null
    },
    remember() {
      if (reference) reference = current()
    },
    resize(aspect) {
      if (reference) {
        const stretch = reference.aspect / aspect
        camera.fov = stretch <= 1 ? reference.fov :
          Math.atan(Math.tan(reference.fov * Math.PI / 360) * stretch) * 360 / Math.PI
      }
      camera.aspect = aspect
      camera.updateProjectionMatrix()
    }
  }
}

/** Where B stands so that it can be compared with A without changing a size: the same floor and the same middle (x, z) as A. Only a move.
 *  Boxes are { min: {x,y,z}, max: {x,y,z} }. Without A, B stands on y = 0 around the origin. */
export function placeBeside(aBox, bBox) {
  const cx = (b) => (b.min.x + b.max.x) / 2
  const cz = (b) => (b.min.z + b.max.z) / 2
  if (!aBox) return { x: -cx(bBox), y: -bBox.min.y, z: -cz(bBox) }
  return { x: cx(aBox) - cx(bBox), y: aBox.min.y - bBox.min.y, z: cz(aBox) - cz(bBox) }
}

/** The box around several boxes, as { center: [x,y,z], diag, radius } (diag: length of its diagonal; at least 1e-6). */
export function unionFit(boxes) {
  const list = boxes.filter(Boolean)
  if (!list.length) return null
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (const b of list) {
    for (const [i, k] of ['x', 'y', 'z'].entries()) {
      lo[i] = Math.min(lo[i], b.min[k])
      hi[i] = Math.max(hi[i], b.max[k])
    }
  }
  const diag = Math.max(Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), 1e-6)
  return { center: [0, 1, 2].map((i) => (lo[i] + hi[i]) / 2), diag, radius: diag / 2 }
}

// The section plane for both views, in WORLD coordinates (the world of A's scene: A's file axes turned by its "Up is" choice). B stands in that
// same world (its own up choice is applied below the placement), so one plane cuts both models at the same place. The range of the slider is
// the box around A and B (only A's box without B), so that a larger B can be cut through too. `axis`: 'x' | 'y' | 'z' of the WORLD; `t`: 0..1
// along that range; `flip`: keep the other side. Returns { normal: [x,y,z], constant } (three.js plane: normal . p + constant >= 0 stays), or null.
export function worldSectionPlane(axis, t, boxes, flip) {
  const i = { x: 0, y: 1, z: 2 }[axis]
  const list = boxes.filter(Boolean)
  if (i === undefined || !list.length) return null
  const k = 'xyz'[i]
  const lo = Math.min(...list.map((b) => b.min[k]))
  const hi = Math.max(...list.map((b) => b.max[k]))
  const pos = lo + (hi - lo) * Math.min(1, Math.max(0, t))
  const n = [0, 0, 0]
  n[i] = flip ? -1 : 1
  return { normal: n, constant: flip ? pos : -pos }
}

// The colours of the overlay. A is the viewer's "solid gray" (shared/shading.js); B's orange is dark enough to stand apart from it by lightness, not
// only by hue (contrast at least 3:1 against the grey and against the light and dark backgrounds of Orca; test/compare-stage2.test.mjs).
export const OVERLAY_GREY = 0xc8ccd2
export const OVERLAY_TINT = 0xb84a00
// WCAG contrast of two sRGB colours (0xrrggbb): (lighter + 0.05) / (darker + 0.05).
export function contrastRatio(a, b) {
  const lum = (c) => {
    const ch = [(c >> 16) & 255, (c >> 8) & 255, c & 255].map((v) => {
      const x = v / 255
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

export const OVERLAY_ALIGN = ['origin', 'floor']
export const B_SHADINGS = ['original', 'solid', 'xray', 'normals']
// Where B stands in the overlay. 'origin': no move at all (the same origin as A: the right choice for two revisions of one CAD file);
// 'floor': the same floor and middle as beside A (for files whose origins differ, such as scans). Never a scale.
export function overlayOffset(align, aBox, bBox) {
  if (align === 'floor') return placeBeside(aBox, bBox)
  return { x: 0, y: 0, z: 0 }
}

// What sticks out, in the overlay. A and B are drawn in one scene; where their surfaces lie on each other one of them has to win.
// 'b': A wins (B is pushed back): grey = A or equal, orange = B beyond A. 'a': B wins: orange = B or equal, grey = A beyond B.
// Returns the polygon offset of B's materials.
export function overlayOffsetFor(sticksOut) {
  return sticksOut === 'a' ? { factor: -2, units: -2 } : { factor: 2, units: 2 }
}

// A look for B: opacity 0.05..1, one of B_SHADINGS; anything else falls back to the safe value.
export function cleanLook(l) {
  const o = l && l.opacity !== null && l.opacity !== undefined ? Number(l.opacity) : NaN
  return { shading: l && B_SHADINGS.includes(l.shading) ? l.shading : 'original', opacity: Number.isFinite(o) ? Math.min(1, Math.max(0.05, o)) : 1 }
}

/** The second view. `deps`: { THREE, OrbitControls, canvas, makeRenderer?, disposeObject, niceStep, onChange }.
 *  `makeRenderer(canvas)` defaults to a WebGLRenderer (a test passes a stand-in). The renderer, the scene and the controls are made when the
 *  view is opened and given back by `end()`, so a viewer that never compares never owns a second WebGL context. */
export function createCompareView(deps) {
  const { THREE, OrbitControls, canvas, disposeObject, niceStep } = deps
  let renderer = null
  let scene = null
  let camera = null
  let projection = null
  let controls = null
  let placement = null
  let modelRoot = null
  let helpers = null
  let model = null
  let meta = null
  let box = null // B's box in the world of its own scene, after placement
  let flags = { grid: true, axes: true, box: false, dark: false }
  let want = false
  let raf = 0
  let lost = false
  let clip = null // the section plane (world), or null
  let look = { shading: 'original', opacity: 1 }
  let ov = null // the overlay: { scene, align, sticksOut, opacity, aBox } while B stands in A's scene
  let looks = null // the materials B owns for its looks (grey, x-ray, normals, the overlay tint)
  const pointLooks = new Map() // the orange of points in the overlay, one per point size and size rule
  const fileSize = new THREE.Vector3()
  const onLost = (e) => {
    e.preventDefault()
    lost = true
  }
  const onRestored = () => {
    lost = false
    api.requestRender()
  }

  function ensure() {
    if (renderer) return
    renderer = deps.makeRenderer ? deps.makeRenderer(canvas) : new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2))
    renderer.localClippingEnabled = true
    scene = new THREE.Scene()
    camera = new THREE.PerspectiveCamera(50, 1, 0.01, 1000)
    projection = createViewportProjection(camera)
    camera.up.set(0, 1, 0)
    scene.add(camera)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 1.6))
    const headlight = new THREE.DirectionalLight(0xffffff, 1.8) // light from the camera, as in A
    headlight.position.set(0.3, 0.6, 1)
    headlight.target.position.set(0, 0, -1)
    camera.add(headlight, headlight.target)
    placement = new THREE.Group()
    modelRoot = new THREE.Group()
    placement.add(modelRoot)
    helpers = new THREE.Group()
    scene.add(placement, helpers)
    controls = new OrbitControls(camera, canvas)
    controls.screenSpacePanning = true
    controls.zoomToCursor = true
    controls.enableDamping = false
    controls.addEventListener('change', () => {
      projection.remember()
      api.requestRender()
      if (deps.onChange) deps.onChange()
    })
    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
  }

  function clearHelpers() {
    if (!helpers) return
    for (const o of [...helpers.children]) {
      helpers.remove(o)
      if (o.geometry) o.geometry.dispose()
      if (o.material) o.material.dispose()
    }
  }

  function applyUp(up) {
    modelRoot.rotation.set(0, 0, 0)
    if (up === '-y') modelRoot.rotation.x = Math.PI
    else if (up === 'z') modelRoot.rotation.x = -Math.PI / 2
  }

  function applyFlags() {
    for (const o of helpers ? helpers.children : []) {
      if (o.userData.kind === 'grid') {
        o.visible = flags.grid
        o.material.color.set(flags.dark ? 0x6b7078 : 0x8b9098)
      } else if (o.userData.kind === 'axes') o.visible = flags.axes
      else if (o.userData.kind === 'box') o.visible = flags.box
    }
  }

  function meshesOf(root) {
    const r = []
    if (root) root.traverse((o) => o.geometry && (o.isMesh || o.isPoints || o.isLine) && r.push(o))
    return r
  }
  function rawBox() {
    const raw = new THREE.Box3()
    for (const o of meshesOf(model)) {
      o.updateWorldMatrix(true, false)
      raw.union(meshBox(o).clone().applyMatrix4(o.matrixWorld))
    }
    return raw
  }
  function meshBox(o) {
    const target = o.isInstancedMesh ? o : o.geometry
    if (!target.boundingBox) target.computeBoundingBox()
    return target.boundingBox
  }
  function ownLooks() {
    if (looks) return looks
    looks = {
      solid: new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.9, metalness: 0 }),
      xray: new THREE.MeshBasicMaterial({ color: 0x6fa8dc, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
      normals: new THREE.MeshNormalMaterial(),
      tint: new THREE.MeshStandardMaterial({ color: OVERLAY_TINT, roughness: 0.8, metalness: 0, side: THREE.DoubleSide }),
      tintPoints: null, // made per size: points keep their own size in the overlay
      tintLine: new THREE.LineBasicMaterial({ color: OVERLAY_TINT })
    }
    return looks
  }
  function pointTint(o) {
    const key = `${o.size}|${o.sizeAttenuation}`
    if (!pointLooks.has(key)) pointLooks.set(key, new THREE.PointsMaterial({ color: OVERLAY_TINT, size: o.size, sizeAttenuation: o.sizeAttenuation }))
    return pointLooks.get(key)
  }
  function disposeLooks() {
    if (!looks) return
    for (const m of Object.values(looks)) if (m) m.dispose()
    for (const m of pointLooks.values()) m.dispose()
    pointLooks.clear()
    looks = null
  }
  // Draws B as `look` and `clip` say: its own materials (or a grey, x-ray or normals look; in the overlay the orange tint) at the chosen opacity,
  // cut by the world plane. A's materials are never touched. The materials of the file stay on the objects (`userData.cmpOrig`) and come back.
  function applyLook() {
    if (!model) return
    const L = ownLooks()
    const planes = clip ? [clip] : null
    const kind = ov ? 'tint' : look.shading
    const off = ov ? overlayOffsetFor(ov.sticksOut) : null
    const op = ov ? ov.opacity : look.opacity
    for (const mesh of meshesOf(model)) {
      if (mesh.userData.cmpOrig === undefined) mesh.userData.cmpOrig = mesh.material
      const orig = mesh.userData.cmpOrig
      let use = mesh.isMesh && kind !== 'original' ? L[kind] : orig
      if (kind === 'tint' && !mesh.isMesh) use = mesh.isPoints ? pointTint(Array.isArray(orig) ? orig[0] : orig) : L.tintLine // the legend says "B orange": points and lines too
      mesh.material = use
      for (const m of Array.isArray(use) ? use : [use]) {
        if (m.userData.cmpBase === undefined) m.userData.cmpBase = { transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite, po: m.polygonOffset, pf: m.polygonOffsetFactor, pu: m.polygonOffsetUnits }
        const b = m.userData.cmpBase
        m.transparent = b.transparent || op < 1
        m.opacity = b.opacity * op
        m.depthWrite = op < 1 ? false : b.depthWrite
        m.clippingPlanes = planes
        m.polygonOffset = off ? true : b.po
        m.polygonOffsetFactor = off ? off.factor : b.pf
        m.polygonOffsetUnits = off ? off.units : b.pu
      }
    }
    api.requestRender()
  }
  // Puts the materials of the file back on B's objects (before B is disposed, so that no material of the file is left behind).
  function restoreOwn() {
    for (const mesh of meshesOf(model)) {
      if (mesh.userData.cmpOrig === undefined) continue
      mesh.material = mesh.userData.cmpOrig
      delete mesh.userData.cmpOrig
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const b = m.userData.cmpBase
        if (b) Object.assign(m, { transparent: b.transparent, opacity: b.opacity, depthWrite: b.depthWrite, polygonOffset: b.po, polygonOffsetFactor: b.pf, polygonOffsetUnits: b.pu, clippingPlanes: null })
      }
    }
  }

  const api = {
    get active() {
      return !!renderer
    },
    get hasModel() {
      return !!model
    },
    get model() {
      return model
    },
    get modelRoot() {
      return modelRoot
    },
    get box() {
      return box
    },
    get camera() {
      return camera
    },
    get controls() {
      return controls
    },
    get scene() {
      return scene
    },
    get renderer() {
      return renderer
    },
    info() {
      return model ? { ...meta, size: [fileSize.x, fileSize.y, fileSize.z], box } : null
    },
    assignUnit(short) {
      if (meta) meta = { ...meta, unit: { short, assigned: true } }
    },
    setVolume(volume) {
      if (meta) meta = { ...meta, volume }
    },
    setDisplayScale(scale, aBox, reposition = false) {
      if (!model || !placement || (!reposition && placement.scale.x === scale)) return
      placement.scale.setScalar(scale)
      api.place(aBox)
      api.requestRender()
    },
    open() {
      ensure()
      canvas.hidden = false
    },
    /** Puts a decoded file into the view in place of the one before (which is given back first). `obj`: the decoded three.js object;
     *  `m`: { name, type, bytes, unit, up, tris, parts }; `aBox`: A's box in the world (or null). Fails (throws) before anything is
     *  replaced when the object has no usable bounds. */
    setModel(obj, m, aBox) {
      ensure()
      const meshes = []
      obj.traverse((o) => {
        if (o.geometry && o.geometry.getAttribute('position') && (o.isMesh || o.isPoints || o.isLine)) meshes.push(o)
      })
      if (!meshes.length) throw new Error('no_geometry')
      // Validate the candidate in file coordinates before releasing the model currently shown.
      const fb = new THREE.Box3()
      obj.updateMatrixWorld(true)
      for (const o of meshes) {
        const g = meshBox(o).clone().applyMatrix4(o.matrixWorld)
        if (g.isEmpty() || ![g.min.x, g.min.y, g.min.z, g.max.x, g.max.y, g.max.z].every(Number.isFinite)) throw new Error('bad_coords')
        fb.union(g)
      }
      const nextSize = fb.getSize(new THREE.Vector3())
      if (!Number.isFinite(nextSize.length())) throw new Error('bad_coords')
      api.release()
      model = obj
      meta = m
      placement.position.set(0, 0, 0)
      applyUp(m.up)
      modelRoot.add(model)
      fileSize.copy(nextSize)
      api.place(aBox)
      applyLook()
      return api.info()
    },
    /** Moves B next to A's floor and middle (no scaling) and rebuilds B's helpers. Called again whenever A changes. */
    place(aBox) {
      if (!model) return
      if (ov) return api.overlayPlace(aBox) // in the overlay B is placed by its own rule (origin or floor), not beside A
      placement.position.set(0, 0, 0)
      const raw = rawBox()
      const off = placeBeside(aBox, raw)
      placement.position.set(off.x, off.y, off.z)
      placement.updateMatrixWorld(true)
      box = raw.clone().translate(new THREE.Vector3(off.x, off.y, off.z))
      clearHelpers()
      const size = box.getSize(new THREE.Vector3())
      const center = box.getCenter(new THREE.Vector3())
      const diag = Math.max(size.length(), 1e-6)
      const horiz = Math.max(size.x, size.z, diag * 0.1)
      const step = niceStep(horiz * 1.5)
      const cells = Math.min(200, Math.max(4, Math.ceil((horiz * 1.6) / step / 2) * 2))
      const grid = new THREE.GridHelper(cells * step, cells, 0x888888, 0x888888)
      grid.position.set(center.x, box.min.y, center.z)
      grid.material.transparent = true
      grid.material.opacity = 0.35
      grid.userData.kind = 'grid'
      const axes = new THREE.AxesHelper(diag * 0.12)
      axes.material.depthTest = false
      axes.renderOrder = 10
      axes.userData.kind = 'axes'
      const bx = new THREE.Box3Helper(box, 0xe0a030)
      bx.userData.kind = 'box'
      helpers.add(grid, axes, bx)
      applyFlags()
    },
    // The section for B: a world plane { normal, constant } (or null). Applies at once and to every file loaded later.
    setClip(plane) {
      clip = plane ? new THREE.Plane(new THREE.Vector3(...plane.normal), plane.constant) : null
      applyLook()
    },
    get clip() {
      return clip
    },
    // B's shading and opacity ({ shading: 'original' | 'solid' | 'xray' | 'normals', opacity }). A is not affected; no studio look (no second shadow map).
    setLook(l) {
      look = cleanLook(l)
      applyLook()
    },
    get look() {
      return look
    },
    get overlay() {
      return ov
    },
    // The overlay: B stands in A's scene (`target`; no second copy of anything), orange at `opacity`, in A's world, seen with A's camera.
    // B's own canvas goes quiet; `overlayOff` puts B back into its own scene with its own materials.
    overlayOn(target, o = {}) {
      if (!renderer || !model || ov) return false
      ov = { scene: target, align: OVERLAY_ALIGN.includes(o.align) ? o.align : 'origin', sticksOut: o.sticksOut === 'a' ? 'a' : 'b', opacity: Math.min(1, Math.max(0.05, Number(o.opacity) || 0.5)), aBox: o.aBox || null }
      target.add(placement)
      canvas.hidden = true
      api.overlayPlace(ov.aBox)
      applyLook()
      return true
    },
    // Moves B for the overlay (origin: no move; floor: floor and middle of A). Also used when A changes.
    overlayPlace(aBox) {
      if (!ov || !model) return
      ov.aBox = aBox || null
      placement.position.set(0, 0, 0)
      placement.updateMatrixWorld(true)
      const raw = rawBox()
      const off = overlayOffset(ov.align, aBox, raw)
      placement.position.set(off.x, off.y, off.z)
      placement.updateMatrixWorld(true)
      box = raw.clone().translate(new THREE.Vector3(off.x, off.y, off.z))
    },
    overlayChange(o) {
      if (!ov) return
      if (OVERLAY_ALIGN.includes(o.align)) ov.align = o.align
      if (o.sticksOut !== undefined) ov.sticksOut = o.sticksOut === 'a' ? 'a' : 'b'
      if (o.opacity !== undefined) ov.opacity = Math.min(1, Math.max(0.05, Number(o.opacity) || ov.opacity))
      api.overlayPlace(ov.aBox)
      applyLook()
    },
    overlayOff(aBox) {
      if (!ov) return false
      ov.scene.remove(placement)
      ov = null
      if (scene) scene.add(placement)
      canvas.hidden = false
      if (model) {
        api.place(aBox)
        applyLook()
      }
      return true
    },
    setFlags(f) {
      flags = { ...flags, ...f }
      applyFlags()
    },
    /** The depth range of the camera (shared with A's so that a very large and a very small model fit in one view). */
    setDepth(near, far) {
      if (!camera) return
      camera.near = near
      camera.far = far
      camera.updateProjectionMatrix()
      controls.maxDistance = far * 0.8
      controls.minDistance = near * 2
    },
    resetProjection(preserve) {
      projection?.reset(preserve)
    },
    resize(w, h) {
      if (!renderer) return
      renderer.setSize(Math.max(1, w), Math.max(1, h), false)
      projection.resize(Math.max(1, w) / Math.max(1, h))
      api.requestRender()
    },
    /** Gives back B's file only (geometry, materials, textures); the view stays open and empty. */
    release() {
      if (!model) return
      restoreOwn()
      modelRoot.remove(model)
      disposeObject(model)
      model = null
      meta = null
      box = null
      clearHelpers()
    },
    /** One frame. `from` is A's scene: B shows the same background (a color, a gradient, or none for the checker pattern). */
    render(from) {
      if (!renderer || lost || ov) return
      if (from) {
        scene.background = from.background
        canvas.classList.toggle('studio-clear', from.background === null)
      }
      renderer.render(scene, camera)
    },
    requestRender() {
      if (!renderer || want || lost) return
      want = true
      raf = requestAnimationFrame(() => {
        want = false
        raf = 0
        api.render(deps.source ? deps.source() : null)
      })
    },
    /** Closes the view: B's file, the helpers, the controls, the renderer and its WebGL context are all given back. */
    end() {
      if (ov) api.overlayOff(null)
      api.release()
      disposeLooks()
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      want = false
      if (!renderer) return
      clearHelpers()
      controls.dispose()
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      scene.clear()
      renderer.dispose()
      if (typeof renderer.forceContextLoss === 'function') renderer.forceContextLoss()
      renderer = scene = camera = projection = controls = placement = modelRoot = helpers = null
      canvas.hidden = true
    }
  }
  return api
}
