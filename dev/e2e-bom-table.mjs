#!/usr/bin/env node
// End-to-end test of the parts table and the small-parts filter (G-S1) in the 3D Model Viewer, in headless Chromium through the plugin's harness.
//   PLAYWRIGHT_CORE=<folder of playwright-core> CHROMIUM_EXE=<chrome-headless-shell> node dev/e2e-bom-table.mjs
// It loads a generated OBJ of 64 named parts (40 equal small "Screw" boxes, 16 "Nut" boxes, 8 large "Plate" boxes) and checks: lines and counts, the search,
// a click that selects every part of a line, the size filter (parts hidden, the tree dimmed, the export of "only visible parts" still has them, a tick counts), "Show all",
// and the shared table with 6,000 lines (a window of rows that fills the box at once, the keyboard focus).
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const here = dirname(fileURLToPath(import.meta.url))
const CORE = process.env.PLAYWRIGHT_CORE
const EXE = process.env.CHROMIUM_EXE
if (!CORE || !EXE || !existsSync(EXE)) {
  console.error('PLAYWRIGHT_CORE (the playwright-core folder) and CHROMIUM_EXE (a chrome-headless-shell file) must be set; no browser is searched for.')
  process.exit(1)
}
const { chromium } = createRequire(import.meta.url)(CORE)
const dir = mkdtempSync(join(tmpdir(), 'bom-table-mv-'))
let failures = 0
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures++
}

// ---- the model: boxes as OBJ objects; equal boxes at different places are one line
const out = []
let base = 1
function box(name, [w, d, h], [x, y, z]) {
  out.push(`o ${name}`)
  for (let i = 0; i < 8; i++) out.push(`v ${x + (i & 1 ? w : 0)} ${y + (i & 2 ? d : 0)} ${z + (i & 4 ? h : 0)}`)
  const f = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
  for (const q of f) out.push(`f ${q.map((k) => base + k).join(' ')}`)
  base += 8
}
const SCREWS = 40
const NUTS = 16
const PLATES = 8
for (let i = 0; i < SCREWS; i++) box('Screw', [1, 1, 4], [(i % 10) * 10, Math.floor(i / 10) * 10, 0])
for (let i = 0; i < NUTS; i++) box('Nut', [2, 2, 1], [(i % 8) * 12, 50, 0])
for (let i = 0; i < PLATES; i++) box('Plate', [50, 30, 2], [(i % 2) * 55, Math.floor(i / 2) * 35, 10])
const N = SCREWS + NUTS + PLATES
const file = join(dir, 'parts.obj')
writeFileSync(file, out.join('\n') + '\n')

