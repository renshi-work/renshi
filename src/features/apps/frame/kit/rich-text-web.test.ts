import { describe, expect, it, vi } from 'vitest'
import type { WebPictureResult } from '../../shared/frame'
import { base64Bytes, pastedWebPictures, WEB_PICTURES_NOT_FETCHED, webPictureName, WebPictures, webPicturesOnPaste, type WebPicturesHost } from './rich-text-web'

const PNG = 'iVBORw0KGgo=' // a few bytes, base64

function hostOf(over: Partial<WebPicturesHost> = {}) {
  const order: string[] = []
  const host: WebPicturesHost = {
    fetch: vi.fn(async (urls: string[]): Promise<WebPictureResult[]> => {
      order.push('fetch')
      return urls.map((url) => (url.includes('gone') ? { url, ok: false, error: 'cdn.test answered 404.' } : { url, ok: true, name: webPictureName(url), type: 'image/png', data: PNG }))
    }),
    press: vi.fn(async () => {
      order.push('press')
      return 'grant-1'
    }),
    add: vi.fn(async (picture: { name: string }) => `/files/${picture.name}`),
    accept: ['image/png', 'image/jpeg'],
    maxBytes: 1024,
    swap: vi.fn(),
    changed: vi.fn(),
    settled: vi.fn(),
    ...over
  }
  return { host, order }
}

describe('what a paste’s web pictures become', () => {
  it('an email’s text fetches them with `web`, leaves them out without it (as before), others keep them', () => {
    expect(webPicturesOnPaste('mail', 'html', { web: true })).toBe('fetch')
    expect(webPicturesOnPaste('signature', 'html', { web: true })).toBe('fetch')
    expect(webPicturesOnPaste('mail', 'html', {})).toBe('leave-out')
    expect(webPicturesOnPaste('mail', 'html', { web: false })).toBe('leave-out')
    expect(webPicturesOnPaste('mail', 'markdown', { web: true })).toBe('leave-out')
    expect(webPicturesOnPaste('notes', 'html', { web: true })).toBeNull()
    expect(webPicturesOnPaste('mail', 'html', undefined)).toBeNull()
  })
})

describe('pastedWebPictures', () => {
  it('finds each http(s) picture once, entities read, and none in a piece of the editor’s own', () => {
    const html = `<p><img src="https://cdn.test/logo.png?a=1&amp;b=2"><img src='http://x.test/b.gif'><img src=https://cdn.test/logo.png?a=1&amp;b=2><img src="data:image/png;base64,AA"><img src="cid:x"></p>`
    expect(pastedWebPictures(html)).toEqual(['https://cdn.test/logo.png?a=1&b=2', 'http://x.test/b.gif'])
    expect(pastedWebPictures('<p data-pm-slice="1 1 []"><img src="https://cdn.test/a.png"></p>')).toEqual([])
  })

  it('names a picture by its file, else its host', () => {
    expect(webPictureName('https://cdn.test/img/harbour%20line.png?x=1')).toBe('harbour line.png')
    expect(webPictureName('https://cdn.test/')).toBe('cdn.test')
    expect(base64Bytes('iVBORw0KGgo=')).toBe(8)
  })
})

describe('WebPictures', () => {
  it('asks the press and the fetch at once, shows each adding, keeps each with the grant and swaps its address', async () => {
    const { host, order } = hostOf()
    const web = new WebPictures(host)
    const run = web.start(['https://cdn.test/a.png', 'https://cdn.test/a.png', ' https://cdn.test/b.png '])
    // Both asked in the caller's task, before anything is awaited.
    expect(order).toEqual(['press', 'fetch'])
    expect(host.fetch).toHaveBeenCalledWith(['https://cdn.test/a.png', 'https://cdn.test/b.png'])
    expect(web.look('https://cdn.test/a.png')).toBe('adding')
    expect(web.busy()).toBe(true)
    expect(await run).toEqual([])
    expect(host.add).toHaveBeenNthCalledWith(1, { name: 'a.png', type: 'image/png', data: PNG }, 'grant-1')
    expect(host.swap).toHaveBeenCalledWith('https://cdn.test/a.png', '/files/a.png')
    expect(host.swap).toHaveBeenCalledWith('https://cdn.test/b.png', '/files/b.png')
    expect(web.look('https://cdn.test/a.png')).toBeUndefined()
    expect(web.busy()).toBe(false)
    expect(host.settled).toHaveBeenCalledWith([])
  })

  it('leaves one not fetched, refused or rejected at its address, failed, and tells the app', async () => {
    const { host } = hostOf({
      fetch: async (urls) => urls.map((url): WebPictureResult => (url.includes('gone') ? { url, ok: false, error: 'cdn.test answered 404.' } : url.includes('gif') ? { url, ok: true, name: 'a.gif', type: 'image/gif', data: PNG } : { url, ok: true, name: 'big.png', type: 'image/png', data: 'A'.repeat(2000) })),
      add: async () => {
        throw new Error('Mail could not keep it.')
      }
    })
    const web = new WebPictures(host)
    const failed = await web.start(['https://cdn.test/gone.png', 'https://cdn.test/a.gif', 'https://cdn.test/big.png'])
    expect(failed).toEqual([
      { src: 'https://cdn.test/gone.png', name: 'gone.png', error: 'cdn.test answered 404.' },
      { src: 'https://cdn.test/a.gif', name: 'a.gif', error: 'Only PNG and JPEG pictures.' },
      { src: 'https://cdn.test/big.png', name: 'big.png', error: expect.stringContaining('larger than') }
    ])
    expect(web.look('https://cdn.test/gone.png')).toBe('failed')
    expect(host.swap).not.toHaveBeenCalled()
    expect(host.settled).toHaveBeenCalledWith(failed)

    const { host: rejecting } = hostOf({ add: async () => Promise.reject(new Error('Mail could not keep it.')) })
    expect(await new WebPictures(rejecting).start(['https://cdn.test/a.png'])).toEqual([{ src: 'https://cdn.test/a.png', name: 'a.png', error: 'Mail could not keep it.' }])
  })

  it('reads a refused fetch as every picture not fetched, and still tries again later', async () => {
    let refuse = true
    const { host } = hostOf({ fetch: vi.fn(async (urls: string[]) => (refuse ? Promise.reject(new Error('needs-press')) : urls.map((url): WebPictureResult => ({ url, ok: true, name: 'a.png', type: 'image/png', data: PNG })))) })
    const web = new WebPictures(host)
    expect(await web.start(['https://cdn.test/a.png'])).toEqual([{ src: 'https://cdn.test/a.png', name: 'a.png', error: WEB_PICTURES_NOT_FETCHED }])
    refuse = false
    expect(await web.start(['https://cdn.test/a.png'])).toEqual([])
    expect(web.look('https://cdn.test/a.png')).toBeUndefined()
  })

  it('asks nothing for pictures already being added, and settles at once', async () => {
    const { host } = hostOf()
    const web = new WebPictures(host)
    const first = web.start(['https://cdn.test/a.png'])
    expect(await web.start(['https://cdn.test/a.png'])).toEqual([])
    expect(host.fetch).toHaveBeenCalledTimes(1)
    await first
  })
})
