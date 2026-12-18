import { describe, expect, it, vi } from 'vitest'
import type { GivenMedia } from '@/editor'
import { NEEDS_PRESS } from '../../shared/frame'
import { pressGrant } from '../press-grant'
import { DROP_NOT_TAKEN, givenPictures, PICTURE_NOT_ADDED, pictureMedia, pictureRefusal, refusedWords, sizeWords, toBase64, withoutWebPictures, type GivenData } from './rich-text-pictures'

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
    expect(givenPictures(data([png]), 'paste')).toEqual([png])
    expect(givenPictures(data([png]), 'drop')).toEqual([png])
    expect(givenPictures(data([png], '<meta charset="utf-8"><img src="https://example.com/a.png">'), 'paste')).toEqual([png])
  })

  it('leaves text, other files, rich text and a piece of a document alone', () => {
    for (const way of ['paste', 'drop'] as const) {
      expect(givenPictures(data([]), way)).toBeNull()
      expect(givenPictures(data([file('a.png', 'image/png'), file('a.pdf', 'application/pdf')]), way)).toBeNull()
      expect(givenPictures(data([file('image.png', 'image/png')], '<table><tr><td>Sales</td></tr></table>'), way)).toBeNull()
      expect(givenPictures(data([file('image.png', 'image/png')], '<img data-pm-slice="0 0 []" src="cid:a">'), way)).toBeNull()
    }
  })

  it('takes a paste of pictures of other types too, to refuse them in words: nothing else would take them', () => {
    expect(givenPictures(data([file('a.svg', 'image/svg+xml')]), 'paste')).toHaveLength(1)
    expect(givenPictures(data([file('a.png', 'image/png'), file('b.heic', 'image/heic')]), 'paste')).toHaveLength(2)
  })

  it('leaves a drop with a file of another type, a picture too, to the page (its attachments): a drop cannot be split', () => {
    expect(givenPictures(data([file('a.heic', 'image/heic')]), 'drop')).toBeNull()
    expect(givenPictures(data([file('a.svg', 'image/svg+xml')]), 'drop')).toBeNull()
    expect(givenPictures(data([file('a.png', 'image/png'), file('b.bmp', 'image/bmp')]), 'drop')).toBeNull()
    // The app's own types.
    expect(givenPictures(data([file('a.png', 'image/png')]), 'drop', ['image/jpeg'])).toBeNull()
    expect(givenPictures(data([file('a.avif', 'image/avif')]), 'drop', ['image/png', 'image/avif'])).toHaveLength(1)
  })
})

