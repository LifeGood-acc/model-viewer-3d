// A small Zstandard decoder (RFC 8878), an own implementation written for this plugin (no foreign code, so not listed in docs/VENDORED.md): Blender 3.0 and newer compress .blend files with zstd, and neither the
// browser (DecompressionStream knows only gzip and deflate) nor Orca's plugin frame has a zstd decoder. Pure code, no DOM.
//
// What it does: every frame of a stream (also several in a row), raw, RLE and compressed blocks, Huffman and FSE coding, repeat offsets.
// What it does not do: dictionaries (an error), and it does not check the optional content checksum (the four bytes are skipped); a damaged
// stream is still caught by the structural checks below, but not every flipped bit is.
// Skippable frames (Blender writes a seek table in one) are skipped.

export class ZstdError extends Error {
  constructor(code) {
    super(code)
    this.code = code // zstd_corrupt | zstd_truncated | zstd_dictionary | zstd_too_large
  }
}
const bad = () => new ZstdError('zstd_corrupt')

export const isZstd = (b) => b.length >= 4 && ((b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd) || (b[0] >= 0x50 && b[0] <= 0x5f && b[1] === 0x2a && b[2] === 0x4d && b[3] === 0x18))

// Predefined distributions (RFC 8878, 3.1.1.3.2.2)
const LL_DEFAULT = [4, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 1, 1, 1, 1, 1, -1, -1, -1, -1]
const ML_DEFAULT = [1, 4, 3, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1, -1, -1]
const OF_DEFAULT = [1, 1, 1, 1, 1, 1, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1]
export const DEFAULTS = { ll: LL_DEFAULT, ml: ML_DEFAULT, of: OF_DEFAULT }

const LL_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]
const LL_BASE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 40, 48, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536]
const ML_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]
const ML_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 37, 39, 41, 43, 47, 51, 59, 67, 83, 99, 131, 259, 515, 1027, 2051, 4099, 8195, 16387, 32771, 65539]

// ---- bits ----------------------------------------------------------------------------------------------------------------------------
// n bits (n <= 24) starting at bit position pos (little endian bit order); bits outside the array are 0
function bitsAt(buf, pos, n) {
  const i = pos >> 3
  const v = ((buf[i] | (buf[i + 1] << 8) | (buf[i + 2] << 16)) | (buf[i + 3] << 24)) >>> (pos & 7)
  return (v & ((1 << n) - 1)) >>> 0
}

// A stream that is read from its end: the last byte holds a 1 bit that marks where the data ends, and the bits before it are read
// backwards. read(n) returns the next n bits with the first one read as the most significant.
class BackBits {
  constructor(buf, start, end) {
    if (end <= start) throw bad()
    const last = buf[end - 1]
    if (last === 0) throw bad()
    this.buf = buf.subarray(start, end)
    this.remaining = (end - start - 1) * 8 + (31 - Math.clz32(last))
    this.over = false // more bits were asked for than the stream holds
  }
  peek(n) {
    if (n === 0) return 0
    const pos = this.remaining - n
    if (pos >= 0) return n <= 24 ? bitsAt(this.buf, pos, n) : bitsAt(this.buf, pos, 16) + bitsAt(this.buf, pos + 16, n - 16) * 65536
    if (n + pos <= 0) return 0
    return bitsAt(this.buf, 0, n + pos) * 2 ** -pos // the bits before the start are zeros
  }
  read(n) {
    const v = this.peek(n)
    this.remaining -= n
    if (this.remaining < 0) this.over = true
    return v
  }
}

