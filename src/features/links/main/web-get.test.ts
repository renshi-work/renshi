import { describe, expect, it, vi } from 'vitest'
import { checkedGet, isPrivateHost, type Fetcher } from './web-get'

describe('checkedGet', () => {
  const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } })
  const init = () => ({ headers: { Accept: 'image/png' } })

  it('asks without cookies, at each hop of a redirect, and says where the answer came from', async () => {
    const fetcher = vi.fn<Fetcher>(async (url) => (url === 'https://a.test/x' ? redirect('/y') : new Response('here')))
    const found = await checkedGet(fetcher, 'https://a.test/x', init)
    expect(found?.url).toBe('https://a.test/y')
    expect(await found?.response.text()).toBe('here')
    expect(fetcher).toHaveBeenCalledTimes(2)
    for (const [, sent] of fetcher.mock.calls) expect(sent).toEqual({ credentials: 'omit', redirect: 'manual', headers: { Accept: 'image/png' } })
  })

  it('never goes from a public site to a private address or out of the web, nor round in circles', async () => {
    for (const to of ['http://127.0.0.1/a.png', 'http://[::1]/', 'http://router.local/', 'file:///etc/passwd', 'data:image/png;base64,AA']) {
      const fetcher = vi.fn<Fetcher>(async () => redirect(to))
      expect(await checkedGet(fetcher, 'https://a.test/', init), to).toBeNull()
      expect(fetcher).toHaveBeenCalledTimes(1)
    }
    const loop = vi.fn<Fetcher>(async (url) => redirect(url))
    expect(await checkedGet(loop, 'https://a.test/', init)).toBeNull()
    expect(loop).toHaveBeenCalledTimes(6)
  })

  it("follows a dev server's own redirects on this computer", async () => {
    const fetcher = vi.fn<Fetcher>(async (url) => (url.includes('127.0.0.1') ? redirect('http://localhost:3000/a.png') : new Response('x')))
    expect((await checkedGet(fetcher, 'http://127.0.0.1:3000/', init))?.url).toBe('http://localhost:3000/a.png')
  })

  it('hands back an answer that failed', async () => {
    expect((await checkedGet(async () => new Response('', { status: 404 }), 'https://a.test/', init))?.response.status).toBe(404)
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
