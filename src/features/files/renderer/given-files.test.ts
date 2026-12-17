import '@/test-window-api'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ copied: [] as string[], asked: vi.fn() }))
vi.mock('./client', () => ({ uploadsClient: { clipboardPaths: async () => (mocks.asked(), mocks.copied) } }))
vi.mock('@/lib/clients', async (original) => ({ ...(await original<object>()), filePath: (file: File) => (file as File & { at?: string }).at ?? '' }))

const { copiedImage, mediaGiven } = await import('./given-files')

const picture = (name = 'image.png', at?: string) => Object.assign(new File([new Uint8Array([1, 2])], name, { type: 'image/png' }), { at })
const transfer = (texts: Record<string, string>, ...files: File[]) =>
  ({ files, types: [...Object.keys(texts), ...(files.length ? ['Files'] : [])], getData: (type: string) => texts[type] ?? '' }) as unknown as DataTransfer

const IMG = '<meta charset="utf-8"><img src="https://x.io/shots/my%20cat.jpg?w=2" alt="A &amp; B"/>'

beforeEach(() => {
  mocks.copied = []
  mocks.asked.mockClear()
})

describe('copiedImage', () => {
  it('is one picture and nothing else', () => {
    expect(copiedImage(IMG, '')).toEqual({ alt: 'A & B', src: 'https://x.io/shots/my%20cat.jpg?w=2' })
    expect(copiedImage(`<html><body><!--StartFragment--><a href="https://x.io"><img src="a.png" alt="a > b"></a><!--EndFragment--></body></html>`, 'https://x.io/a.png')).toEqual({ alt: 'a > b', src: 'a.png' })
    for (const html of ['', '<p>x</p>', `${IMG}${IMG}`, `<p>words</p>${IMG}`]) expect(copiedImage(html, '')).toBeNull()
    expect(copiedImage(IMG, 'Cell A1')).toBeNull()
  })
})

describe('what a paste brings to a document', () => {
  it('the picture of "Copy image", called after its address', async () => {
    const [given] = (await mediaGiven(transfer({ 'text/html': IMG, 'text/plain': 'https://x.io/shots/my%20cat.jpg?w=2' }, picture()), 'paste'))!
    expect(given).toEqual({ media: { name: 'my cat.png', data: new Uint8Array([1, 2]) }, name: 'my cat.png', alt: 'A & B' })
  })

  it('a screenshot, and a picture whose address names nothing', async () => {
    const pastes: Record<string, string>[] = [{}, { 'text/html': '<img src="data:image/png;base64,AA">' }]
    for (const texts of pastes) {
      const [given] = (await mediaGiven(transfer(texts, picture()), 'paste'))!
      expect(given.name).toMatch(/^Screenshot .*\.png$/)
      expect(given.alt).toMatch(/^Screenshot [\d-]+ at [\d.]+$/)
    }
  })

  it('files copied in the file manager, by their paths, the page having their icon or nothing', async () => {
    mocks.copied = ['/Users/me/a b.v2.png', 'C:\\shots\\c.mp4']
    const files = [
      { media: { path: '/Users/me/a b.v2.png' }, name: 'a b.v2.png', alt: 'a b.v2' },
      { media: { path: 'C:\\shots\\c.mp4' }, name: 'c.mp4', alt: 'c' }
    ]
    expect(await mediaGiven(transfer({ 'text/plain': 'a b.v2.png' }, picture()), 'paste')).toEqual(files)
    expect(await mediaGiven(transfer({}), 'paste')).toEqual(files)
  })

  it.each([
    ['a word', { 'text/plain': 'word' }, []],
    ['rich text with a picture of itself', { 'text/plain': 'A1', 'text/html': '<table><td>A1</table>' }, [picture()]],
    ['the same without markup for the page', { 'text/plain': 'A1', 'text/rtf': 'A1' }, [picture()]],
    ['part of a web page', { 'text/html': '<p>x</p>' }, []],
    ['only rich text', { 'text/rtf': 'A1' }, []],
    ['a piece of a document', { 'text/html': '<p data-pm-slice="1 1 []"><img src="a.png"></p>' }, [picture()]]
  ])('not %s', (_, texts, files) => {
    mocks.copied = ['/a.png']
    expect(mediaGiven(transfer(texts as Record<string, string>, ...files), 'paste')).toBeNull()
    expect(mocks.asked).not.toHaveBeenCalled()
  })
})

describe('what a drop brings to a document', () => {
  it('its files, by path from the disk, whatever the clipboard holds', async () => {
    mocks.copied = ['/other.png']
    expect(await mediaGiven(transfer({}, picture('a.png', '/shots/a.png'), picture('b.png')), 'drop')).toEqual([
      { media: { path: '/shots/a.png' }, name: 'a.png', alt: 'a' },
      { media: { name: 'b.png', data: new Uint8Array([1, 2]) }, name: 'b.png', alt: 'b' }
    ])
    expect(mediaGiven(transfer({}), 'drop')).toBeNull()
    expect(mocks.asked).not.toHaveBeenCalled()
  })
})