// ---- FSE ----------------------------------------------------------------------------------------------------------------------------
// Reads a table description (forward bits). Returns { probs, accLog, used } where used is the number of bytes read.
function readFseHeader(buf, pos, end, maxSymbol, maxLog) {
  const nbits = (end - pos) * 8
  let bit = 0
  const get = (n) => {
    if (bit + n > nbits) throw bad()
    const v = bitsAt(buf, pos * 8 + bit, n)
    bit += n
    return v
  }
  const accLog = get(4) + 5
  if (accLog > maxLog) throw bad()
  let remaining = (1 << accLog) + 1
  let threshold = 1 << accLog
  let nb = accLog + 1
  const probs = []
  let prevZero = false
  while (remaining > 1 && probs.length <= maxSymbol) {
    if (prevZero) {
      let run
      do {
        run = get(2)
        for (let i = 0; i < run; i++) probs.push(0)
        if (probs.length > maxSymbol + 1) throw bad()
      } while (run === 3)
      prevZero = false
      continue
    }
    const max = 2 * threshold - 1 - remaining
    let count
    const low = bitsAt(buf, pos * 8 + bit, nb - 1)
    if (bit + nb - 1 > nbits) throw bad()
    if (low < max) {
      count = low
      bit += nb - 1
    } else {
      count = get(nb) & (2 * threshold - 1)
      if (count >= threshold) count -= max
    }
    count--
    remaining -= Math.abs(count)
    probs.push(count)
    prevZero = count === 0
    while (remaining < threshold && threshold > 1) {
      nb--
      threshold >>= 1
    }
  }
  if (remaining !== 1) throw bad()
  if (probs.length > maxSymbol + 1) throw bad()
  return { probs, accLog, used: (bit + 7) >> 3 }
}

// Builds the decoding table: arrays sym, nbBits and base (the state is base + the bits read).
function buildFse(probs, accLog) {
  const size = 1 << accLog
  const sym = new Uint8Array(size)
  const nbBits = new Uint8Array(size)
  const base = new Uint16Array(size)
  const next = new Uint16Array(probs.length)
  let high = size - 1
  let total = 0
  for (let s = 0; s < probs.length; s++) {
    const p = probs[s]
    if (p === -1) {
      sym[high--] = s
      next[s] = 1
      total += 1
    } else {
      next[s] = p
      total += p
    }
  }
  if (total !== size) throw bad()
  const step = (size >> 1) + (size >> 3) + 3
  const mask = size - 1
  let pos = 0
  for (let s = 0; s < probs.length; s++) {
    for (let i = 0; i < probs[s]; i++) {
      sym[pos] = s
      do pos = (pos + step) & mask
      while (pos > high)
    }
  }
  if (pos !== 0) throw bad()
  for (let i = 0; i < size; i++) {
    const s = sym[i]
    const ns = next[s]++
    const nb = accLog - (31 - Math.clz32(ns))
    nbBits[i] = nb
    base[i] = (ns << nb) - size
  }
  return { sym, nbBits, base, accLog }
}

// ---- Huffman ------------------------------------------------------------------------------------------------------------------------
function buildHuff(weights) {
  let sum = 0
  for (const w of weights) if (w > 0) sum += 2 ** (w - 1)
  if (sum === 0) throw bad()
  const maxBits = 32 - Math.clz32(sum) // the first power of two above the sum
  if (maxBits > 11) throw bad()
  const rest = 2 ** maxBits - sum
  if (rest <= 0 || (rest & (rest - 1)) !== 0) throw bad() // the last weight is implied and must fill the table exactly
  const last = 32 - Math.clz32(rest) // log2(rest) + 1
  const all = weights.concat([last])
  const size = 1 << maxBits
  const symbol = new Uint8Array(size)
  const len = new Uint8Array(size)
  let pos = 0
  for (let w = 1; w <= maxBits; w++) {
    const cells = 1 << (w - 1)
    for (let s = 0; s < all.length; s++) {
      if (all[s] !== w) continue
      if (pos + cells > size) throw bad()
      symbol.fill(s, pos, pos + cells)
      len.fill(maxBits + 1 - w, pos, pos + cells)
      pos += cells
    }
  }
  if (pos !== size) throw bad()
  return { symbol, len, maxBits }
}

