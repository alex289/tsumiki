import type { ImageType } from './files.ts'

type Bytes = Uint8Array<ArrayBuffer>
type Image = { type: ImageType; width: number; height: number; data: Bytes }

const latin1 = (data: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...data.subarray(at, at + length))
const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength)
const bytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0))
function join(parts: Uint8Array[]): Bytes {
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0))
  let at = 0
  for (const part of parts) {
    result.set(part, at)
    at += part.length
  }
  return result
}
function slice(data: Uint8Array, from: number, to: number) {
  if (to > data.length) throw new RangeError('Incomplete image.')
  return data.subarray(from, to)
}

// Real images have far fewer blocks. Millions of tiny ones would only keep the server busy.
function blockLimit() {
  let blocks = 0
  return () => {
    if (++blocks > 50_000) throw new Error('Too many blocks.')
  }
}

// Cameras store photos unrotated. The orientation is the only part of the Exif data worth keeping.
function orientation(tiff: Uint8Array) {
  try {
    const little = latin1(tiff, 0, 2) === 'II'
    const read = view(tiff)
    const start = read.getUint32(4, little)
    for (let i = 0; i < read.getUint16(start, little); i++) {
      const entry = start + 2 + i * 12
      if (read.getUint16(entry, little) !== 0x0112) continue
      const value = read.getUint16(entry + 8, little)
      return value <= 8 ? value : 1
    }
  } catch {
    // Damaged Exif data has no orientation.
  }
  return 1
}
const exif = (value: number) =>
  bytes(
    'MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0' + String.fromCharCode(value) + '\0'.repeat(6),
  )

// Returns what a browser needs of a JPEG segment. Decoders disagree about unknown ones, so these
// could hide a second picture size.
function jpegSegment(marker: number, segment: Uint8Array) {
  const starts = (text: string) => latin1(segment, 4, text.length) === text
  if (marker === 0xe0) {
    if (!starts('JFIF\0') || segment.length < 18) return
    const jfif = shorten(segment, 18)
    // Announces no preview. An old one can show more than the picture itself.
    jfif.set([0, 0], 16)
    return jfif
  }
  if (marker === 0xe2) return starts('ICC_PROFILE\0') ? segment : undefined
  // Tells which color model the picture uses.
  if (marker === 0xee)
    return starts('Adobe') && segment.length >= 16 ? shorten(segment, 16) : undefined
  if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) return
  // Tables, restart intervals and the start of a scan.
  if (isFrame(marker) || [0xc4, 0xcc, 0xda, 0xdb, 0xdd].includes(marker)) return segment
  throw new Error('Unknown marker.')
}
function shorten(segment: Uint8Array, length: number) {
  const result = segment.slice(0, length)
  result.set([0, length - 2], 2)
  return result
}
const isFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)

function jpeg(data: Uint8Array): Image {
  const read = view(data)
  const parts = [slice(data, 0, 2)]
  let width = 0
  let height = 0
  let turned = 1
  let scans = 0
  let at = 2
  const count = blockLimit()
  for (;;) {
    count()
    // A photo that was cut off is still shown, as long as it has a picture.
    if (at >= data.length && scans) break
    // Decoders skip everything that is not a marker, so this has to find the same ones.
    at = data.indexOf(0xff, at)
    if (at < 0) {
      if (scans) break
      throw new Error('Missing marker.')
    }
    const marker = read.getUint8(at + 1)
    if (marker === 0xff) {
      at++
      continue
    }
    if (marker === 0) {
      at += 2
      continue
    }
    if (marker === 0xd9) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2
      continue
    }
    const end = at + 2 + read.getUint16(at + 2)
    const segment = slice(data, at, end)
    if (isFrame(marker)) {
      if (width) throw new Error('Two pictures.')
      height = read.getUint16(at + 5)
      width = read.getUint16(at + 7)
    }
    if (marker === 0xe1 && latin1(segment, 4, 6) === 'Exif\0\0')
      turned = orientation(segment.subarray(10))
    const kept = jpegSegment(marker, segment)
    if (kept) parts.push(kept)
    at = end
    if (marker !== 0xda) continue
    scans++
    // The compressed picture follows, up to the next real marker.
    const start = at
    for (;;) {
      const next = data.indexOf(0xff, at)
      if (next < 0 || next + 1 >= data.length) {
        at = data.length
        break
      }
      const code = data[next + 1]
      if (code !== 0 && code !== 0xff && !(code >= 0xd0 && code <= 0xd7)) {
        at = next
        break
      }
      at = code === 0xff ? next + 1 : next + 2
    }
    parts.push(data.subarray(start, at))
  }
  if (!scans) throw new Error('Missing picture.')
  if (turned > 1) parts.splice(1, 0, bytes('\xff\xe1\0\x22Exif\0\0'), exif(turned))
  // Phones append videos and further photos, with their own metadata, behind the end marker.
  parts.push(bytes('\xff\xd9'))
  return { type: 'image/jpeg', width, height, data: join(parts) }
}

