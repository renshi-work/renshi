import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { FileContent } from '../../files/shared'
import type { Upload } from '../shared'
import { uploadsHandlers } from './handlers'
import type { SessionUploads } from './session-uploads'

const CHAT = 'chat-1' as ChatId

describe('uploadsHandlers', () => {
  let root: string
  beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'renshi-upload-handlers-'))))
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  function handlersFor(upload: Upload) {
    const path = join(upload.dir, upload.file ?? '')
    const uploads = {
      add: vi.fn(async () => ['u2']),
      target: vi.fn(() => ({ upload, path, rel: upload.file })),
      copy: vi.fn(() => ({ path, name: upload.name })),
      revealPath: vi.fn(() => path)
    } as unknown as SessionUploads
    const deps = {
      uploads: vi.fn(() => uploads),
      chatUploads: vi.fn(() => uploads),
      clipboardPaths: vi.fn(async () => []),
      pick: vi.fn(async () => []),
      screenshot: vi.fn(async () => Buffer.from('jpeg')),
      saveAs: vi.fn(async (_name: string): Promise<string | null> => join(root, 'saved.pdf')),
      openPath: vi.fn(async (_path: string) => ''),
      showInFolder: vi.fn(),
      readText: vi.fn(async (): Promise<FileContent> => ({ kind: 'text', text: 'hi', size: 2 })),
      fileManager: 'Finder',
      track: vi.fn()
    }
    return { handlers: uploadsHandlers(deps), deps, uploads, path }
  }

  const upload = (patch: Partial<Upload>): Upload => {
    const dir = join(root, '.renshi', 'uploads', 'u1')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'report.pdf'), 'pdf')
    return { kind: 'upload', id: 'u1', dir, createdAt: 0, source: 'file', name: 'report.pdf', file: 'report.pdf', path: join(dir, 'report.pdf'), mimeType: '', size: 3, ...patch }
  }

  it('tracks what is attached, and adds it to the chat’s session', async () => {
    const { handlers, deps, uploads } = handlersFor(upload({}))
    expect(await handlers.add(CHAT, [{ text: 'a' }, { path: '/b' }])).toEqual(['u2'])
    expect(deps.track).toHaveBeenCalledWith('files_attached', { count: 2 })
    expect(deps.chatUploads).toHaveBeenCalledWith(CHAT)
    expect(uploads.add).toHaveBeenCalledWith(CHAT, [{ text: 'a' }, { path: '/b' }])
  })

  it('uploads a screenshot of the chat’s page as a JPEG', async () => {
    const { handlers, uploads } = handlersFor(upload({}))
    await handlers.screenshot(CHAT)
    expect(uploads.add).toHaveBeenCalledWith(CHAT, [{ mimeType: 'image/jpeg', data: Buffer.from('jpeg') }])
  })

  it('opens documents, never programs nor a folder itself', async () => {
    const ok = handlersFor(upload({}))
    await ok.handlers.open('s1', 'u1')
    expect(ok.deps.openPath).toHaveBeenCalledWith(ok.path)
    for (const u of [upload({ name: 'setup.exe', file: 'setup.exe' }), upload({ source: 'folder', name: 'docs', file: 'docs.pdf' })]) {
      const { handlers, deps } = handlersFor(u)
      await expect(handlers.open('s1', 'u1')).rejects.toThrow('Show it in Finder instead.')
      expect(deps.openPath).not.toHaveBeenCalled()
    }
    const refused = handlersFor(upload({}))
    refused.deps.openPath.mockResolvedValueOnce('No application')
    await expect(refused.handlers.open('s1', 'u1')).rejects.toThrow('No application')
  })

  it('saves a copy where the user picks, and nothing when cancelled', async () => {
    const { handlers, deps } = handlersFor(upload({}))
    expect(await handlers.save('s1', 'u1')).toBe(join(root, 'saved.pdf'))
    expect(deps.saveAs).toHaveBeenCalledWith('report.pdf')
    expect(readFileSync(join(root, 'saved.pdf'), 'utf8')).toBe('pdf')
    deps.saveAs.mockResolvedValueOnce(null)
    expect(await handlers.save('s1', 'u1')).toBeNull()
  })

  it('reads the text of what is open, relative to the upload’s folder', async () => {
    const u = upload({})
    const { handlers, deps } = handlersFor(u)
    expect(await handlers.text('s1', 'u1')).toEqual({ kind: 'text', text: 'hi', size: 2 })
    expect(deps.readText).toHaveBeenCalledWith(u.dir, 'report.pdf')
  })
})