// Reads the weights of a Huffman table at buf[pos]; returns { table, used }.
function readHuffTable(buf, pos, end) {
  if (pos >= end) throw bad()
  const h = buf[pos++]
  let weights
  let used
  if (h >= 128) {
    const n = h - 127
    used = 1 + ((n + 1) >> 1)
    if (pos + ((n + 1) >> 1) > end) throw bad()
    weights = []
    for (let i = 0; i < n; i++) {
      const b = buf[pos + (i >> 1)]
      weights.push(i & 1 ? b & 15 : b >> 4)
    }
  } else {
    if (h === 0 || pos + h > end) throw bad()
    used = 1 + h
    const hd = readFseHeader(buf, pos, pos + h, 255, 6)
    const fse = buildFse(hd.probs, hd.accLog)
    const bs = new BackBits(buf, pos + hd.used, pos + h)
    let s1 = bs.read(fse.accLog)
    let s2 = bs.read(fse.accLog)
    weights = []
    for (;;) {
      if (weights.length > 255) throw bad()
      weights.push(fse.sym[s1])
      s1 = fse.base[s1] + bs.read(fse.nbBits[s1])
      if (bs.over) {
        weights.push(fse.sym[s2])
        break
      }
      weights.push(fse.sym[s2])
      s2 = fse.base[s2] + bs.read(fse.nbBits[s2])
      if (bs.over) {
        weights.push(fse.sym[s1])
        break
      }
    }
  }
  if (weights.length > 255) throw bad()
  for (const w of weights) if (w > 11) throw bad()
  return { table: buildHuff(weights), used }
}

function huffStream(table, buf, start, end, out, o, count) {
  if (count === 0) return
  const bs = new BackBits(buf, start, end)
  const { symbol, len, maxBits } = table
  for (let i = 0; i < count; i++) {
    const idx = bs.peek(maxBits)
    out[o + i] = symbol[idx]
    bs.remaining -= len[idx]
  }
  if (bs.remaining !== 0) throw bad() // the codes must use exactly the bits of the stream
}

// ---- blocks -------------------------------------------------------------------------------------------------------------------------
function readLiterals(buf, pos, end, st) {
  if (pos >= end) throw bad()
  const b0 = buf[pos]
  const type = b0 & 3
  const sf = (b0 >> 2) & 3
  if (type <= 1) {
    let size
    let hdr
    if (sf === 0 || sf === 2) {
      size = b0 >> 3
      hdr = 1
    } else if (sf === 1) {
      if (pos + 2 > end) throw bad()
      size = (b0 >> 4) + (buf[pos + 1] << 4)
      hdr = 2
    } else {
      if (pos + 3 > end) throw bad()
      size = (b0 >> 4) + (buf[pos + 1] << 4) + (buf[pos + 2] << 12)
      hdr = 3
    }
    pos += hdr
    if (type === 0) {
      if (pos + size > end) throw bad()
      return { lit: buf.subarray(pos, pos + size), pos: pos + size }
    }
    if (pos + 1 > end) throw bad()
    return { lit: new Uint8Array(size).fill(buf[pos]), pos: pos + 1 }
  }
  let hdr
  let regen
  let comp
  let streams = 4
  if (pos + 3 > end) throw bad()
  const v = buf[pos] + (buf[pos + 1] << 8) + (buf[pos + 2] << 16)
  if (sf <= 1) {
    hdr = 3
    regen = (v >> 4) & 1023
    comp = (v >> 14) & 1023
    if (sf === 0) streams = 1
  } else if (sf === 2) {
    if (pos + 4 > end) throw bad()
    hdr = 4
    const w = v + buf[pos + 3] * 2 ** 24
    regen = Math.floor(w / 16) & 16383
    comp = Math.floor(w / 2 ** 18) & 16383
  } else {
    if (pos + 5 > end) throw bad()
    hdr = 5
    const w = v + buf[pos + 3] * 2 ** 24 + buf[pos + 4] * 2 ** 32
    regen = Math.floor(w / 16) & 262143
    comp = Math.floor(w / 2 ** 22) & 262143
  }
  pos += hdr
  if (pos + comp > end) throw bad()
  const stop = pos + comp
  let p = pos
  if (type === 2) {
    const r = readHuffTable(buf, p, stop)
    st.huff = r.table
    p += r.used
  } else if (!st.huff) throw bad() // a "treeless" block needs a table from an earlier block
  const out = new Uint8Array(regen)
  if (streams === 1) {
    huffStream(st.huff, buf, p, stop, out, 0, regen)
  } else {
    if (p + 6 > stop) throw bad()
    const s1 = buf[p] + (buf[p + 1] << 8)
    const s2 = buf[p + 2] + (buf[p + 3] << 8)
    const s3 = buf[p + 4] + (buf[p + 5] << 8)
    p += 6
    const s4 = stop - p - s1 - s2 - s3
    if (s4 <= 0) throw bad()
    const q = (regen + 3) >> 2
    if (regen < 4 && regen > 0) throw bad()
    huffStream(st.huff, buf, p, p + s1, out, 0, q)
    huffStream(st.huff, buf, p + s1, p + s1 + s2, out, q, q)
    huffStream(st.huff, buf, p + s1 + s2, p + s1 + s2 + s3, out, 2 * q, q)
    huffStream(st.huff, buf, p + s1 + s2 + s3, stop, out, 3 * q, regen - 3 * q)
  }
  return { lit: out, pos: stop }
}

