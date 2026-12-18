import { describe, expect, it, vi } from 'vitest'
import { PictureSources } from './picture-sources'

describe('PictureSources', () => {
  it('loads every address from itself without imageSrc', async () => {
    const sources = new PictureSources(undefined)
    expect(sources.known('cid:a')).toBe('cid:a')
    expect(await sources.ask('cid:a')).toBe('cid:a')
  })

  it('asks the app once per address, and tells when one it waited for is known', async () => {
    let answer!: (url: string) => void
    const imageSrc = vi.fn(() => new Promise<string>((resolve) => (answer = resolve)))
    const sources = new PictureSources(imageSrc)
    const found = vi.fn()
    sources.listen(found)
    expect(sources.known('cid:a')).toBeUndefined()
    const first = sources.ask('cid:a')
    const second = sources.ask('cid:a')
    expect(imageSrc).toHaveBeenCalledTimes(1)
    answer('blob:a')
    expect(await first).toBe('blob:a')
    expect(await second).toBe('blob:a')
    expect(sources.known('cid:a')).toBe('blob:a')
    expect(found).toHaveBeenCalledTimes(1)
  })

  it('knows a plain answer at once', () => {
    const sources = new PictureSources((src) => `data:${src}`)
    void sources.ask('a')
    expect(sources.known('a')).toBe('data:a')
  })

  it('loads from its address a picture the app could not answer for', async () => {
    const sources = new PictureSources(() => Promise.reject(new Error('offline')))
    expect(await sources.ask('cid:a')).toBe('cid:a')
    const throwing = new PictureSources(() => {
      throw new Error('no')
    })
    expect(await throwing.ask('cid:b')).toBe('cid:b')
  })

  it('asks the latest imageSrc, and stops telling once asked to', async () => {
    const sources = new PictureSources(async () => 'old')
    sources.follow(async () => 'new')
    const found = vi.fn()
    sources.listen(found)()
    expect(await sources.ask('a')).toBe('new')
    expect(found).not.toHaveBeenCalled()
  })
})
