// @vitest-environment node
/// <reference types="node" />
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createStillFiles } from './still-files.js'

// A cache nobody looks at: if it did not clean itself it would fill the disk, and a file cut short
// would show half a page for good.
let folder: string
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'c4a-stills-'))
})
afterEach(() => rm(folder, { recursive: true, force: true }))

const image = (size: number) => {
  const data = new Uint8Array(size)
  data.set(Buffer.from('RIFF0000WEBP'))
  return { data, pageHeight: 900, height: 900 }
}
const key = (char: string) => char.repeat(64)

it('drops the images not seen for longest past the limit, and any not seen for a month', async () => {
  const files = createStillFiles({ folder, totalLimit: 2500 })
  for (const [index, char] of ['a', 'b', 'c'].entries()) {
    expect(await files.save(key(char), image(1000))).toBe(true)
    const time = Date.now() / 1000 - (char === 'c' ? 40 * 86_400 : 7200 * (index + 1))
    await utimes(path.join(folder, `${key(char)}.still`), time, time)
  }
  // Seen again: it outlives the other.
  expect(await files.read(key('b'))).toMatchObject({ type: 'image/webp', height: 900 })
  await files.save(key('d'), image(1000))
  await files.prune()
  expect((await readdir(folder)).map((name) => name[0]).sort()).toEqual(['b', 'd'])
})

it('a damaged file is not an image', async () => {
  const files = createStillFiles({ folder })
  await files.save(key('a'), image(1000))
  await writeFile(
    path.join(folder, `${key('a')}.still`),
    '{"pageHeight":900,"height":900,"size":1000}\nRIFF0000WEBP',
  )
  expect(await files.read(key('a'))).toBeUndefined()
  expect(await files.save('../escape', image(20))).toBe(false)
})
