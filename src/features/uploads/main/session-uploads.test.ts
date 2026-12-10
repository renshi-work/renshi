import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import { UPLOAD_FOLDER_MAX_FILES, UPLOAD_MAX_BYTES, type Upload, type UploadRef } from '../shared'
import type { DecodedImage, ImageCodec } from './images'
import { SessionUploads, type UploadsHost } from './session-uploads'

const CHAT = 'chat-1' as ChatId
const OTHER_CHAT = 'chat-2' as ChatId

/** A 1×1 PNG's first bytes: enough for the type sniffing; the fake codec "decodes" it at `size`. */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
/** A GIF header of 320×200 (measured from its header, never decoded). */
const GIF = Buffer.concat([Buffer.from('GIF89a', 'ascii'), Buffer.from([64, 1, 200, 0]), Buffer.alloc(6)])

/** Decodes every PNG or JPEG at `size`; scaling keeps track of what it was asked. */
function fakeCodec(size = { width: 640, height: 480 }): ImageCodec {
  const image = (s: { width: number; height: number }): DecodedImage => ({
    getSize: () => s,
    resize: ({ width, height }) => image({ width, height }),
    toPNG: () => Buffer.alloc(10),
    toJPEG: () => Buffer.alloc(10)
  })
  return { decode: () => image(size) }
}

/** A session with its Attachables in memory: the ledger's view, two chats' drafts, the sent ones. */
function fakeSession(root: string, images: ImageCodec = fakeCodec()) {
  const attachables: Array<Upload | UploadRef> = []
  const drafts: Record<ChatId, string[]> = { [CHAT]: [], [OTHER_CHAT]: [] }
  const sent = new Set<string>()
  const deleted: string[] = []
  let changes = 0
  const host: UploadsHost = {
    attachables: {
      list: () => attachables,
      add: (a, chatId) => {
        attachables.push(a)
        if (chatId) drafts[chatId].push(a.id)
      },
      changed: () => void changes++,
      require: (id) => {
        const a = attachables.find((x) => x.id === id)
        if (!a || !existsSync(a.dir)) throw new Error('That artifact was deleted.')
        return a
      },
      attachedTo: (chatId) => drafts[chatId].flatMap((id) => attachables.filter((a) => a.id === id)),
      wasSent: (a) => sent.has(a.id),
      delete: (id) => {
        const index = attachables.findIndex((a) => a.id === id)
        if (index === -1) return
        const [a] = attachables.splice(index, 1)
        deleted.push(id)
        session.deleted(a)
        rmSync(a.dir, { recursive: true, force: true })
      },
      folder: (kind, id) => {
        const dir = join(root, '.renshi', 'sessions', 's1', kind === 'upload' ? 'uploads' : 'upload-refs', id)
        mkdirSync(dir, { recursive: true })
        return dir
      }
    },
    images
  }
  const session = new SessionUploads(host)
  return { uploads: session, attachables, drafts, sent, deleted, changes: () => changes }
}

