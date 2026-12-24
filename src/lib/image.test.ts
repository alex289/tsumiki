import { expect, test } from 'vitest'
import { cleanImage } from './image'
import { gif, jpeg, png, webp } from './image-fixtures'

const text = (value: string) => Uint8Array.from(value, (char) => char.charCodeAt(0))
const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]))
const holds = (data: Uint8Array | undefined, value: string) =>
  String.fromCharCode(...(data ?? [])).includes(value)

// Orientation 6 and a pointer to GPS data, in little-endian order.
const tiff = text(
  'II*\0\x08\0\0\0\x02\0' +
    '\x12\x01\x03\0\x01\0\0\0\x06\0\0\0' +
    '\x25\x88\x04\0\x01\0\0\0\x26\0\0\0' +
    '\0\0\0\0PLACE',
)
const segment = (marker: string, content: Uint8Array) =>
  join(text('\xff' + marker + '\0' + String.fromCharCode(content.length + 2)), content)
// The checksum is wrong, but nothing reads it.
const chunk = (type: string, content: Uint8Array) =>
  join(text('\0\0\0' + String.fromCharCode(content.length) + type), content, text('\0\0\0\0'))

test('images keep their type and size, and cleaning them twice changes nothing', () => {
  for (const [data, type] of [
    [png, 'image/png'],
    [jpeg, 'image/jpeg'],
    [webp, 'image/webp'],
  ] as const) {
    const image = cleanImage(data)!
    expect(image).toMatchObject({ type, width: 8, height: 4 })
    expect(cleanImage(image.data)).toEqual(image)
  }
  expect(cleanImage(gif)).toMatchObject({ type: 'image/gif', width: 1, height: 1 })
})

test('photos lose the place and all other metadata, but keep their orientation', () => {
  const photo = join(
    jpeg.subarray(0, 2),
    segment('\xe1', join(text('Exif\0\0'), tiff)),
    segment('\xe1', text('http://ns.adobe.com/xap/1.0/\0PLACE')),
    segment('\xe2', text('MPF\0PLACE')),
    segment('\xed', text('PLACE')),
    segment('\xfe', text('PLACE')),
    jpeg.subarray(2),
    // Phones append further photos and videos.
    text('PLACE'),
  )
  const { data } = cleanImage(photo)!
  expect(holds(data, 'PLACE')).toBe(false)
  expect(holds(data, 'Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06')).toBe(true)
  expect(holds(data, 'ICC_PROFILE')).toBe(true)
  expect(data.length).toBe(jpeg.length + 36)

  const drawing = join(
    png.subarray(0, 33),
    chunk('eXIf', tiff),
    chunk('tEXt', text('Comment\0PLACE')),
    png.subarray(33),
    text('PLACE'),
  )
  expect(holds(cleanImage(drawing)?.data, 'PLACE')).toBe(false)
  expect(holds(cleanImage(drawing)?.data, 'eXIfMM')).toBe(true)

  const picture = join(
    webp,
    text('EXIF' + String.fromCharCode(tiff.length) + '\0\0\0'),
    tiff,
    text('\0XMP \x05\0\0\0PLACE\0'),
  )
  new DataView(picture.buffer).setUint32(4, picture.length - 8, true)
  expect(holds(picture, 'PLACE')).toBe(true)
  expect(holds(cleanImage(picture)?.data, 'PLACE')).toBe(false)

  expect(holds(gif, 'SECRET')).toBe(true)
  expect(holds(cleanImage(gif)?.data, 'SECRET')).toBe(false)
  expect(holds(cleanImage(gif)?.data, 'NETSCAPE2.0')).toBe(true)
})

test('text, bare signatures and cut-off files are not images', () => {
  for (const value of [
    '',
    '<svg/>',
    'GIF89a',
    '\x89PNG\r\n\x1a\n',
    '\xff\xd8\xff',
    'RIFF\0\0\0\0WEBP',
  ])
    expect(cleanImage(text(value))).toBeUndefined()
  for (const data of [png, webp, gif]) expect(cleanImage(data.subarray(0, 60))).toBeUndefined()
})

test('damaged images never throw', () => {
  for (const data of [png, jpeg, webp, gif])
    for (let i = 0; i < data.length; i++) {
      expect(() => cleanImage(data.subarray(0, i))).not.toThrow()
      for (const value of [0, 0xff, data[i] ^ 0x80]) {
        const copy = data.slice()
        copy[i] = value
        cleanImage(copy)
      }
    }
})

test('a file full of empty blocks is refused quickly', () => {
  const blocks = new Uint8Array(10 * 1024 * 1024)
  blocks.set(text('RIFF\xff\xff\xff\x7fWEBP'))
  const start = performance.now()
  expect(cleanImage(blocks)).toBeUndefined()
  expect(cleanImage(blocks.fill(0xff).fill(0xd8, 1, 2))).toBeUndefined()
  expect(performance.now() - start).toBeLessThan(500)
})