// One table of the sequences section according to its mode; returns the table and the new position.
function readSeqTable(mode, buf, pos, end, defaults, maxSymbol, maxLog, prev) {
  if (mode === 0) return { table: buildFse(defaults.probs, defaults.log), pos }
  if (mode === 1) {
    if (pos >= end) throw bad()
    const s = buf[pos]
    if (s > maxSymbol) throw bad()
    return { table: { sym: new Uint8Array([s]), nbBits: new Uint8Array([0]), base: new Uint16Array([0]), accLog: 0 }, pos: pos + 1 }
  }
  if (mode === 3) {
    if (!prev) throw bad()
    return { table: prev, pos }
  }
  const hd = readFseHeader(buf, pos, end, maxSymbol, maxLog)
  return { table: buildFse(hd.probs, hd.accLog), pos: pos + hd.used }
}

class Out {
  constructor(max, hint) {
    this.max = max
    this.buf = new Uint8Array(Math.min(Math.max(hint, 1024), 1 << 26))
    this.n = 0
  }
  need(extra) {
    const want = this.n + extra
    if (want > this.max) throw new ZstdError('zstd_too_large')
    if (want <= this.buf.length) return
    let cap = this.buf.length
    while (cap < want) cap *= 2
    const nb = new Uint8Array(Math.min(cap, Math.max(this.max, want)))
    nb.set(this.buf.subarray(0, this.n))
    this.buf = nb
  }
}

