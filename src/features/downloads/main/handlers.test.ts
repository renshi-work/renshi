import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { FileContent } from '../../files/shared'
import type { Download } from '../shared'
import { downloadsHandlers } from './handlers'
import type { SessionDownloads } from './session-downloads'

const DIR = join('/projects/shop/.renshi/sessions/s1/downloads/2026-12-05-abc')

const download = (patch: Partial<Download>): Download => ({
  kind: 'download',
  id: 'd1',
  dir: DIR,
  createdAt: 0,
  file: 'report.pdf',
  mimeType: 'application/pdf',
  totalBytes: 10,
  receivedBytes: 10,
  state: 'completed',
  url: 'https://app.example/report.pdf',
  page: { url: '', title: '' },
  byAgent: false,
  ...patch
})

function handlersFor(d: Download) {
  const downloads = { get: () => d, cancel: vi.fn() } as unknown as SessionDownloads
  const openPath = vi.fn(async (_path: string) => '')
  const readText = vi.fn(async (_dir: string, _file: string): Promise<FileContent> => ({ kind: 'text', text: 'hello', size: 5 }))
  const handlers = downloadsHandlers({ downloads: () => downloads, openPath, readText, fileManager: 'Finder' })
  return { handlers, downloads, openPath, readText }
}

describe('downloadsHandlers', () => {
  it('opens a finished document with the default app', async () => {
    const { handlers, openPath } = handlersFor(download({}))
    await handlers.open('s1', 'd1')
    expect(openPath).toHaveBeenCalledWith(join(DIR, 'report.pdf'))
  })

  it('never opens a program, nor a file that did not finish', async () => {
    for (const d of [download({ file: 'setup.exe' }), download({ state: 'interrupted' })]) {
      const { handlers, openPath } = handlersFor(d)
      await expect(handlers.open('s1', 'd1')).rejects.toThrow('Show it in Finder instead.')
      expect(openPath).not.toHaveBeenCalled()
    }
  })

  it("reports the OS's refusal to open it", async () => {
    const { handlers, openPath } = handlersFor(download({}))
    openPath.mockResolvedValueOnce('No application knows how to open this file.')
    await expect(handlers.open('s1', 'd1')).rejects.toThrow('No application knows')
  })

  it('reads the text for the preview, refusing a name that leads out of its folder', async () => {
    const { handlers, readText } = handlersFor(download({ file: 'notes.txt' }))
    await expect(handlers.text('s1', 'd1')).resolves.toEqual({ kind: 'text', text: 'hello', size: 5 })
    expect(readText).toHaveBeenCalledWith(DIR, 'notes.txt')

    const tampered = handlersFor(download({ file: '../../../../../.ssh/id_rsa' }))
    expect(() => tampered.handlers.text('s1', 'd1')).toThrow('That file is not part of the artifact.')
    expect(tampered.readText).not.toHaveBeenCalled()
  })

  it("cancels through the session's downloads", async () => {
    const { handlers, downloads } = handlersFor(download({ state: 'progressing' }))
    await handlers.cancel('s1', 'd1')
    expect(downloads.cancel).toHaveBeenCalledWith('d1')
  })
})
