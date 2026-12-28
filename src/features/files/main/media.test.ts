import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import type * as FileSystem from 'node:fs/promises'
import type * as OperatingSystem from 'node:os'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaToAdd } from '../shared'
import { documentMediaSrc } from '../renderer/page/views'
import { addMedia, MEDIA_MAX_BYTES, type MediaHome, type WebGet } from './media'

const disk = vi.hoisted(() => ({ links: true, temp: '' }))
vi.mock('node:os', async (original) => {
  const os = await original<typeof OperatingSystem>()
  // The temp folder main sees: the OS's, or one the test puts behind a link (macOS's /var is /private/var).
  return { ...os, tmpdir: () => disk.temp || os.tmpdir() }
})
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof FileSystem>()
  const link: typeof fs.link = (from, to) => (disk.links ? fs.link(from, to) : Promise.reject(Object.assign(new Error('no links'), { code: 'ENOTSUP' })))
  return { ...fs, link }
})

const PNG = (rest = '') => Buffer.from(`\x89PNG\r\n\x1a\n${rest}`, 'latin1')
const JPEG = Buffer.from('\xff\xd8\xff\xe0 a photo', 'latin1')
const noWeb: WebGet = () => Promise.reject(new Error('offline'))

describe('addMedia', () => {
  let dir: string
  let root: string
  let home: MediaHome
  beforeEach(() => {
    disk.links = true
    disk.temp = ''
    dir = mkdtempSync(join(tmpdir(), 'renshi-media-'))
    root = join(dir, 'project')
    home = { root, document: 'docs/plan.md', into: 'media' }
    file('project/docs/plan.md', '# Plan\n')
  })
  afterEach(() => {
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  })

  /** A file of the computer, by its path from the test's folder. */
  function file(path: string, contents: string | Buffer = PNG()): string {
    const at = join(dir, path)
    mkdirSync(dirname(at), { recursive: true })
    writeFileSync(at, contents)
    return at
  }
  const add = (media: MediaToAdd, get = noWeb, options?: { downloadMs: number }) => addMedia(home, media, get, options)
  const media = () => (existsSync(join(root, 'docs/media')) ? readdirSync(join(root, 'docs/media')).sort() : null)
  /** The file an address shows, as the page finds it. */
  const shown = (src: string) => {
    const path = documentMediaSrc(home.document, src, (found) => found)
    return path && readFileSync(join(root, path))
  }

  it('copies a file of the computer into media/ beside the document, under its own name made safe', async () => {
    const from = file('Desktop/Login page (1).png', PNG('login'))
    const { src, made } = await add({ path: from })
    expect({ src, made }).toEqual({ src: 'media/Login-page-1.png', made: true })
    expect(shown(src)).toEqual(PNG('login'))
    expect(existsSync(from)).toBe(true)
    expect(media()).toEqual(['Login-page-1.png'])
  })

  it('puts it right beside the document when asked, also at the top', async () => {
    home = { root, document: 'plan.md', into: '' }
    expect(await add({ path: file('Desktop/a.png') })).toEqual({ src: 'a.png', made: true })
    expect(readdirSync(root).sort()).toEqual(['a.png', 'docs'])
  })

  it('names bytes without a name like a screenshot, and corrects an extension that lies', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 16, 9, 14), toFake: ['Date'] })
    expect((await add({ data: PNG('1') })).src).toBe('media/Screenshot-2026-12-16-at-09.14.png')
    expect((await add({ name: 'image.png', data: PNG('2') })).src).toBe('media/Screenshot-2026-12-16-at-09.14-2.png')
    expect((await add({ name: 'photo.png', data: JPEG })).src).toBe('media/photo.jpg')
    expect((await add({ name: '../../../evil.png', data: PNG('3') })).src).toBe('media/evil.png')
    expect(readdirSync(dir)).toEqual(['project'])
  })

  describe("what a paste's markup names (`pasted`)", () => {
    const refusal = (media: MediaToAdd) => add(media, vi.fn<WebGet>(async () => new Response(PNG('web')))).then(() => '', (error: Error) => error.message)

    it('a file only from a temp folder, never a network path, and nothing is opened before', async () => {
      expect((await add({ path: file('msohtmlclip1/01/clip_image001.png'), pasted: true })).src).toBe('media/clip_image001.png')
      for (const path of ['//server/share/a.png', '\\\\server\\share\\a.png', '\\\\?\\UNC\\server\\a.png', 'C://server/a.png', join(process.cwd(), 'a.png'), 'relative/a.png']) {
        expect(await refusal({ path, pasted: true })).toMatch(/is not a picture Renshi can take from a paste: copy it by itself\.$/)
      }
      // Given by the user (a file pasted or dropped), the same file is taken wherever it is.
      expect(await refusal({ path: join(process.cwd(), 'a.png') })).toBe('a.png is no longer there.')
    })

    it('a file of a temp folder reached through a link, named either way; not one the link leads out to', async () => {
      const real = join(dir, 'private/var/T')
      mkdirSync(real, { recursive: true })
      symlinkSync(join(dir, 'private/var'), join(dir, 'var'))
      disk.temp = join(dir, 'var/T')
      file('private/var/T/clip_image001.png', PNG('word'))
      expect((await add({ path: join(dir, 'var/T/clip_image001.png'), pasted: true })).src).toBe('media/clip_image001.png')
      expect((await add({ path: join(real, 'clip_image001.png'), pasted: true })).src).toBe('media/clip_image001.png')
      // A link inside the temp folder to a picture elsewhere is refused for where it really is.
      symlinkSync(file('Pictures/passport.png', PNG('passport')), join(real, 'passport.png'))
      expect(await refusal({ path: join(dir, 'var/T/passport.png'), pasted: true })).toBe('passport.png is not a picture Renshi can take from a paste: copy it by itself.')
    })

    it('an address only of a public https site; any other is saved on a click', async () => {
      expect(await refusal({ url: 'https://cdn.example.com/a.png', pasted: true })).toBe('')
      expect(await refusal({ url: 'http://example.com/a.png', pasted: true })).toBe('example.com is not a public https site, so its picture was not downloaded.')
      for (const url of ['https://localhost/a.png', 'https://192.168.1.1/a.png', 'https://[::1]/a.png', 'https://printer.local/a.png', 'https://169.254.169.254/a.png']) {
        expect(await refusal({ url, pasted: true })).toMatch(/is not a public https site/)
      }
      expect(await refusal({ url: 'http://192.168.1.1/a.png' })).toBe('')
    })
  })

  it("keeps a phone's sound a sound", async () => {
    const mp4 = Buffer.from('\0\0\0\x10ftypmp42\0\0\0\0', 'latin1')
    expect((await add({ name: 'memo.m4a', data: mp4 })).src).toBe('media/memo.m4a')
    expect((await add({ name: 'memo.mp3', data: mp4 })).src).toBe('media/memo.mp4')
  })

  describe('what is there already', () => {
    it('is never replaced, and the same bytes are not copied twice', async () => {
      const first = file('1/a.png', PNG('one'))
      const second = file('2/a.png', PNG('two'))
      expect((await add({ path: first })).src).toBe('media/a.png')
      expect((await add({ path: second })).src).toBe('media/a-2.png')
      expect(await add({ path: first })).toEqual({ src: 'media/a.png', made: false })
      expect(await add({ name: 'a.png', data: PNG('two') })).toEqual({ src: 'media/a-2.png', made: false })
      expect(media()).toEqual(['a-2.png', 'a.png'])
      expect(readFileSync(join(root, 'docs/media/a.png'))).toEqual(PNG('one'))
    })

    it('counts whatever its case, and is shown under the name it has', async () => {
      file('project/docs/media/Logo.PNG', PNG('logo'))
      expect(await add({ name: 'logo.png', data: PNG('logo') })).toEqual({ src: 'media/Logo.PNG', made: false })
      expect((await add({ name: 'logo.png', data: PNG('another') })).src).toBe('media/logo-2.png')
    })

    it.each([true, false])('gives files added at once a name each, with hard links or without (%s)', async (links) => {
      disk.links = links
      const added = await Promise.all(Array.from({ length: 12 }, (_, i) => add({ name: 'a.png', data: PNG(`${i}`) })))
      expect(new Set(added.map(({ src }) => src)).size).toBe(12)
      added.forEach(({ src }, i) => expect(shown(src)).toEqual(PNG(`${i}`)))
      expect(media()).toHaveLength(12)
    })

    it('is one file when the same one is added several times at once', async () => {
      const added = await Promise.all(Array.from({ length: 8 }, () => add({ name: 'a.png', data: PNG('same') })))
      expect(added.map(({ src }) => src)).toEqual(Array(8).fill('media/a.png'))
      expect(added.filter(({ made }) => made)).toHaveLength(1)
      expect(media()).toEqual(['a.png'])
    })

    it('may be a folder called Media', async () => {
      mkdirSync(join(root, 'docs/Media'))
      expect((await add({ data: PNG(), name: 'a.png' })).src).toBe('Media/a.png')
      expect(readdirSync(join(root, 'docs')).sort()).toEqual(['Media', 'plan.md'])
    })

    it('is refused when media is a file', async () => {
      file('project/docs/media', 'mine')
      await expect(add({ data: PNG() })).rejects.toThrow('“media” beside this document is not a folder')
      expect(readFileSync(join(root, 'docs/media'), 'utf8')).toBe('mine')
    })
  })

  describe("a file already in the document's folder", () => {
    const own = async (path: string) => {
      const { src, made } = await add({ path: file(`project/${path}`, PNG(path)) })
      expect(made).toBe(false)
      expect(shown(src), src).toEqual(PNG(path))
      expect(media()).toBeNull()
      return src
    }

    it('is used where it is', async () => {
      expect(await own('docs/a.png')).toBe('a.png')
      expect(await own('docs/shots/a.png')).toBe('shots/a.png')
      expect(await own('assets/logo.png')).toBe('../assets/logo.png')
      expect(await own('logo.png')).toBe('../logo.png')
    })

    it.skipIf(process.platform === 'win32')('has an address the page reads back, whatever its name', async () => {
      expect(await own('docs/a b (1).png')).toBe('a%20b%20%281%29.png')
      for (const path of ['50% #1?.png', 'docs/a:b.png', 'docs/100%25.png', 'é/ü.png', 'docs/<x> "y".png', 'docs/ a .png', 'x\ny.png']) await own(path)
      // No address can write this one: a copy has a name that one can.
      expect((await add({ path: file('project/docs/a\\b.png') })).src).toBe('media/ab.png')
    })

    it('is copied when its name would not be shown, or it is a place nothing is shown from', async () => {
      expect((await add({ path: file('project/docs/photo.jfif', JPEG) })).src).toBe('media/photo.jpg')
      home.isProtected = (path) => path.includes('.renshi')
      expect((await add({ path: file('project/.renshi/captures/shot.png') })).src).toBe('media/shot.png')
    })

    it.skipIf(process.platform === 'win32')('is judged by where it really is', async () => {
      const outside = file('Desktop/a.png', PNG('outside'))
      symlinkSync(outside, join(root, 'docs/link.png'))
      expect(await add({ path: join(root, 'docs/link.png') })).toEqual({ src: 'media/link.png', made: true })
      symlinkSync(root, join(dir, 'same'))
      file('project/b.png')
      expect(await add({ path: join(dir, 'same/b.png') })).toEqual({ src: '../b.png', made: false })
    })

    it('is of any size, and still has to be what its name says', async () => {
      const big = file('project/big.png')
      truncateSync(big, MEDIA_MAX_BYTES + 1)
      expect((await add({ path: big })).src).toBe('../big.png')
      await expect(add({ path: file('project/fake.png', 'hello') })).rejects.toThrow('fake.png is not a picture, video or sound.')
    })
  })

  describe('refuses, in words and leaving nothing behind,', () => {
    const refused = async (adding: MediaToAdd, words: string) => {
      const error = await add(adding).then(() => null, (reason: Error) => reason)
      expect(error?.message).toBe(words)
      expect(media()).toBeNull()
    }

    it('what a document does not show', async () => {
      await refused({ path: file('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>') }, 'logo.svg: SVG pictures are not shown in documents. Use a PNG.')
      await refused({ path: file('logo.png', '<?xml version="1.0"?><svg/><svg >') }, 'logo.png: SVG pictures are not shown in documents. Use a PNG.')
      await refused({ path: file('IMG_1.jpg', Buffer.from('\0\0\0\x10ftypheic\0\0\0\0', 'latin1')) }, 'IMG_1.jpg: HEIC pictures are not shown in documents. Convert it to a PNG or a JPEG.')
      await refused({ path: file('song.aac', 'x') }, 'song.aac: AAC sounds are not played in documents. Convert it to an MP3.')
      await refused({ path: file('report.pdf', '%PDF-1.7') }, 'report.pdf is not a picture, video or sound.')
      await refused({ data: Buffer.from('hello') }, 'The pasted file is not a picture, video or sound.')
      await refused({ path: file('empty.png', '') }, 'empty.png is empty.')
    })

    it('what is no file, or too large a one', async () => {
      await refused({ path: join(dir, 'gone.png') }, 'gone.png is no longer there.')
      await refused({ path: 'docs/plan.md' }, 'plan.md is no longer there.')
      mkdirSync(join(dir, 'shots.png'))
      await refused({ path: join(dir, 'shots.png') }, 'shots.png is a folder. Add the pictures, videos or sounds in it instead.')
      const big = file('big.png')
      truncateSync(big, MEDIA_MAX_BYTES + 1)
      await refused({ path: big }, 'big.png is larger than 100 MB.')
      await refused({ name: 'big.png', data: readFileSync(big) }, 'big.png is larger than 100 MB.')
    })

    it.skipIf(process.platform === 'win32')('a name made to fool whoever reads the message', async () => {
      await refused({ path: file('a\n\u202egnp.exe', 'x') }, 'agnp.exe is not a picture, video or sound.')
    })

    it('any document but a markdown one, and one outside its folder', async () => {
      home.document = 'docs/page.html'
      await refused({ data: PNG() }, 'Pictures, videos and sounds are added to markdown documents only.')
      home.document = '../plan.md'
      await refused({ data: PNG() }, 'That document is outside its folder.')
    })

    it.skipIf(process.platform === 'win32')('a folder that leads out, or where nothing is added', async () => {
      const out = join(dir, 'out')
      mkdirSync(join(out, 'deep'), { recursive: true })
      symlinkSync(out, join(root, 'docs/media'))
      await expect(add({ data: PNG() })).rejects.toThrow('The folder “media” beside this document is a link to another place: nothing is added there.')
      symlinkSync(out, join(root, 'linked'))
      home.document = 'linked/plan.md'
      await expect(add({ data: PNG() })).rejects.toThrow('is a link to another place')
      expect(readdirSync(out)).toEqual(['deep'])

      mkdirSync(join(root, '.git/media'), { recursive: true })
      home = { root, document: '.git/plan.md', into: 'media', isProtected: (_path, real) => real.includes('.git') }
      await expect(add({ data: PNG() })).rejects.toThrow('belongs to git or to Renshi')
      expect(readdirSync(join(root, '.git/media'))).toEqual([])
    })

    it('a folder that is gone, which is not made again', async () => {
      rmSync(root, { recursive: true })
      await refused({ data: PNG() }, 'The folder of this document is no longer there.')
      expect(existsSync(root)).toBe(false)
    })

    it('what its owner no longer takes, though the file was already written', async () => {
      let asked = 0
      home.check = () => {
        if (++asked === 3) throw new Error('This session is closed.')
      }
      await refused({ data: PNG() }, 'This session is closed.')
    })

    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a folder it cannot write, and a file it cannot read', async () => {
      const secret = file('secret.png')
      chmodSync(secret, 0o000)
      await refused({ path: secret }, 'secret.png cannot be read.')
      chmodSync(join(root, 'docs'), 0o555)
      await refused({ data: PNG() }, 'The folder of this document does not allow writing.')
      chmodSync(join(root, 'docs'), 0o755)
    })
  })

  it('tells its owner of each file and folder before it is there, and once it is', async () => {
    const told: string[] = []
    home.making = (path) => {
      told.push(`${existsSync(path) ? 'late' : 'before'} ${path.slice(root.length + 1).replaceAll('\\', '/')}`)
      return (made) => told.push(`${made} ${path.slice(root.length + 1).replaceAll('\\', '/')}`)
    }
    await add({ name: 'a.png', data: PNG() })
    await add({ name: 'a.png', data: PNG() })
    expect(told).toEqual(['before docs/media', 'before docs/media/a.png', 'true docs/media/a.png', 'true docs/media'])
  })

  it.skipIf(process.platform === 'win32')("gives a copy a new file's rights and time, not the original's", async () => {
    const from = file('a.png')
    linkSync(from, join(dir, 'b.png'))
    chmodSync(from, 0o444)
    await add({ path: from })
    const copy = statSync(join(root, 'docs/media/a.png'))
    expect(copy.mode & 0o200).toBe(0o200)
    expect(copy.nlink).toBe(1)
    expect(realpathSync(join(root, 'docs/media/a.png'))).toBe(join(realpathSync(root), 'docs/media/a.png'))
  })

  describe('downloads', () => {
    const answers = (body: BodyInit | null, init?: ResponseInit) => vi.fn<WebGet>(async () => new Response(body, init))
    const from = (url: string, get: WebGet, options?: { downloadMs: number }) => add({ url }, get, options)

    it('a picture, named after its address, whatever the site says it is', async () => {
      const get = answers(PNG('web'), { headers: { 'content-type': 'text/html' } })
      const { src } = await from('https://cdn.example.com/a/Caf%C3%A9%20menu.webp?key=secret#x', get)
      expect(src).toBe('media/Café-menu.png')
      expect(shown(src)).toEqual(PNG('web'))
      const [url, { headers, signal }] = get.mock.calls[0]
      expect(url).toBe('https://cdn.example.com/a/Caf%C3%A9%20menu.webp?key=secret#x')
      expect(headers.Accept).toMatch(/^image\/png,image\/jpeg,image\/gif,image\/webp,video\/\*/)
      // The request is let go whatever came.
      expect(signal.aborted).toBe(true)
      expect((await from('https://example.com/', answers(PNG('1')))).src).toBe('media/example.com.png')
      expect((await from('https://example.com/..%2F..%2Fx.png', answers(PNG('2')))).src).toBe('media/x.png')
      expect((await from('https://example.com/%E0%A4%A', answers(PNG('3')))).src).toBe('media/E0A4A.png')
    })

    const refused = async (get: WebGet, words: string, url = 'https://example.com/a.png?key=secret', options?: { downloadMs: number }) => {
      const error = await from(url, get, options).then(() => null, (reason: Error) => reason)
      expect(error?.message).toBe(words)
      expect(media()).toBeNull()
    }

    it('nothing that is no picture, and says so without the address', async () => {
      await refused(noWeb, 'example.com did not answer.')
      await refused(answers('', { status: 404 }), 'example.com answered 404.')
      await refused(answers('<!doctype html><p>Sign in'), 'example.com gave a page, not a picture.')
      await refused(answers('%PDF-1.7'), 'example.com gave a file that is not a picture, video or sound.')
      await refused(answers('<svg xmlns="x"/>'), 'example.com: SVG pictures are not shown in documents. Use a PNG.')
      await refused(answers(null, { status: 204 }), 'example.com gave an empty file.')
      await refused(async () => null, 'example.com leads to an address that is not allowed.')
    })

    it('nothing but web addresses', async () => {
      const get = vi.fn<WebGet>()
      for (const url of ['file:///etc/passwd', 'data:image/png;base64,AA', 'javascript:alert(1)', 'a.png', 'https://', 'http://a b/']) {
        await refused(get, 'Only a web address (http or https) can be downloaded.', url)
      }
      expect(get).not.toHaveBeenCalled()
    })

    it('not more than 100 MB, stopping as soon as it is past', async () => {
      const piece = Buffer.alloc(16 * 1024 * 1024)
      PNG().copy(piece)
      let pulled = 0
      const endless = new ReadableStream<Uint8Array>({ pull: (controller) => (pulled++, controller.enqueue(new Uint8Array(piece))) })
      let signal: AbortSignal | undefined
      await refused(async (_url, init) => ((signal = init.signal), new Response(endless)), 'The file of example.com is larger than 100 MB.')
      expect(pulled).toBeLessThan(10)
      expect(signal?.aborted).toBe(true)
      await refused(answers(PNG(), { headers: { 'content-length': String(MEDIA_MAX_BYTES + 1) } }), 'The file of example.com is larger than 100 MB.')
    })

    it('stopping at the first bytes of what is no picture', async () => {
      let pulled = 0
      const page = new ReadableStream<Uint8Array>({ pull: (controller) => (pulled++, controller.enqueue(Buffer.from('<html>'.padEnd(5000)))) })
      await refused(async () => new Response(page), 'example.com gave a page, not a picture.')
      expect(pulled).toBeLessThan(5)
    })

    it('not for longer than a minute, before an answer or in the middle of one', async () => {
      const words = 'example.com took too long to answer.'
      await refused(() => new Promise(() => {}), words, undefined, { downloadMs: 20 })
      const stuck = new ReadableStream<Uint8Array>({ start: (controller) => controller.enqueue(PNG()) })
      await refused(async () => new Response(stuck), words, undefined, { downloadMs: 20 })
    })

    it('nothing for a document that cannot take it', async () => {
      file('project/docs/media', 'mine')
      const get = vi.fn<WebGet>()
      await expect(from('https://example.com/a.png', get)).rejects.toThrow('not a folder')
      expect(get).not.toHaveBeenCalled()
    })
  })
})
