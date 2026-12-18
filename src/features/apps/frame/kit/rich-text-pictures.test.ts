import { describe, expect, it, vi } from 'vitest'
import type { GivenMedia } from '@/editor'
import { givenPictures, pictureMedia, pictureRefusal, refusedWords, sizeWords, toBase64, withoutWebPictures, type GivenData } from './rich-text-pictures'

const MB = 1024 * 1024

const file = (name: string, type: string, bytes: number[] = [1, 2, 3]) => new File([new Uint8Array(bytes)], name, { type })
const data = (files: File[], html = '', more: Record<string, string> = {}): GivenData => ({
  files,
  types: [...(files.length ? ['Files'] : []), ...(html ? ['text/html'] : []), ...Object.keys(more)],
  getData: (type: string) => (type === 'text/html' ? html : (more[type] ?? ''))
})

describe('pictureRefusal', () => {
  it('takes PNG, JPEG, GIF and WebP up to 10 MB by default', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/gif', 'image/webp']) expect(pictureRefusal({ type, size: 10 * MB })).toBeNull()
    expect(pictureRefusal({ type: 'image/svg+xml', size: 10 })).toBe('Only PNG, JPEG, GIF and WebP pictures.')
    expect(pictureRefusal({ type: 'image/png', size: 10 * MB + 1 })).toBe('This picture is larger than 10 MB.')
  })

  it("follows the app's types and size", () => {
    expect(pictureRefusal({ type: 'image/png', size: 1 }, ['image/jpeg'])).toBe('Only JPEG pictures.')
    expect(pictureRefusal({ type: 'image/avif', size: 1 }, ['image/png', 'image/avif'])).toBeNull()
    expect(pictureRefusal({ type: 'image/png', size: 3 * MB }, undefined, 2.5 * MB)).toBe('This picture is larger than 2.5 MB.')
  })

  it('says sizes in MB, or KB below one', () => {
    expect(sizeWords(25 * MB)).toBe('25 MB')
    expect(sizeWords(500 * 1024)).toBe('500 KB')
  })
})

describe('refusedWords', () => {
  it('says one reason as it is, several with their number and each reason once', () => {
    expect(refusedWords(['This picture is larger than 10 MB.'])).toBe('This picture is larger than 10 MB.')
    expect(refusedWords(['A.', 'A.', 'B.'])).toBe('3 pictures were not added. A. B.')
  })
})

describe('toBase64', () => {
  it('writes the bytes, also past one slice', () => {
    expect(toBase64(new Uint8Array([104, 105]))).toBe('aGk=')
    const big = new Uint8Array(100_000).map((_, i) => i % 256)
    expect(atob(toBase64(big))).toBe(String.fromCharCode(...big))
  })
})

describe('givenPictures', () => {
  it('takes picture files pasted or dropped, and a browser\'s "Copy image"', () => {
    const png = file('image.png', 'image/png')
    expect(givenPictures(data([png]))).toEqual([png])
    expect(givenPictures(data([png], '<meta charset="utf-8"><img src="https://example.com/a.png">'))).toEqual([png])
  })

  it('leaves text, other files, rich text and a piece of a document alone', () => {
    expect(givenPictures(data([]))).toBeNull()
    expect(givenPictures(data([file('a.png', 'image/png'), file('a.pdf', 'application/pdf')]))).toBeNull()
    expect(givenPictures(data([file('image.png', 'image/png')], '<table><tr><td>Sales</td></tr></table>'))).toBeNull()
    expect(givenPictures(data([file('image.png', 'image/png')], '<img data-pm-slice="0 0 []" src="cid:a">'))).toBeNull()
  })

  it('takes pictures of other types too, to refuse them in words', () => {
    expect(givenPictures(data([file('a.svg', 'image/svg+xml')]))).toHaveLength(1)
  })
})

describe('pictureMedia', () => {
  const setup = (add = vi.fn(async () => ({ src: 'cid:1' })), options: { accept?: string[]; maxBytes?: number } = {}) => {
    const tell = vi.fn()
    const shown = vi.fn(async () => 'blob:1')
    const made = pictureMedia({ add, ...options }, { shown, tell })
    return { ...made, add, tell, shown }
  }

  it('checks each file, tells the refused ones at once and reads the others', async () => {
    const { given, tell } = setup(undefined, { maxBytes: 2 })
    const taken = await given([file('Shot.png', 'image/png', [1]), file('big.png', 'image/png', [1, 2, 3]), file('a.svg', 'image/svg+xml')])
    expect(taken.map((g) => [g.name, g.alt])).toEqual([['Shot.png', 'Shot']])
    expect(tell).toHaveBeenCalledWith('2 pictures were not added. This picture is larger than 1 KB. Only PNG, JPEG, GIF and WebP pictures.', 'refused')
  })

  it('hands a picture to the app in base64 and waits until it shows before the editor puts it in', async () => {
    const { given, media, add, shown } = setup()
    const [picture] = await given([file('image.png', 'image/png', [104, 105])])
    expect(picture.alt).toBe('')
    expect(await media.add(picture.media)).toEqual({ src: 'cid:1' })
    expect(add).toHaveBeenCalledWith({ name: 'image.png', type: 'image/png', data: 'aGk=' })
    expect(shown).toHaveBeenCalledWith('cid:1')
  })

  it("rejects with the app's words, or when it gives no address", async () => {
    const { given, media } = setup(vi.fn(async () => Promise.reject(new Error('Pictures are limited to 25 MB in all.'))))
    const [picture]: GivenMedia[] = await given([file('a.png', 'image/png')])
    await expect(media.add(picture.media)).rejects.toThrow('Pictures are limited to 25 MB in all.')
    const none = setup(vi.fn(async () => ({ src: '' })))
    const [other] = await none.given([file('a.png', 'image/png')])
    await expect(none.media.add(other.media)).rejects.toThrow('The picture could not be added.')
  })

  it('reads a paste of pictures, and nothing else', async () => {
    const { media } = setup()
    expect(media.read(data([], '<p>Hi</p>') as DataTransfer, 'paste')).toBeNull()
    expect(await media.read(data([file('a.gif', 'image/gif')]) as DataTransfer, 'drop')).toHaveLength(1)
  })

  it('says how many pictures a paste could not bring', () => {
    const { media, tell } = setup()
    media.onBrought({ web: [], lost: 2 })
    expect(tell).toHaveBeenCalledWith('2 pictures could not be pasted. Copy each one by itself to add it.', 'note')
    media.onRefused(['Only PNG, JPEG, GIF and WebP pictures.'])
    expect(tell).toHaveBeenLastCalledWith('Only PNG, JPEG, GIF and WebP pictures.', 'refused')
  })
})

describe('withoutWebPictures', () => {
  it('leaves out the pictures of the web, and counts them', () => {
    const html = '<p>Look <img src="https://example.com/a.png" alt="a"> and <img src=//cdn.example.com/b.gif></p><picture><source srcset="https://x/c.webp"><img src="c.png"></picture><img src="cid:kept">'
    expect(withoutWebPictures(html)).toEqual({ html: '<p>Look  and </p><img src="cid:kept">', left: 3 })
  })

  it('keeps those of a piece of a document', () => {
    const html = '<p data-pm-slice="1 1 []"><img src="https://example.com/a.png"></p>'
    expect(withoutWebPictures(html)).toEqual({ html, left: 0 })
  })
})
