import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ToolImage } from '../../shared/core/agents'
import type { TranscriptItem } from '../../shared/core/transcript'
import { toolImageUrl } from '../../renderer/src/lib/artifacts'
import { serveSessionFile } from './files'

/** The images tools returned: what is kept, under which name, what is refused, what the window may ask for and what a deletion removes. */

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), isPackaged: false }, clipboard: {}, nativeImage: {} }))

const { SESSION_IMAGES_MAX, TOOL_IMAGE_MAX_BYTES, TOOL_IMAGE_MAX_PIXELS, ToolImages } = await import('./tool-images')

let dir: string
let images: InstanceType<typeof ToolImages>
const folder = () => join(dir, 's1', 'tool-images')
const kept = () => (existsSync(folder()) ? readdirSync(folder()) : [])

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'renshi-tool-images-'))
  images = new ToolImages(join(dir, 's1'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** A PNG's header with `width` telling images apart, padded to `bytes`. */
function png(width = 4, height = 3, bytes = 33): string {
  const data = Buffer.alloc(bytes)
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(data)
  data.writeUInt32BE(width, 16)
  data.writeUInt32BE(height, 20)
  return data.toString('base64')
}
const fileOf = (image: ToolImage) => ('file' in image ? image.file : '')

describe('keep', () => {
  it('writes each image once, named by its content and the type its bytes hold', () => {
    const [a, b, again] = images.keep([png(4), png(5), png(4)])
    expect(a).toEqual({ file: expect.stringMatching(/^[0-9a-f]{64}\.png$/), width: 4, height: 3 })
    expect(again).toEqual(a)
    expect(kept().sort()).toEqual([fileOf(a), fileOf(b)].sort())
    expect(readFileSync(join(folder(), fileOf(a))).toString('base64')).toBe(png(4))
    expect(images.keep([png(4)])).toEqual([a])
  })

  it('refuses what is not one of the four types, SVG included, and goes on with the rest', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')
    const [a, b, c] = images.keep([svg.toString('base64'), png(), 'not base64 at all'])
    expect(a).toEqual({ lost: 'unknown-type', bytes: svg.length })
    expect(b).toHaveProperty('file')
    expect(c).toHaveProperty('lost', 'unknown-type')
    expect(kept()).toHaveLength(1)
  })

  it('refuses one over its limits: bytes, and pixels however few its bytes', () => {
    expect(images.keep([png(4, 3, TOOL_IMAGE_MAX_BYTES + 1)])).toEqual([{ lost: 'too-large', bytes: TOOL_IMAGE_MAX_BYTES + 1 }])
    expect(images.keep([png(TOOL_IMAGE_MAX_PIXELS / 1000, 1001)])).toEqual([{ lost: 'too-many-pixels', bytes: 33 }])
    expect(images.keep([png(4, 3, TOOL_IMAGE_MAX_BYTES)])[0]).toHaveProperty('file')
  })

  it('stops at the session’s limit, all its chats together; an image it already has still shows', () => {
    const all = images.keep(Array.from({ length: SESSION_IMAGES_MAX + 1 }, (_, i) => png(i + 1)))
    expect(all.at(-2)).toHaveProperty('file')
    expect(all.at(-1)).toEqual({ lost: 'session-full', bytes: 33 })
    expect(kept()).toHaveLength(SESSION_IMAGES_MAX)
    expect(images.keep([png(1), png(9999)])).toEqual([all[0], { lost: 'session-full', bytes: 33 }])
  })

  it('says it could not save one, without failing the turn', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    mkdirSync(join(dir, 's1'))
    writeFileSync(folder(), 'a file where the folder goes')
    expect(images.keep([png()])).toEqual([{ lost: 'unsaved', bytes: 33 }])
    expect(JSON.stringify(error.mock.calls)).not.toContain(png())
    error.mockRestore()
  })
})

describe('served at renshi-artifact://tool', () => {
  async function get(url: string) {
    const response = await serveSessionFile(new Request(url), (sessionId, file) => {
      if (sessionId !== 's1') throw new Error('This session no longer exists.')
      return images.servedFile(file)
    })
    return { status: response.status, type: response.headers.get('content-type'), sniff: response.headers.get('x-content-type-options') }
  }
  const status = async (path: string) => (await get(`renshi-artifact://tool/s1/${path}`)).status

  it('gives a kept image at the address the window builds', async () => {
    const [image] = images.keep([png()])
    expect(await get(toolImageUrl('s1', fileOf(image)))).toEqual({ status: 200, type: 'image/png', sniff: 'nosniff' })
    expect((await get(toolImageUrl('s2', fileOf(image)))).status).toBe(404)
  })

  it('refuses every other name: a path out, an encoded one, an absolute one, another file of the folder', async () => {
    const name = fileOf(images.keep([png()])[0])
    mkdirSync(join(dir, 's1', 'chats'))
    writeFileSync(join(dir, 's1', 'chats', name), 'secret')
    writeFileSync(join(dir, name), 'secret')
    writeFileSync(join(folder(), 'other.png'), 'x')
    const hostile = [
      `..%2Fchats%2F${name}`,
      `..%2F..%2F${name}`,
      `..%5C..%5C${name}`,
      `%2e%2e%2fchats%2f${name}`,
      `%252e%252e%252f${name}`,
      `x/../../${name}`,
      `x/${name}`,
      encodeURIComponent(join(dir, name)),
      encodeURIComponent(join(folder(), name)),
      `${name}%00`,
      `${name}%0a`,
      `${name}.html`,
      'other.png',
      '..',
      '.'
    ]
    for (const path of hostile) expect(await status(path), path).toBeGreaterThanOrEqual(400)
    expect(await status('')).toBe(400)
    expect(await status('0'.repeat(64) + '.png')).toBe(404)
  })

  it('follows no link, the image’s or the folder’s', async () => {
    const name = `${'a'.repeat(64)}.png`
    const outside = join(dir, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, name), 'secret')
    mkdirSync(folder(), { recursive: true })
    symlinkSync(join(outside, name), join(folder(), name))
    expect(await status(name)).toBe(404)
    rmSync(folder(), { recursive: true })
    symlinkSync(outside, folder())
    expect(lstatSync(folder()).isSymbolicLink()).toBe(true)
    expect(await status(name)).toBe(404)
  })
})

describe('sweep', () => {
  it('removes the images no remaining row names, and nothing that is not an image it kept', () => {
    const [a, b] = images.keep([png(1), png(2)])
    writeFileSync(join(folder(), 'note.txt'), 'x')
    const row = (shown: ToolImage[]): TranscriptItem => ({ id: 't', kind: 'tool', name: 'mcp__x__y', input: {}, status: 'done', images: shown, ts: 0 })
    images.sweep([[{ id: 'u', kind: 'user', text: 'Hi', ts: 0 }], [row([{ lost: 'too-large', bytes: 9 }, b])]])
    expect(kept().sort()).toEqual([fileOf(b), 'note.txt'].sort())
    images.sweep([])
    expect(kept()).toEqual(['note.txt'])
    expect(a).not.toEqual(b)
  })

  it('has nothing to do in a session without images', () => {
    expect(() => images.sweep([[]])).not.toThrow()
  })
})