function decodeBlock(buf, pos, end, st, out, blockMax) {
  const lits = readLiterals(buf, pos, end, st)
  pos = lits.pos
  const lit = lits.lit
  if (pos >= end) throw bad()
  let nSeq = buf[pos++]
  if (nSeq >= 128) {
    if (nSeq === 255) {
      if (pos + 2 > end) throw bad()
      nSeq = buf[pos] + (buf[pos + 1] << 8) + 0x7f00
      pos += 2
    } else {
      if (pos >= end) throw bad()
      nSeq = ((nSeq - 128) << 8) + buf[pos++]
    }
  }
  const start = out.n
  if (nSeq === 0) {
    out.need(lit.length)
    out.buf.set(lit, out.n)
    out.n += lit.length
    return
  }
  if (pos >= end) throw bad()
  const modes = buf[pos++]
  if (modes & 3) throw bad()
  const ll = readSeqTable(modes >> 6, buf, pos, end, { probs: LL_DEFAULT, log: 6 }, 35, 9, st.ll)
  const of = readSeqTable((modes >> 4) & 3, buf, ll.pos, end, { probs: OF_DEFAULT, log: 5 }, 31, 8, st.of)
  const ml = readSeqTable((modes >> 2) & 3, buf, of.pos, end, { probs: ML_DEFAULT, log: 6 }, 52, 9, st.ml)
  st.ll = ll.table
  st.of = of.table
  st.ml = ml.table
  const bs = new BackBits(buf, ml.pos, end)
  let sLL = bs.read(st.ll.accLog)
  let sOF = bs.read(st.of.accLog)
  let sML = bs.read(st.ml.accLog)
  let lp = 0
  for (let i = 0; i < nSeq; i++) {
    const ofCode = st.of.sym[sOF]
    const mlCode = st.ml.sym[sML]
    const llCode = st.ll.sym[sLL]
    if (llCode > 35 || mlCode > 52) throw bad()
    const ofValue = 2 ** ofCode + bs.read(ofCode)
    const matchLen = ML_BASE[mlCode] + bs.read(ML_BITS[mlCode])
    const litLen = LL_BASE[llCode] + bs.read(LL_BITS[llCode])
    let offset
    if (ofValue > 3) {
      offset = ofValue - 3
      st.rep[2] = st.rep[1]
      st.rep[1] = st.rep[0]
      st.rep[0] = offset
    } else {
      const k = litLen === 0 ? ofValue : ofValue - 1 // 0, 1, 2: that repeat offset; 3: the first one minus one
      offset = k === 3 ? st.rep[0] - 1 : st.rep[k]
      if (offset <= 0) throw bad()
      if (k === 1) {
        st.rep[1] = st.rep[0]
        st.rep[0] = offset
      } else if (k >= 2) {
        st.rep[2] = st.rep[1]
        st.rep[1] = st.rep[0]
        st.rep[0] = offset
      }
    }
    if (bs.over) throw bad()
    if (lp + litLen > lit.length) throw bad()
    if (out.n - start + litLen + matchLen > blockMax) throw bad()
    out.need(litLen + matchLen)
    const o = out.buf
    if (litLen) {
      o.set(lit.subarray(lp, lp + litLen), out.n)
      out.n += litLen
      lp += litLen
    }
    if (offset > out.n) throw bad() // reaches before the start of the frame: needs a dictionary or the data is damaged
    let from = out.n - offset
    for (let k = 0; k < matchLen; k++) o[out.n++] = o[from++]
    if (i < nSeq - 1) {
      sLL = st.ll.base[sLL] + bs.read(st.ll.nbBits[sLL])
      sML = st.ml.base[sML] + bs.read(st.ml.nbBits[sML])
      sOF = st.of.base[sOF] + bs.read(st.of.nbBits[sOF])
    }
  }
  if (bs.over || bs.remaining !== 0) throw bad()
  const rest = lit.length - lp
  out.need(rest)
  out.buf.set(lit.subarray(lp), out.n)
  out.n += rest
}

/** Decodes a zstd stream (one or more frames). Returns a Uint8Array. `maxBytes` bounds the unpacked size (default 2 GB, a decompression
 *  bomb guard). Throws ZstdError with code zstd_corrupt, zstd_truncated, zstd_dictionary or zstd_too_large. */
