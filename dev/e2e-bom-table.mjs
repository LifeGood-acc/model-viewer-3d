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
await sleep(800)
const browser = await chromium.launch({ executablePath: EXE, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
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
  check(note.includes(`${SCREWS + NUTS} of ${N} parts are hidden by size`) && note.includes('They stay in the parts table and every export.') && !/CSV/.test(note), `the filter hides ${SCREWS + NUTS} of ${N} parts (reads: "${note}")`)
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
  // a tick shows one hidden part again: the note counts one less (review 1136, P2-3)
  const noteN = async () => Number(((await page.textContent('#small-note')).match(/^(\d+)/) || [])[1])
  const n0 = await noteN()
  await page.click('#parts .part.off:not(.group) input[type="checkbox"]')
  const n1 = await noteN()
  check(n1 === n0 - 1, `after ticking one hidden part the note says ${n1} (was ${n0})`)
  await page.click('#l-all')
  check((await page.inputValue('#small-range')) === '0', 'Show all switches the size filter off')
  check((await page.$$eval('#parts .part.off', (r) => r.length)) === 0, 'and nothing is dimmed')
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
  await browser.close()
  server.kill()
  rmSync(dir, { recursive: true, force: true })
}
console.log(failures ? `${failures} check(s) FAILED` : 'all checks passed')
process.exit(failures ? 1 : 0)