describe('SessionUploads', () => {
  let root: string
  let source: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'renshi-uploads-'))
    source = join(root, 'from')
    mkdirSync(source)
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('copies a file next to its upload.json and attaches it to the chat that added it', async () => {
    writeFileSync(join(source, 'notes.csv'), 'a,b\n1,2\n')
    const s = fakeSession(root)
    const [id] = await s.uploads.add(CHAT, [{ path: join(source, 'notes.csv') }])
    const upload = s.uploads.get(id)
    expect(upload).toMatchObject({ kind: 'upload', source: 'file', name: 'notes.csv', file: 'notes.csv', mimeType: 'text/csv', size: 8, capturedIn: CHAT, from: join(source, 'notes.csv') })
    expect(readFileSync(upload.path, 'utf8')).toBe('a,b\n1,2\n')
    expect(JSON.parse(readFileSync(join(upload.dir, 'upload.json'), 'utf8'))).toMatchObject({ id, name: 'notes.csv' })
    expect(s.drafts[CHAT]).toEqual([id])
    expect(s.changes()).toBe(1)
  })

  it('keeps a long paste as a text file, with its lines and first words for the card', async () => {
    const text = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join('\n')
    const s = fakeSession(root)
    const [id] = await s.uploads.add(CHAT, [{ text }])
    expect(s.uploads.get(id)).toMatchObject({ source: 'text', name: 'Pasted text', file: 'pasted-text.txt', lines: 12, chars: text.length, excerpt: text.split('\n').slice(0, 8).join('\n') })
  })

  it('names pasted bytes like an OS screenshot and measures the picture', async () => {
    const s = fakeSession(root)
    const [id] = await s.uploads.add(CHAT, [{ mimeType: 'image/png', data: new Uint8Array(PNG) }])
    const upload = s.uploads.get(id)
    expect(upload.name).toMatch(/^Screenshot \d{4}-\d{2}-\d{2} at \d{2}\.\d{2}\.png$/)
    expect(upload.image).toEqual({ width: 640, height: 480 })
  })

  it('scales a picture larger than the agents take, keeping its first size', async () => {
    const s = fakeSession(root, fakeCodec({ width: 16000, height: 8000 }))
    const [id] = await s.uploads.add(CHAT, [{ name: 'huge.png', mimeType: 'image/png', data: new Uint8Array(PNG) }])
    expect(s.uploads.get(id).image).toEqual({ width: 8000, height: 4000, resizedFrom: { width: 16000, height: 8000, size: PNG.length } })
  })

  it('corrects an extension that lies about the bytes, and measures a GIF from its header', async () => {
    writeFileSync(join(source, 'anim.jpg'), GIF)
    const s = fakeSession(root)
    const [id] = await s.uploads.add(CHAT, [{ path: join(source, 'anim.jpg') }])
    expect(s.uploads.get(id)).toMatchObject({ name: 'anim.gif', file: 'anim.gif', mimeType: 'image/gif', image: { width: 320, height: 200 } })
  })

  it('keeps a record of what it could not copy: a file that is gone, a file too large', async () => {
    // Sparse: its size without its bytes.
    writeFileSync(join(source, 'dump.zip'), '')
    truncateSync(join(source, 'dump.zip'), UPLOAD_MAX_BYTES + 1)
    const s = fakeSession(root)
    const [gone, big] = await s.uploads.add(CHAT, [{ path: join(source, 'missing.pdf') }, { path: join(source, 'dump.zip') }])
    expect(s.uploads.get(gone)).toMatchObject({ problem: 'unreadable', path: join(source, 'missing.pdf') })
    expect(s.uploads.get(big)).toMatchObject({ problem: 'too-large', size: UPLOAD_MAX_BYTES + 1, mimeType: 'application/zip' })
    expect([s.uploads.get(gone).file, s.uploads.get(big).file]).toEqual([undefined, undefined])
    expect(() => s.uploads.target(gone)).toThrow('This was not copied into the session.')
  })

  it('copies a folder whole, leaving out version control, dependencies and links, and lists what is inside', async () => {
    const folder = join(source, 'logs')
    mkdirSync(join(folder, 'today'), { recursive: true })
    mkdirSync(join(folder, '.git'))
    mkdirSync(join(folder, 'node_modules'))
    writeFileSync(join(folder, 'today', 'app.log'), 'boot\n')
    writeFileSync(join(folder, '.env'), 'X=1\n')
    symlinkSync('/etc/hosts', join(folder, 'hosts'))
    const s = fakeSession(root)
    const [id] = await s.uploads.add(CHAT, [{ path: folder }])
    const upload = s.uploads.get(id)
    expect(upload).toMatchObject({ source: 'folder', name: 'logs', file: 'logs', files: 2, size: 9 })
    expect(upload.leftOut?.sort()).toEqual(['.git', 'hosts', 'node_modules'])
    expect(s.uploads.entries(id).map((e) => `${e.type} ${e.path}`)).toEqual(['dir today', 'file today/app.log', 'file .env'])
    expect(s.uploads.target(id, 'today/app.log').rel).toBe(join('logs', 'today', 'app.log'))
    expect(() => s.uploads.target(id, '../upload.json')).toThrow('That file is not part of the folder.')
    // Windows' separator too, on every OS: a part path never climbs out with a backslash.
    expect(() => s.uploads.target(id, '..\\upload.json')).toThrow('That file is not part of the folder.')
    expect(() => s.uploads.target(id, 'today\\..\\..\\upload.json')).toThrow('That file is not part of the folder.')
  })

  it('copies nothing of a folder over the limits', async () => {
    const folder = join(source, 'many')
    mkdirSync(folder)
    for (let i = 0; i <= UPLOAD_FOLDER_MAX_FILES; i++) writeFileSync(join(folder, `${i}.txt`), '')
    const s = fakeSession(root)
    const [id] = await s.uploads.add(CHAT, [{ path: folder }])
    expect(s.uploads.get(id)).toMatchObject({ problem: 'too-large', files: UPLOAD_FOLDER_MAX_FILES + 1 })
    expect(s.uploads.get(id).file).toBeUndefined()
    expect(existsSync(join(s.uploads.get(id).dir, 'many'))).toBe(false)
  }, 30_000)

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('lists an unreadable file of a folder as left out', async () => {
    const folder = join(source, 'mixed')
    mkdirSync(folder)
    writeFileSync(join(folder, 'ok.txt'), 'ok')
    writeFileSync(join(folder, 'secret.txt'), 'no')
    chmodSync(join(folder, 'secret.txt'), 0)
    const s = fakeSession(root)
    const [id] = await s.uploads.add(CHAT, [{ path: folder }])
    expect(s.uploads.get(id)).toMatchObject({ files: 1, leftOut: ['secret.txt'] })
  })

  it('attaches a file of a folder once per message, as a ref in its own folder', async () => {
    mkdirSync(join(source, 'logs'))
    writeFileSync(join(source, 'logs', 'app.log'), 'boot\n')
    const s = fakeSession(root)
    const [id] = await s.uploads.add(CHAT, [{ path: join(source, 'logs') }])
    const refId = s.uploads.attachPart(CHAT, id, 'app.log')
    expect(s.uploads.attachPart(CHAT, id, 'app.log')).toBe(refId)
    const ref = s.attachables.find((a) => a.id === refId)
    expect(ref).toMatchObject({ kind: 'upload-ref', uploadId: id, folder: 'logs', file: 'app.log', type: 'file', size: 5, capturedIn: CHAT })
    expect(existsSync(join(ref!.dir, 'ref.json'))).toBe(true)
    expect(s.uploads.attachPart(OTHER_CHAT, id, 'app.log')).not.toBe(refId)
    expect(() => s.uploads.attachPart(CHAT, id, 'gone.log')).toThrow('That file is no longer in the folder.')
  })

  it('takes the unsent refs into a deleted folder upload along, and leaves the sent ones', async () => {
    mkdirSync(join(source, 'logs'))
    writeFileSync(join(source, 'logs', 'a.log'), 'a')
    writeFileSync(join(source, 'logs', 'b.log'), 'b')
    const s = fakeSession(root)
    const [id, other] = await s.uploads.add(CHAT, [{ path: join(source, 'logs') }, { text: 'x'.repeat(900) }])
    const unsent = s.uploads.attachPart(CHAT, id, 'a.log')
    const sentRef = s.uploads.attachPart(CHAT, id, 'b.log')
    s.sent.add(sentRef)
    s.uploads.deleted({ kind: 'download', id })
    expect(s.deleted).toEqual([])
    s.attachables.splice(
      s.attachables.findIndex((a) => a.id === id),
      1
    )
    s.uploads.deleted({ kind: 'upload', id })
    expect(s.deleted).toEqual([unsent])
    expect(s.attachables.map((a) => a.id)).toEqual([other, sentRef])
  })

  it('saves a file under its own name, a pasted text under its .txt, and refuses a folder', async () => {
    mkdirSync(join(source, 'logs'))
    writeFileSync(join(source, 'logs', 'a.log'), 'a')
    const s = fakeSession(root)
    const [folder, text] = await s.uploads.add(CHAT, [{ path: join(source, 'logs') }, { text: 'x\n'.repeat(5) }])
    expect(s.uploads.copy(folder, 'a.log').name).toBe('a.log')
    expect(s.uploads.copy(text).name).toBe('pasted-text.txt')
    expect(() => s.uploads.copy(folder)).toThrow('Only files are saved from here.')
    expect(s.uploads.revealPath(folder, 'gone.log')).toBe(s.uploads.get(folder).dir)
    expect(() => s.uploads.get(s.uploads.attachPart(CHAT, folder, 'a.log'))).toThrow('That is not an upload.')
  })
})