describe('pictureMedia', () => {
  const setup = (
    add = vi.fn(async (_picture: { name: string; type: string; data: string }) => ({ src: 'cid:1' })),
    options: { accept?: string[]; maxBytes?: number } = {},
    press = vi.fn(async (_count: number): Promise<string | null> => null)
  ) => {
    const tell = vi.fn()
    const shown = vi.fn(async () => 'blob:1')
    const made = pictureMedia({ add, ...options }, { shown, tell, press })
    return { ...made, add, tell, shown, press }
  }

  it('checks each file, tells the refused ones at once and reads the others', async () => {
    const { given, tell } = setup(undefined, { maxBytes: 2 })
    const taken = await given([file('Shot.png', 'image/png', [1]), file('big.png', 'image/png', [1, 2, 3]), file('a.svg', 'image/svg+xml')], 'paste')
    expect(taken.map((g) => [g.name, g.alt])).toEqual([['Shot.png', 'Shot']])
    expect(tell).toHaveBeenCalledWith('2 pictures were not added. This picture is larger than 1 KB. Only PNG, JPEG, GIF and WebP pictures.', 'refused')
  })

  it('takes a drop of pictures too large, to refuse them with the size', async () => {
    const { media, tell } = setup(undefined, { maxBytes: 2 })
    expect(await media.read(data([file('big.png', 'image/png', [1, 2, 3])]) as DataTransfer, 'drop')).toEqual([])
    expect(tell).toHaveBeenCalledWith('This picture is larger than 1 KB.', 'refused')
  })

  it('hands a picture to the app in base64 and waits until it shows before the editor puts it in', async () => {
    const { given, media, add, shown } = setup()
    const [picture] = await given([file('image.png', 'image/png', [104, 105])], 'paste')
    expect(picture.alt).toBe('')
    expect(await media.add(picture.media)).toEqual({ src: 'cid:1' })
    expect(add).toHaveBeenCalledWith({ name: 'image.png', type: 'image/png', data: 'aGk=' })
    expect(shown).toHaveBeenCalledWith('cid:1')
  })

  it("rejects with the app's words, without the call's name, or when it gives no address", async () => {
    const { given, media } = setup(vi.fn(async () => Promise.reject(new Error('Pictures are limited to 25 MB in all.'))))
    const [picture]: GivenMedia[] = await given([file('a.png', 'image/png')], 'paste')
    await expect(media.add(picture.media)).rejects.toThrow(/^Pictures are limited to 25 MB in all\.$/)
    // As `server.addPicture()` rejects (frame/runtime/app-runtime.ts).
    const called = setup(vi.fn(async () => Promise.reject(new Error('server.addPicture: The draft is being sent.', { cause: new Error('The draft is being sent.') }))))
    const [held] = await called.given([file('a.png', 'image/png')], 'paste')
    await expect(called.media.add(held.media)).rejects.toThrow(/^The draft is being sent\.$/)
    const none = setup(vi.fn(async () => ({ src: '' })))
    const [other] = await none.given([file('a.png', 'image/png')], 'paste')
    await expect(none.media.add(other.media)).rejects.toThrow(PICTURE_NOT_ADDED)
  })

  it('says a refusal for want of the press plainly, never in the developer’s words', async () => {
    const refusal = Object.assign(new Error("server.addPicture(), from a page in a chat, runs only on the user's press: call it in a button's onClick."), { code: NEEDS_PRESS })
    const { given, media } = setup(vi.fn(async () => Promise.reject(new Error(`server.addPicture: ${refusal.message}`, { cause: refusal }))))
    const [picture] = await given([file('a.png', 'image/png')], 'paste')
    await expect(media.add(picture.media)).rejects.toThrow(/^This picture could not be added\.$/)
  })

  it('reads a paste or a drop of pictures, and nothing else', async () => {
    const { media } = setup()
    expect(media.read(data([], '<p>Hi</p>') as DataTransfer, 'paste')).toBeNull()
    expect(await media.read(data([file('a.gif', 'image/gif')]) as DataTransfer, 'drop')).toHaveLength(1)
    expect(media.read(data([file('a.heic', 'image/heic')]) as DataTransfer, 'drop')).toBeNull()
  })

  it('says how many pictures a paste could not bring', () => {
    const { media, tell } = setup()
    media.onBrought({ web: [], lost: 2 })
    expect(tell).toHaveBeenCalledWith('2 pictures could not be pasted. Copy each one by itself to add it.', 'note')
    media.onRefused(['Only PNG, JPEG, GIF and WebP pictures.'])
    expect(tell).toHaveBeenLastCalledWith('Only PNG, JPEG, GIF and WebP pictures.', 'refused')
  })

  describe("the user's act, in a chat's page (`picturePress`)", () => {
    it('is asked at the paste itself, and named by the call that keeps each picture', async () => {
      const press = vi.fn(async (_count: number): Promise<string | null> => 'grant-1')
      let named: { grant?: string } = {}
      const add = vi.fn(async () => {
        named = pressGrant()
        return { src: 'cid:1' }
      })
      const { media } = setup(add, {}, press)
      const reading = media.read(data([file('a.png', 'image/png'), file('b.png', 'image/png')]) as DataTransfer, 'paste')
      // Asked before the bytes are read: the key's activation is fresh.
      expect(press).toHaveBeenCalledWith(2)
      const [a, b] = await reading!
      await media.add(a.media)
      expect(named).toEqual({ grant: 'grant-1' })
      await media.add(b.media)
      expect(named).toEqual({ grant: 'grant-1' })
      // Only the call made in that task names it.
      expect(pressGrant()).toEqual({})
    })

    it('is taken on the picture button’s press, before the picker opens, for the files picked later', async () => {
      const press = vi.fn(async (_count: number): Promise<string | null> => 'pick-1')
      let named: { grant?: string } = {}
      const { media, pressed, picked } = setup(
        vi.fn(async () => {
          named = pressGrant()
          return { src: 'cid:1' }
        }),
        {},
        press
      )
      pressed()
      expect(press).toHaveBeenCalledTimes(1)
      const [one] = await picked([file('a.png', 'image/png')])
      expect(press).toHaveBeenCalledTimes(1)
      await media.add(one.media)
      expect(named).toEqual({ grant: 'pick-1' })
    })

    it('names none outside a chat', async () => {
      let named: { grant?: string } | undefined
      const { given, media } = setup(
        vi.fn(async () => {
          named = pressGrant()
          return { src: 'cid:1' }
        })
      )
      const [one] = await given([file('a.png', 'image/png')], 'paste')
      await media.add(one.media)
      expect(named).toEqual({})
    })

    it('refused (a drop from the computer gives the page no act), adds nothing and says so plainly', async () => {
      const press = vi.fn(async (): Promise<string | null> => Promise.reject(Object.assign(new Error('needs a press'), { code: NEEDS_PRESS })))
      const { media, tell, add } = setup(undefined, {}, press)
      expect(await media.read(data([file('a.png', 'image/png')]) as DataTransfer, 'drop')).toEqual([])
      expect(tell).toHaveBeenCalledWith(DROP_NOT_TAKEN, 'refused')
      expect(await media.read(data([file('a.png', 'image/png')]) as DataTransfer, 'paste')).toEqual([])
      expect(tell).toHaveBeenLastCalledWith(PICTURE_NOT_ADDED, 'refused')
      expect(add).not.toHaveBeenCalled()
    })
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
