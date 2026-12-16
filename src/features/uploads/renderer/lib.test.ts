import '@/test-window-api'
import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ copied: [] as string[] }))
vi.mock('../../files/renderer/client', () => ({ uploadsClient: { clipboardPaths: async () => mocks.copied } }))
vi.mock('@/lib/clients', async (original) => ({ ...(await original<object>()), filePath: () => '' }))

const { pasteUploads } = await import('./lib')

const picture = (name = 'image.png') => new File([new Uint8Array([1, 2])], name, { type: 'image/png' })
const transfer = (texts: Record<string, string>, ...files: File[]) =>
  ({ files, types: [...Object.keys(texts), ...(files.length ? ['Files'] : [])], getData: (type: string) => texts[type] ?? '' }) as unknown as DataTransfer

describe('what a paste brings to the message box', () => {
  const paste = async (data: DataTransfer) => {
    const items = vi.fn()
    const taken = pasteUploads(data, items)
    await new Promise((done) => setTimeout(done))
    return [taken, ...items.mock.calls.flat()] as unknown[]
  }

  it('files by path or bytes, a long text, else nothing', async () => {
    expect(await paste(transfer({}, picture('b.png')))).toEqual([true, [{ name: 'b.png', mimeType: 'image/png', data: new Uint8Array([1, 2]) }]])
    expect(await paste(transfer({ 'text/plain': 'word' }))).toEqual([false])
    expect(await paste(transfer({ 'text/plain': 'A1', 'text/html': '<b>A1</b>' }, picture()))).toEqual([false])
    const long = 'x'.repeat(5000)
    expect(await paste(transfer({ 'text/plain': long }))).toEqual([true, [{ text: long }]])
    expect(await paste(transfer({}))).toEqual([true])
    mocks.copied = ['/a.pdf']
    expect(await paste(transfer({}))).toEqual([true, [{ path: '/a.pdf' }]])
    expect(await paste(transfer({}, picture()))).toEqual([true, [{ path: '/a.pdf' }]])
    // Windows gives main the first file only.
    expect(await paste(transfer({}, picture('a.png'), picture('b.png')))).toEqual([true, [expect.objectContaining({ name: 'a.png' }), expect.objectContaining({ name: 'b.png' })]])
  })
})