export function zstdDecompress(src, { maxBytes = 2 ** 31 - 1 } = {}) {
  const parts = []
  let pos = 0
  let total = 0
  const n = src.length
  if (n < 4) throw new ZstdError('zstd_truncated')
  while (pos < n) {
    if (pos + 4 > n) throw new ZstdError('zstd_truncated')
    const magic = (src[pos] | (src[pos + 1] << 8) | (src[pos + 2] << 16) | (src[pos + 3] << 24)) >>> 0
    if (magic >= 0x184d2a50 && magic <= 0x184d2a5f) {
      if (pos + 8 > n) throw new ZstdError('zstd_truncated')
      const size = (src[pos + 4] | (src[pos + 5] << 8) | (src[pos + 6] << 16) | (src[pos + 7] << 24)) >>> 0
      if (pos + 8 + size > n) throw new ZstdError('zstd_truncated')
      pos += 8 + size
      continue
    }
    if (magic !== 0xfd2fb528) throw bad()
    pos += 4
    if (pos >= n) throw new ZstdError('zstd_truncated')
    const fd = src[pos++]
    const fcsFlag = fd >> 6
    const single = (fd >> 5) & 1
    if (fd & 8) throw bad()
    const checksum = (fd >> 2) & 1
    const dictFlag = fd & 3
    let windowSize = 0
    if (!single) {
      if (pos >= n) throw new ZstdError('zstd_truncated')
      const wd = src[pos++]
      const base = 2 ** (10 + (wd >> 3))
      windowSize = base + (base / 8) * (wd & 7)
    }
    const dictBytes = [0, 1, 2, 4][dictFlag]
    if (pos + dictBytes > n) throw new ZstdError('zstd_truncated')
    let dictId = 0
    for (let i = 0; i < dictBytes; i++) dictId += src[pos + i] * 2 ** (8 * i)
    pos += dictBytes
    if (dictId !== 0) throw new ZstdError('zstd_dictionary')
    const fcsBytes = fcsFlag === 0 ? (single ? 1 : 0) : 1 << fcsFlag
    if (pos + fcsBytes > n) throw new ZstdError('zstd_truncated')
    let fcs = -1
    if (fcsBytes) {
      fcs = 0
      for (let i = 0; i < fcsBytes; i++) fcs += src[pos + i] * 2 ** (8 * i)
      if (fcsBytes === 2) fcs += 256
      if (single) windowSize = fcs
    }
    pos += fcsBytes
    if (fcs > maxBytes - total) throw new ZstdError('zstd_too_large')
    const blockMax = Math.min(windowSize || 1 << 17, 1 << 17)
    const out = new Out(maxBytes - total, fcs >= 0 ? fcs : 1 << 16)
    const st = { huff: null, ll: null, of: null, ml: null, rep: [1, 4, 8] }
    for (;;) {
      if (pos + 3 > n) throw new ZstdError('zstd_truncated')
      const h = src[pos] | (src[pos + 1] << 8) | (src[pos + 2] << 16)
      pos += 3
      const last = h & 1
      const type = (h >> 1) & 3
      const size = h >> 3
      if (type === 3) throw bad()
      if (type === 0) {
        if (pos + size > n) throw new ZstdError('zstd_truncated')
        out.need(size)
        out.buf.set(src.subarray(pos, pos + size), out.n)
        out.n += size
        pos += size
      } else if (type === 1) {
        if (pos + 1 > n) throw new ZstdError('zstd_truncated')
        out.need(size)
        out.buf.fill(src[pos], out.n, out.n + size)
        out.n += size
        pos += 1
      } else {
        if (size > 1 << 17) throw bad()
        if (pos + size > n) throw new ZstdError('zstd_truncated')
        decodeBlock(src, pos, pos + size, st, out, 1 << 17)
        pos += size
      }
      if (last) break
    }
    if (checksum) {
      if (pos + 4 > n) throw new ZstdError('zstd_truncated')
      pos += 4
    }
    if (fcs >= 0 && fcs !== out.n) throw bad()
    total += out.n
    parts.push(out.buf.subarray(0, out.n))
  }
  if (parts.length === 1) return parts[0]
  const all = new Uint8Array(total)
  let o = 0
  for (const p of parts) {
    all.set(p, o)
    o += p.length
  }
  return all
}