const port = 9800 + Math.floor(Math.random() * 150)
const server = spawn('python3', [join(here, 'harness_server.py'), String(port)], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let browser
try {
  await sleep(800)
  browser = await chromium.launch({ executablePath: EXE, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`http://127.0.0.1:${port}/h/index.html?file=${encodeURIComponent(file)}&lang=en&astext=1`)
  await page.waitForFunction(() => document.documentElement.dataset.state === 'ok', null, { timeout: 120000 })
  await page.evaluate(() => { const d = document.getElementById('bom-card'); d.open = true; d.dispatchEvent(new Event('toggle')) })
  await page.waitForFunction(() => document.querySelectorAll('#bom-table .bom-row:not(.bom-head)').length > 0, null, { timeout: 10000 })
  const tally = await page.textContent('#bom-count')
  check(tally === `3 lines, ${N} parts`, `three lines (Screw, Nut, Plate) and ${N} parts (reads: "${tally}")`)
  const rowsTxt = await page.$$eval('#bom-table .bom-row:not(.bom-head)', (r) => r.map((x) => [x.querySelector('.bom-name').textContent, Number(x.querySelector('.bom-count').textContent), x.querySelector('.bom-size').textContent]))
  check(JSON.stringify(rowsTxt.map((r) => r.slice(0, 2))) === JSON.stringify([['Screw', SCREWS], ['Nut', NUTS], ['Plate', PLATES]]), `quantities ${SCREWS}/${NUTS}/${PLATES} (reads: ${JSON.stringify(rowsTxt)})`)
  check(rowsTxt.every((r) => /\*$/.test(r[2])), 'sizes carry the mark * (OBJ states no unit)')
  await page.fill('#bom-search', 'scr')
  await sleep(200)
  check((await page.textContent('#bom-count')).startsWith('1 of 3 lines'), 'search "scr" leaves one line')
  await page.click('#bom-table .bom-row:not(.bom-head)')
  const sel = await page.$$eval('#parts .part.sel', (r) => r.length)
  check(sel === SCREWS, `a click on the line selects its ${SCREWS} parts in the tree (marked: ${sel})`)
  check((await page.$$eval('#bom-table .bom-row.sel', (r) => r.length)) === 1, 'and the line is marked')
  await page.fill('#bom-search', '')
  await sleep(200)
  // the diagonal is about 120; 4 % is about 4.8: the screws (4) and nuts (2) go, the plates (50) stay
  await page.evaluate(() => { const r = document.getElementById('small-range'); r.value = '4'; r.dispatchEvent(new Event('input')) })
  const note = await page.textContent('#small-note')
  check(note.includes(`${SCREWS + NUTS} of ${N} parts are hidden by size`) && note.includes('They stay in the parts table and 3D exports.') && note.includes('A CSV of visible parts omits them.'), `the filter hides ${SCREWS + NUTS} of ${N} parts (reads: "${note}")`)
  const off = await page.$$eval('#parts .part.off', (r) => r.length)
  check(off >= SCREWS + NUTS, `the tree dims them (${off} rows)`)
  check((await page.textContent('#bom-count')) === `3 lines, ${N} parts`, 'the table still lists every part')
  // with the table open and the filter on, the tree's tool strip stays inside the tree and above the filter (in Orca, item 1142, it ran over the slider: .tree-wrap shrank to 120 px)
  const lay = await page.evaluate(() => {
    const r = (e) => e.getBoundingClientRect()
    const strip = r(document.getElementById('tree-strip')), wrap = r(document.getElementById('tree-wrap')), filter = r(document.getElementById('small-range').parentElement)
    return { strip: strip.bottom, wrap: wrap.bottom, filter: filter.top, open: document.getElementById('bom-card').open }
  })
  check(lay.open && lay.strip <= lay.wrap + 1 && lay.strip <= lay.filter + 1, `the tool strip ends inside the tree and above the size filter (strip ${Math.round(lay.strip)}, tree ${Math.round(lay.wrap)}, filter ${Math.round(lay.filter)})`)
  // the export keeps them (review 1136, P2-2): the real export path of the viewer with "only visible parts" while the filter is on.
  // A size-hidden part is not hidden for the export: counts, "exportable" and the triangles of a written STL are those of the whole model.
  const ex = await page.evaluate(async () => {
    const c = window.__h.exportCtx
    const stlTris = async (only) => {
      const r = await c.buildMesh('stl', { only, target: 'keep' })
      const b = r instanceof ArrayBuffer ? new Uint8Array(r) : r.bytes instanceof Uint8Array ? r.bytes : r.bytes ? new Uint8Array(r.bytes) : r
      return new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(80, true)
    }
    return { only: JSON.stringify(c.counts(true)), all: JSON.stringify(c.counts(false)), exportable: c.exportable(true), stlOnly: await stlTris(true), stlAll: await stlTris(false), hidden: window.__h.parts.filter((x) => x.sizeHidden).length, shown: window.__h.parts.filter((x) => x.obj.visible).length }
  })
  check(ex.hidden > 0 && ex.shown < N, `the filter is on while the export is checked (${ex.hidden} parts hidden by size, ${ex.shown} drawn)`)
  check(ex.only === ex.all, `export counts with "only visible parts" are those of all parts (${ex.only} = ${ex.all})`)
  check(ex.exportable === true, 'the export with "only visible parts" is possible')
  check(ex.stlOnly === ex.stlAll && ex.stlAll > 0, `a written STL with "only visible parts" has every triangle (${ex.stlOnly} of ${ex.stlAll})`)
  const csv = await page.evaluate(async () => {
    const saved = async (value) => {
      const scope = document.getElementById('bom-csv-scope')
      scope.value = value
      scope.dispatchEvent(new Event('change'))
      window.__savedData = null
      await document.getElementById('b-bom-csv').onclick()
      await document.getElementById('b-bom-csv-save').onclick()
      return new TextDecoder().decode(window.__savedData)
    }
    return { visible: await saved('visible'), all: await saved('all') }
  })
  check(csv.visible.includes(`,Plate,${PLATES},50,30,2,`) && !/Screw|Nut/.test(csv.visible), 'the visible CSV omits parts hidden by size and exports the plate dimensions')
  check(csv.all.includes(`,Screw,${SCREWS},4,1,1,`) && csv.all.includes(`,Nut,${NUTS},2,2,1,`), 'the all-parts CSV counts every screw and nut')
  const csvCancelled = await page.evaluate(async () => {
    const prepare = document.getElementById('b-bom-csv')
    const cancel = document.getElementById('b-bom-csv-cancel')
    const save = document.getElementById('b-bom-csv-save')
    window.__savedData = null
    const pending = prepare.onclick()
    const active = !cancel.hidden
    cancel.click()
    await pending
    await save.onclick()
    return active && save.hidden && !window.__savedData
  })
  check(csvCancelled, 'cancelling CSV preparation leaves no file to save')
  const csvRetry = await page.evaluate(async () => {
    const prepare = document.getElementById('b-bom-csv')
    const save = document.getElementById('b-bom-csv-save')
    const call = window.orca.host.call
    const attempts = []
    let respond
    const reply = new Promise((resolve) => { respond = resolve })
    window.orca.host.call = async (method, options) => {
      attempts.push(options.data)
      if (attempts.length === 1) return reply
      if (attempts.length === 2) throw new Error('test save failed')
      return { status: 'saved' }
    }
    try {
      await prepare.onclick()
      const first = save.onclick()
      const busy = save.disabled
      await save.onclick()
      const once = attempts.length === 1
      respond({ status: 'cancelled' })
      await first
      const afterCancel = !save.hidden && !save.disabled
      await save.onclick()
      const afterFailure = !save.hidden && !save.disabled && /Saving failed/.test(save.parentElement.nextElementSibling.textContent)
      await save.onclick()
      const afterSuccess = save.hidden && /Parts list saved/.test(save.parentElement.nextElementSibling.textContent)
      return { busy, once, afterCancel, afterFailure, afterSuccess, sameBytes: attempts.length === 3 && attempts.every((bytes) => bytes === attempts[0]) }
    } finally {
      window.orca.host.call = call
    }
  })
  check(Object.values(csvRetry).every(Boolean), 'CSV keeps the same prepared bytes after cancel or failure, guards concurrent saves, and clears on success')
  // a tick shows one hidden part again: the note counts one less (review 1136, P2-3)
  const noteN = async () => Number(((await page.textContent('#small-note')).match(/^(\d+)/) || [])[1])
  const n0 = await noteN()
  await page.click('#parts .part.off:not(.group) input[type="checkbox"]')
  const n1 = await noteN()
  check(n1 === n0 - 1, `after ticking one hidden part the note says ${n1} (was ${n0})`)
  await page.click('#l-all')
  check((await page.inputValue('#small-range')) === '0', 'Show all switches the size filter off')
  check((await page.$$eval('#parts .part.off', (r) => r.length)) === 0, 'and nothing is dimmed')
  const invalidation = await page.evaluate(() => {
    const $ = (id) => document.getElementById(id)
    const result = []
    const racing = (change) => {
      $('ov-go').click()
      const busy = document.documentElement.dataset.overlaps === 'busy'
      change()
      result.push(busy && document.documentElement.dataset.overlaps === 'idle' && !$('ov-out').children.length && !window.__h.modelRoot.getObjectByName('overlap'))
      $('l-all').click()
    }
    racing(() => document.querySelector('#parts .part:not(.group) input[type=checkbox]').click())
    document.querySelector('#parts .part:not(.group)').click()
    racing(() => window.__h.chrome.hooks.isolate(false))
    racing(() => { $('small-range').value = '4'; $('small-range').dispatchEvent(new Event('input')) })
    return result
  })
  check(invalidation.length === 3 && invalidation.every(Boolean), 'hide, isolate and size filter cancel a running fit check without leaving a stale result or marker')
  await page.evaluate(() => {
    const RealWorker = Worker
    window.__realWorker = RealWorker
    window.Worker = class extends RealWorker {
      postMessage(message, transfer) {
        if (message.type !== 'overlaps') return super.postMessage(message, transfer)
        window.__delayedFit = { worker: this, id: message.id, stopped: false }
      }
      terminate() {
        if (window.__delayedFit?.worker === this) window.__delayedFit.stopped = true
        super.terminate()
      }
    }
    document.getElementById('ov-go').click()
  })
  await page.waitForFunction(() => window.__delayedFit, null, { timeout: 15000 })
  const stopped = await page.evaluate(() => {
    const box = document.querySelector('#parts .part:not(.group) input[type=checkbox]')
    box.click()
    box.click()
    const { worker, id, stopped } = window.__delayedFit
    worker.dispatchEvent(new MessageEvent('message', { data: { id, type: 'done', result: { checked: 1, pairs: [], open: [] } } }))
    window.Worker = window.__realWorker
    return stopped && document.documentElement.dataset.overlaps === 'idle' && !document.getElementById('ov-out').children.length
  })
  check(stopped, 'hiding and immediately showing a part terminates an already dispatched fit worker and discards a late reply')
  const nested = await page.evaluate(async () => {
    const h = window.__h
    const { Group } = await import('three')
    const part = h.parts[0]
    const parent = part.obj.parent
    const hidden = new Group()
    parent.add(hidden)
    hidden.add(part.obj)
    hidden.visible = false
    const exported = async (only) => {
      const b = await h.exportCtx.buildMesh('stl', { only, target: 'keep' })
      return new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(80, true)
    }
    const difference = (await exported(false)) - (await exported(true))
    parent.add(part.obj)
    hidden.removeFromParent()
    return difference === part.tris
  })
  check(nested, 'a visible child inside a hidden group is excluded from the visible STL and included in the all-parts STL')
  const refused = await page.evaluate(async () => {
    const { parts, exportCtx } = window.__h
    const object = parts[0].obj
    object.isInstancedMesh = true
    object.count = 1_000_000
    try {
      await exportCtx.buildMesh('stl', { only: false, target: 'keep' })
      return false
    } catch (error) {
      return /memory limit for this export|too large for the Save dialog/i.test(error.message)
    } finally {
      delete object.isInstancedMesh
      delete object.count
    }
  })
  check(refused, 'STL refuses an oversized instance expansion before allocating placement geometry')
  const objGrid = await page.evaluate(async () => {
    const { BufferGeometry, BufferAttribute, InstancedMesh, Matrix4 } = await import('three')
    const cells = 820
    const stride = cells + 1
    const positions = new Float32Array(stride * stride * 3)
    const indices = new Uint32Array(cells * cells * 6)
    for (let y = 0; y <= cells; y++) for (let x = 0; x <= cells; x++) {
      const offset = (y * stride + x) * 3
      positions[offset] = x
      positions[offset + 1] = y
    }
    for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
      const a = y * stride + x
      indices.set([a, a + 1, a + stride, a + stride, a + 1, a + stride + 1], (y * cells + x) * 6)
    }
    const h = window.__h
    const part = h.parts[0]
    const original = { obj: part.obj, geometry: part.obj.geometry, orig: part.orig, verts: part.verts, tris: part.tris, name: part.name }
    const grid = new BufferGeometry().setAttribute('position', new BufferAttribute(positions, 3)).setIndex(new BufferAttribute(indices, 1))
    const instances = new InstancedMesh(grid, original.obj.material, 3)
    for (let i = 0; i < instances.count; i++) instances.setMatrixAt(i, new Matrix4())
    const visibility = h.parts.slice(1).map((p) => [p, p.visible, p.obj.visible])
    try {
      part.obj.geometry = grid
      part.orig = null
      part.name = 'G'
      part.verts = positions.length / 3
      part.tris = indices.length / 3
      for (const [p] of visibility) p.visible = p.obj.visible = false
      const $ = (id) => document.getElementById(id)
      $('ex-format').value = 'obj'
      $('ex-format').dispatchEvent(new Event('change'))
      $('ex-visible').checked = true
      $('ex-up').value = 'keep'
      window.__saved = null
      await $('b-ex-make').onclick()
      if (!$('b-ex-save').disabled) await $('b-ex-save').onclick()
      const saved = window.__saved
      const result = $('ex-result').textContent
      const savedBytes = new Uint8Array(window.__savedData || 0)
      let writtenFaces = 0
      for (let i = 1; i < savedBytes.length - 1; i++) {
        if (savedBytes[i - 1] === 10 && savedBytes[i] === 102 && savedBytes[i + 1] === 32) writtenFaces++
      }
      window.__saved = null
      window.__savedData = null
      original.obj.parent.add(instances)
      part.obj = instances
      await $('b-ex-make').onclick()
      $('b-ex-save').click()
      const overflow = $('b-ex-save').disabled && !window.__saved && document.documentElement.dataset.export === 'idle'
      part.obj = original.obj
      instances.removeFromParent()

      // The first vertex read schedules an index edit at the first event-loop yield during export.
      const attribute = grid.getAttribute('position')
      const readX = attribute.getX
      let scheduled = false
      let changed = false
      attribute.getX = function (...args) {
        if (!scheduled) {
          scheduled = true
          queueMicrotask(() => {
            grid.index.array[1] = stride + 1
            grid.index.needsUpdate = true
            changed = true
          })
        }
        return readX.apply(this, args)
      }
      let cancelled = false
      try {
        await h.exportCtx.buildMesh('obj', { only: true, target: 'keep' })
      } catch (error) {
        cancelled = error.message === 'cancelled'
      } finally {
        attribute.getX = readX
      }
      return { result, saved, overflow, cancelled: changed && cancelled, writtenFaces, expectedFaces: indices.length / 3 }
    } finally {
      part.obj = original.obj
      original.obj.geometry = original.geometry
      part.orig = original.orig
      part.name = original.name
      part.verts = original.verts
      part.tris = original.tris
      for (const [p, visible, objectVisible] of visibility) {
        p.visible = visible
        p.obj.visible = objectVisible
      }
      instances.removeFromParent()
      instances.dispose()
      grid.dispose()
      window.__savedData = null
    }
  })
  check(objGrid.saved?.mime === 'model/obj' && objGrid.saved.bytes > 0 && objGrid.saved.bytes <= 39_018_944,
    `the 820×820 indexed grid saves as OBJ within the byte bound (${objGrid.saved?.mime ?? objGrid.result}, ${objGrid.saved?.bytes ?? 0} bytes)`)
  check(objGrid.writtenFaces === objGrid.expectedFaces,
    `the saved grid includes all ${objGrid.expectedFaces} faces (${objGrid.writtenFaces} written)`)
  check(objGrid.overflow, 'a real OBJ byte overflow leaves no copy ready to save')
  check(objGrid.cancelled, 'updating an index after OBJ writing starts cancels the export before bytes are offered')
  const lateCsv = await page.evaluate(async () => {
    const prepare = document.getElementById('b-bom-csv')
    const save = document.getElementById('b-bom-csv-save')
    const call = window.orca.host.call
    let reply
    let attempts = 0
    window.orca.host.call = async () => {
      if (++attempts === 1) return new Promise((resolve) => { reply = resolve })
      return { status: 'saved' }
    }
    try {
      // Use a small model after the large OBJ tests above.
      const install = async (name) => {
        window.__handler({ fileType: 'obj', content: { kind: 'text', text: `o ${name}\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n` } })
        for (let i = 0; i < 180; i++) {
          if (window.__h.parts[0]?.name === name) return
          await new Promise((resolve) => requestAnimationFrame(resolve))
        }
        throw new Error('CSV replacement did not load')
      }
      await install('BeforeCsv')
      await prepare.onclick()
      const oldSave = save.onclick()
      await install('AfterCsv')
      const invalidated = save.hidden
      await prepare.onclick()
      const waits = !save.hidden && save.disabled
      reply({ status: 'saved' })
      await oldSave
      const unchanged = !save.hidden && !save.disabled && /ready to save/.test(save.parentElement.nextElementSibling.textContent)
      await save.onclick()
      return invalidated && waits && unchanged && save.hidden && attempts === 2
    } finally {
      window.orca.host.call = call
    }
  })
  check(lateCsv, 'a successful late CSV dialog cannot clear a prepared CSV for the replacement model')
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors[0] : ''}`)

  // ---- a long table draws only a window of its rows (the shared module, mounted in the same page with the page's own styles)
  const win = await page.evaluate(async () => {
    const { createBomTable } = await import('/h/shared/part-bom-ui.js')
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;left:0;top:0;width:520px;z-index:99;background:var(--bg)'
    const old = document.getElementById('bom-host') // the page's own table steps aside: the ids are the same
    if (old) old.replaceChildren()
    document.body.append(host)
    const lines = Array.from({ length: 6000 }, (_, i) => ({ path: `A / ${Math.floor(i / 10)}`, name: `Part ${i}`, count: 1 + (i % 7), ext: [10 + (i % 50), 5, 5], meshes: [i] }))
    const chosen = []
    const ui = createBomTable({ t: (k) => k, fmt: String, host, getLines: () => lines, sizeText: (l) => `${l.ext[0]} mm`, selected: () => new Set(), onSelect: (m, mode) => chosen.push([m, mode]) })
    ui.render()
    const sc = host.querySelector('#bom-scroll')
    const out = { drawn0: ui.stats().drawn, total: ui.stats().lines }
    // review 1136, P2-1: at the first render the rows fill the box (it was 9 rows in a 320 px box)
    const box = sc.getBoundingClientRect()
    const drawnRows = [...document.querySelectorAll('#bom-table .bom-row:not(.bom-head)')]
    out.lastBottom = drawnRows.length ? drawnRows[drawnRows.length - 1].getBoundingClientRect().bottom : 0
    out.boxBottom = box.bottom
    out.boxH = box.height
    // the keyboard: the row it is on takes the focus (no aria-activedescendant on an element without a role)
    sc.focus()
    for (let k = 0; k < 3; k++) sc.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    out.focused = document.activeElement && document.activeElement.id
    out.activedesc = sc.hasAttribute('aria-activedescendant')
    sc.scrollTop = 24 * 3000
    sc.dispatchEvent(new Event('scroll'))
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const names = [...host.querySelectorAll('.bom-name')].map((x) => x.textContent)
    out.drawn1 = ui.stats().drawn
    out.hasRow3000 = names.includes('Part 3000')
    out.hasRow0 = names.includes('Part 0')
    host.querySelector('.bom-row:not(.bom-head)').click()
    out.chosen = chosen.length
    return out
  })
  check(win.total === 6000 && win.drawn0 < 60, `6000 lines: only ${win.drawn0} rows are drawn at the top`)
  check(win.drawn1 < 60 && win.hasRow3000 && !win.hasRow0, `scrolled to the middle: ${win.drawn1} rows drawn, row 3000 is there, row 0 is not`)
  check(win.chosen === 1, 'a click on a row of the window reaches the callback')
  check(win.boxH >= 300 && win.lastBottom >= win.boxBottom - 1, `at the first render the drawn rows fill the ${Math.round(win.boxH)} px box (last row ends at ${Math.round(win.lastBottom)}, box at ${Math.round(win.boxBottom)})`)
  check(win.focused === 'bom-r-2' && !win.activedesc, `three arrow keys put the focus on the third row (${win.focused}), no aria-activedescendant`)
  check(errors.length === 0, `no page errors after the window test${errors.length ? ': ' + errors[0] : ''}`)
} finally {
  try {
    await browser?.close()
  } finally {
    server.kill()
    rmSync(dir, { recursive: true, force: true })
  }
}
console.log(failures ? `${failures} check(s) FAILED` : 'all checks passed')
process.exit(failures ? 1 : 0)
