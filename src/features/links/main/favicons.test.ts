import { describe, expect, it, vi } from 'vitest'
import { faviconFinder, iconLinks, isPrivateHost, sniffImage, type Fetcher } from './favicons'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

describe('iconLinks', () => {
  it("lists the page's icons (rel icon only), small ones first, then SVG, absolute against the page", () => {
    const html = `<head>
      <link rel="stylesheet" href="/a.css">
      <link rel="apple-touch-icon" href="/touch.png" sizes="180x180">
      <link href='/icon.svg' rel="icon">
      <LINK REL="shortcut icon" href=/small.png sizes="32x32">
      <link rel="icon" href="data:image/png;base64,AAA">
      <link rel="icon" href="https://cdn.shop.test/big.png?v=1&amp;x=2">
    </head>`
    expect(iconLinks(html, 'https://shop.test/home')).toEqual([
      'https://shop.test/small.png',
      'https://shop.test/icon.svg',
      'https://cdn.shop.test/big.png?v=1&x=2'
    ])
  })
})

describe('sniffImage', () => {
  it('tells an icon by its first bytes', () => {
    expect(sniffImage(PNG)).toBe('image/png')
    expect(sniffImage(new Uint8Array([0, 0, 1, 0, 1]))).toBe('image/x-icon')
    expect(sniffImage(new TextEncoder().encode('  <svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe('image/svg+xml')
    expect(sniffImage(new TextEncoder().encode('<html>'))).toBeNull()
  })
})

describe('faviconFinder', () => {
  const respond = (body: BodyInit, type: string, url = '') => Object.defineProperty(new Response(body, { headers: { 'content-type': type } }), 'url', { value: url })

  it("fetches the home page's icon without cookies, once per origin", async () => {
    const fetcher = vi.fn<Fetcher>(async (url) =>
      url === 'https://shop.test/'
        ? respond('<link rel="icon" href="/i.png">', 'text/html', 'https://shop.test/')
        : url === 'https://shop.test/i.png'
          ? respond(PNG, 'application/octet-stream')
          : new Response('', { status: 404 })
    )
    const favicon = faviconFinder(fetcher)
    const icon = await favicon('https://shop.test/cart?id=1')
    expect(icon).toBe(`data:image/png;base64,${Buffer.from(PNG).toString('base64')}`)
    expect(fetcher.mock.calls[0][1]).toMatchObject({ credentials: 'omit', redirect: 'manual' })
    expect(await favicon('https://shop.test/other')).toBe(icon)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('falls back to /favicon.ico, and asks nothing for a link that is not a web one', async () => {
    const fetcher = vi.fn<Fetcher>(async (url) => (url.endsWith('/favicon.ico') ? respond(new Uint8Array([0, 0, 1, 0, 9]), 'image/x-icon') : new Response('', { status: 404 })))
    const favicon = faviconFinder(fetcher)
    expect(await favicon('https://docs.test/a')).toMatch(/^data:image\/x-icon;base64,/)
    expect(await favicon('mailto:me@docs.test')).toBeNull()
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['https://docs.test/', 'https://docs.test/favicon.ico'])
  })

  const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } })
  const ICON = (bytes = PNG) => respond(bytes, 'image/png')

  it('never lets a public site send Renshi to a private address, by redirect or by a declared icon', async () => {
    const fetcher = vi.fn<Fetcher>(async (url) =>
      url === 'https://shop.test/'
        ? respond('<link rel="icon" href="http://10.0.0.1/i.png"><link rel="icon" href="/moved.png">', 'text/html')
        : url === 'https://shop.test/moved.png'
          ? redirect('http://192.168.1.1/router.png')
          : url === 'https://shop.test/favicon.ico'
            ? ICON()
            : new Response('', { status: 404 })
    )
    expect(await faviconFinder(fetcher)('https://shop.test/a')).toMatch(/^data:image\/png/)
    const asked = fetcher.mock.calls.map(([url]) => url)
    expect(asked).toEqual(['https://shop.test/', 'https://shop.test/moved.png', 'https://shop.test/favicon.ico'])
  })

  it("follows a site's own redirects, at most 5, and takes its icons against the page it landed on", async () => {
    const fetcher = vi.fn<Fetcher>(async (url) =>
      url === 'https://old.test/'
        ? redirect('https://new.test/home/')
        : url === 'https://new.test/home/'
          ? respond('<link rel="icon" href="i.png">', 'text/html')
          : url === 'https://new.test/home/i.png'
            ? ICON()
            : url.startsWith('https://loop.test/')
              ? redirect(`https://loop.test/${Number(url.split('/').pop() || 0) + 1}`)
              : new Response('', { status: 404 })
    )
    const favicon = faviconFinder(fetcher)
    expect(await favicon('https://old.test/x')).toMatch(/^data:image\/png/)
    expect(await favicon('https://loop.test/')).toBeNull()
    // The home page and its 5 hops, then /favicon.ico and its 5.
    expect(fetcher.mock.calls.filter(([url]) => url.startsWith('https://loop.test/')).length).toBe(12)
  })

  it('still gets the icon of a dev server the user asked for directly, and its own redirects', async () => {
    const fetcher = vi.fn<Fetcher>(async (url) =>
      url === 'http://127.0.0.1:47811/'
        ? redirect('http://localhost:47811/app/')
        : url === 'http://localhost:47811/app/'
          ? respond('<link rel="icon" href="/i.png">', 'text/html')
          : url === 'http://localhost:47811/i.png'
            ? ICON()
            : new Response('', { status: 404 })
    )
    expect(await faviconFinder(fetcher)('http://127.0.0.1:47811/page')).toMatch(/^data:image\/png/)
  })

  it('keeps at most 500 sites, the one asked last dropped last', async () => {
    const fetcher = vi.fn<Fetcher>(async () => ICON())
    const favicon = faviconFinder(fetcher)
    await favicon('https://site0.test/')
    for (let i = 1; i <= 500; i++) {
      await favicon(`https://site${i}.test/`)
      if (i === 250) await favicon('https://site0.test/')
    }
    fetcher.mockClear()
    await favicon('https://site0.test/')
    expect(fetcher).not.toHaveBeenCalled()
    await favicon('https://site1.test/')
    expect(fetcher).toHaveBeenCalled()
  })
})

describe('isPrivateHost', () => {
  it('knows loopback, private and link-local addresses and local names, as written', () => {
    for (const host of ['localhost', 'app.localhost', 'printer.local', '127.0.0.1', '10.2.3.4', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '[::1]', '[fe80::1]', '[fd12::1]', '[::ffff:7f00:1]', '[::ffff:192.168.0.1]']) {
      expect(isPrivateHost(host), host).toBe(true)
    }
    for (const host of ['shop.test', '8.8.8.8', '172.32.0.1', '[2001:db8::1]', 'local.example.com']) expect(isPrivateHost(host), host).toBe(false)
  })
})
