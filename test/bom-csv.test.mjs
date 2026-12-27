import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPartsListCsv, partsListCsv } from '../editor/bom-csv.js'
import { linesFromParts } from '../editor/shared/part-bom-core.js'

const header = ['Group', 'Part', 'Qty', 'Length', 'Width', 'Height', 'Unit']

test('CSV preserves grouped quantities, dimensions, blank cells and formula-safe names', () => {
  const first = { path: ['+Frame'], name: ' =Teil, "M"', quantity: 3, ext: [10.5, 2, 0] }
  const lines = linesFromParts([first, { ...first, quantity: 2 }, { name: '@Other', ext: null }])
  const out = partsListCsv(lines, { locale: 'de', header, unit: 'mm' })
  assert.deepEqual([...out.subarray(0, 3)], [239, 187, 191])
  assert.equal(new TextDecoder().decode(out),
    `Group;Part;Qty;Length;Width;Height;Unit\r\n'+Frame;"' =Teil, ""M""";5;"10,5";2;0;mm\r\n;'@Other;1;;;;mm\r\n`)
})

test('CSV groups equivalent placements with dimensions and aborts large grouping', async () => {
  const part = { path: 'Assembly', name: '=2+2', tris: 4, verts: 4, ext: [4, 2, 1] }
  const options = { locale: 'en', header: ['Path', 'Name', 'Count', 'L', 'W', 'H', 'Unit'], unit: 'mm' }
  const job = { check() {}, pause: async () => {}, maxBytes: 1024 }
  const items = [part, { ...part, ext: [4.000001, 2, 1] }, { ...part, ext: [8, 2, 1] }]
  const bytes = await buildPartsListCsv(items, options, job)
  const csv = new TextDecoder().decode(bytes)
  assert.match(csv, /Assembly,'=2\+2,2,4,2,1,mm/)
  assert.match(csv, /Assembly,'=2\+2,1,8,2,1,mm/)
  await assert.rejects(buildPartsListCsv(items, options, { ...job, maxBytes: 20 }), { message: 'csv_limit' })
  await assert.rejects(buildPartsListCsv(items, options, { ...job, maxPlacements: 2 }), { message: 'csv_limit' })
  let cancelled = false
  await assert.rejects(buildPartsListCsv(Array(1024).fill(part), options, {
    ...job,
    check() { if (cancelled) throw new Error('cancelled') },
    async pause() { cancelled = true },
  }), { message: 'cancelled' })
})