function crc32(data: Uint8Array) {
  let crc = -1
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return ~crc >>> 0
}
function pngChunk(type: string, content: Uint8Array) {
  const chunk = join([new Uint8Array(4), bytes(type), content, new Uint8Array(4)])
  view(chunk).setUint32(0, content.length)
  view(chunk).setUint32(content.length + 8, crc32(chunk.subarray(4, content.length + 8)))
  return chunk
}
// Everything a browser needs to show the picture. Texts, times and private chunks are missing.
const pngChunks = new Set(
  (
    'IHDR PLTE IDAT IEND tRNS cHRM gAMA iCCP sBIT sRGB cICP mDCV cLLI bKGD pHYs ' + 'acTL fcTL fdAT'
  ).split(' '),
)
function png(data: Uint8Array): Image {
  const read = view(data)
  if (latin1(data, 12, 4) !== 'IHDR') throw new Error('Missing header.')
  const width = read.getUint32(16)
  const height = read.getUint32(20)
  const parts = [slice(data, 0, 8)]
  let turned = 1
  const count = blockLimit()
  for (let at = 8; ;) {
    count()
    const type = latin1(data, at + 4, 4)
    const end = at + 12 + read.getUint32(at)
    const chunk = slice(data, at, end)
    if (type === 'eXIf') turned = orientation(chunk.subarray(8))
    if (pngChunks.has(type)) parts.push(chunk)
    if (type === 'IEND') break
    at = end
  }
  // Behind the signature and the header.
  if (turned > 1) parts.splice(2, 0, pngChunk('eXIf', exif(turned)))
  return { type: 'image/png', width, height, data: join(parts) }
}

const webpChunks = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP'])
function webp(data: Uint8Array): Image {
  const read = view(data)
  const total = Math.min(data.length, 8 + read.getUint32(4, true))
  const parts: Uint8Array[] = []
  let header: Bytes | undefined
  let width = 0
  let height = 0
  let turned = 1
  const count = blockLimit()
  for (let at = 12; at + 8 <= total;) {
    count()
    const type = latin1(data, at, 4)
    const size = read.getUint32(at + 4, true)
    const content = slice(data, at + 8, at + 8 + size)
    const inner = view(content)
    if (type === 'VP8X') {
      header = new Uint8Array(slice(data, at, at + 8 + size))
      width = Math.max(width, 1 + (inner.getUint32(4, true) & 0xffffff))
      height = Math.max(height, 1 + (inner.getUint32(6, true) >>> 8))
    } else if (type === 'VP8 ') {
      width = Math.max(width, inner.getUint16(6, true) & 0x3fff)
      height = Math.max(height, inner.getUint16(8, true) & 0x3fff)
    } else if (type === 'VP8L') {
      const packed = inner.getUint32(1, true)
      width = Math.max(width, 1 + (packed & 0x3fff))
      height = Math.max(height, 1 + ((packed >>> 14) & 0x3fff))
    } else if (type === 'EXIF')
      turned = orientation(latin1(content, 0, 6) === 'Exif\0\0' ? content.subarray(6) : content)
    const next = at + 8 + size + (size % 2)
    if (type === 'VP8X') parts.push(header!)
    else if (webpChunks.has(type)) {
      parts.push(data.subarray(at, at + 8 + size))
      if (size % 2) parts.push(new Uint8Array(1))
    }
    at = next
  }
  if (header) {
    // These bits announce Exif and XMP data.
    header[8] &= ~0b1100
    if (turned > 1) {
      header[8] |= 0b1000
      parts.push(bytes('EXIF\x1a\0\0\0'), exif(turned))
    }
  }
  const result = join([bytes('RIFF\0\0\0\0WEBP'), ...parts])
  view(result).setUint32(4, result.length - 8, true)
  return { type: 'image/webp', width, height, data: result }
}

function gif(data: Uint8Array): Image {
  const read = view(data)
  let width = read.getUint16(6, true)
  let height = read.getUint16(8, true)
  const colors = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0)
  let at = 13 + colors(read.getUint8(10))
  const parts = [slice(data, 0, at)]
  let frames = 0
  function skipBlocks(from: number) {
    let end = from
    while (read.getUint8(end)) end += read.getUint8(end) + 1
    return end + 1
  }
  const count = blockLimit()
  for (;;) {
    count()
    // Some programs leave out the end marker.
    if (at >= data.length && frames) break
    const kind = read.getUint8(at)
    if (kind === 0x3b) break
    if (kind === 0x2c) {
      frames++
      // Browsers enlarge the picture when a frame does not fit.
      width = Math.max(width, read.getUint16(at + 1, true) + read.getUint16(at + 5, true))
      height = Math.max(height, read.getUint16(at + 3, true) + read.getUint16(at + 7, true))
      const end = skipBlocks(at + 11 + colors(read.getUint8(at + 9)))
      parts.push(slice(data, at, end))
      at = end
    } else if (kind === 0x21) {
      const label = read.getUint8(at + 1)
      const end = skipBlocks(at + 2)
      const loops = ['NETSCAPE2.0', 'ANIMEXTS1.0'].includes(latin1(data, at + 3, 11))
      if (label === 0xf9 || (label === 0xff && loops)) parts.push(slice(data, at, end))
      at = end
    } else if (frames) break
    else throw new Error('Unknown block.')
  }
  if (!frames) throw new Error('Missing picture.')
  return { type: 'image/gif', width, height, data: join([...parts, bytes(';')]) }
}

// The name and type of an upload can be wrong, so only the content decides. Returns a copy without
// metadata such as the place where a photo was taken, or nothing if this is not a supported image.
export function cleanImage(data: Uint8Array): Image | undefined {
  const starts = (text: string, at = 0) => latin1(data, at, text.length) === text
  const read = starts('\x89PNG\r\n\x1a\n')
    ? png
    : starts('\xff\xd8\xff')
      ? jpeg
      : starts('GIF87a') || starts('GIF89a')
        ? gif
        : starts('RIFF') && starts('WEBP', 8)
          ? webp
          : undefined
  try {
    const image = read?.(data)
    return image?.width && image.height ? image : undefined
  } catch {
    // The file is damaged or incomplete.
  }
}
