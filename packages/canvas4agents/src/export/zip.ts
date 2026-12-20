// A store-only ZIP writer (no compression): the files it packs (PNG, PDF) are compressed already,
// so deflating them again would cost time for a few percent. No ZIP64: up to 65,535 files and
// 4 GB, far above an export.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

/** CRC-32 (the ZIP and PNG one) of `bytes`, continuing from `crc` when given. */
export function crc32(bytes: Uint8Array, crc = 0): number {
  let c = (crc ^ 0xffffffff) >>> 0
  for (let index = 0; index < bytes.length; index++) {
    c = (CRC_TABLE[(c ^ (bytes[index] as number)) & 0xff] as number) ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

export type ZipEntry = {
  /** Path inside the archive, with `/` between folders. */
  name: string
  data: Uint8Array
  /** Modification time. Default: now. */
  date?: Date
}

const MAX_ENTRIES = 0xffff
const MAX_SIZE = 0xffffffff

/** MS-DOS time and date, as ZIP stores them (2-second precision, from 1980). */
function dosTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()))
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

/** A ZIP archive of the entries, stored as they are. Names are UTF-8 (general purpose bit 11). */
export function createZip(entries: readonly ZipEntry[]): Uint8Array {
  if (entries.length > MAX_ENTRIES) throw new Error(`A ZIP holds at most ${MAX_ENTRIES} files.`)
  const encoder = new TextEncoder()
  const seen = new Set<string>()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const entry of entries) {
    const name = entry.name.replace(/^\/+/, '')
    if (!name || seen.has(name)) throw new Error(`Duplicate or empty name in the ZIP: "${name}".`)
    seen.add(name)
    if (entry.data.length > MAX_SIZE) throw new Error(`"${name}" is too large for a ZIP.`)
    const nameBytes = encoder.encode(name)
    const crc = crc32(entry.data)
    const { time, date } = dosTime(entry.date ?? new Date())
    const local = new Uint8Array(30 + nameBytes.length)
    const view = new DataView(local.buffer)
    view.setUint32(0, 0x04034b50, true)
    view.setUint16(4, 20, true) // version needed: 2.0
    view.setUint16(6, 0x0800, true) // UTF-8 names
    view.setUint16(8, 0, true) // stored
    view.setUint16(10, time, true)
    view.setUint16(12, date, true)
    view.setUint32(14, crc, true)
    view.setUint32(18, entry.data.length, true)
    view.setUint32(22, entry.data.length, true)
    view.setUint16(26, nameBytes.length, true)
    view.setUint16(28, 0, true)
    local.set(nameBytes, 30)

    const record = new Uint8Array(46 + nameBytes.length)
    const recordView = new DataView(record.buffer)
    recordView.setUint32(0, 0x02014b50, true)
    recordView.setUint16(4, 20, true) // made by: 2.0, MS-DOS attributes
    recordView.setUint16(6, 20, true)
    recordView.setUint16(8, 0x0800, true)
    recordView.setUint16(10, 0, true)
    recordView.setUint16(12, time, true)
    recordView.setUint16(14, date, true)
    recordView.setUint32(16, crc, true)
    recordView.setUint32(20, entry.data.length, true)
    recordView.setUint32(24, entry.data.length, true)
    recordView.setUint16(28, nameBytes.length, true)
    // extra, comment, disk, internal and external attributes stay 0
    recordView.setUint32(42, offset, true)
    record.set(nameBytes, 46)

    parts.push(local, entry.data)
    central.push(record)
    offset += local.length + entry.data.length
    if (offset > MAX_SIZE) throw new Error('The ZIP would be over 4 GB.')
  }
  const centralSize = central.reduce((sum, record) => sum + record.length, 0)
  const end = new Uint8Array(22)
  const endView = new DataView(end.buffer)
  endView.setUint32(0, 0x06054b50, true)
  endView.setUint16(8, entries.length, true)
  endView.setUint16(10, entries.length, true)
  endView.setUint32(12, centralSize, true)
  endView.setUint32(16, offset, true)
  const out = new Uint8Array(offset + centralSize + end.length)
  let at = 0
  for (const part of [...parts, ...central, end]) {
    out.set(part, at)
    at += part.length
  }
  return out
}
