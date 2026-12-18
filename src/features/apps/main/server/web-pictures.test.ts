import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchWebPictures, NOT_A_PICTURE, NOT_AN_ADDRESS, NOT_NEAR, NOT_ON_THE_WEB, pictureName, redirectRefusal, sniffedType, TOO_LARGE, type WebPictureOptions } from './web-pictures'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const GIF = Buffer.from('GIF89a\u0001\u0000\u0001\u0000', 'latin1')

/** What each path of the test server answers. */
const routes: Record<string, (req: IncomingMessage, res: ServerResponse) => void> = {
  '/logo.png': (req, res) => {
    seen.push(req.headers)
    res.writeHead(200, { 'content-type': 'image/png' }).end(PNG)
  },
  '/gone.png': (_req, res) => res.writeHead(404).end(),
  '/page.png': (_req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<html></html>'),
  '/liar.png': (_req, res) => res.writeHead(200, { 'content-type': 'image/png' }).end(GIF),
  '/big.png': (_req, res) => {
    // No length said: the stream is cut at the limit.
    res.writeHead(200, { 'content-type': 'image/png' })
    res.write(PNG)
    res.end(Buffer.alloc(4_000))
  },
  '/said-big.png': (_req, res) => res.writeHead(200, { 'content-type': 'image/png', 'content-length': '20000' }).end(Buffer.alloc(20_000)),
  '/slow.png': () => {
    // Never answers.
  },
  '/to-logo': (_req, res) => res.writeHead(302, { location: '/logo.png' }).end(),
  '/to-intranet': (_req, res) => res.writeHead(302, { location: 'http://intranet.test/logo.png' }).end(),
  '/to-literal': (_req, res) => res.writeHead(302, { location: 'http://127.0.0.1/logo.png' }).end(),
  '/to-file': (_req, res) => res.writeHead(302, { location: 'file:///etc/passwd' }).end(),
  '/loop': (_req, res) => res.writeHead(302, { location: '/loop' }).end()
}
const seen: IncomingMessage['headers'][] = []

let server: Server
let port = 0
beforeAll(async () => {
  server = createServer((req, res) => (routes[req.url ?? ''] ?? ((_q: IncomingMessage, r: ServerResponse) => r.writeHead(404).end()))(req, res))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})
afterAll(() => {
  server.closeAllConnections()
  server.close()
})

/** Names as a resolver would answer them: the test's site on this computer, an intranet's on the network. */
const NAMES: Record<string, string> = { 'logo.test': '127.0.0.1', 'here.test': '127.0.0.1', 'intranet.test': '10.0.0.5' }
const lookup: WebPictureOptions['lookup'] = (hostname, _options, callback) => {
  const address = NAMES[hostname]
  if (!address) return callback(Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), { code: 'ENOTFOUND' }), [])
  callback(null, [{ address, family: 4 }])
}
/** The test's own site is let through (it lives on this computer); anything else of this computer or network is not. */
const site: WebPictureOptions = { lookup, refuse: (address) => address !== '127.0.0.1', timeoutMs: 2_000 }
const at = (path: string) => `http://logo.test:${port}${path}`

describe('the pictures of a paste, fetched by main', () => {
  it('fetches a picture, its name from its address, sending no key, cookie or referrer', async () => {
    const [result] = await fetchWebPictures([at('/logo.png')], site)
    expect(result).toEqual({ url: at('/logo.png'), ok: true, name: 'logo.png', type: 'image/png', data: PNG.toString('base64') })
    expect(seen.at(-1)?.accept).toBe('image/png, image/jpeg, image/gif, image/webp')
    for (const header of ['cookie', 'referer', 'authorization']) expect(seen.at(-1)?.[header]).toBeUndefined()
  })

  it('answers each address in the order asked, a redirect followed', async () => {
    const results = await fetchWebPictures([at('/gone.png'), at('/to-logo'), at('/logo.png')], site)
    expect(results.map((r) => r.ok)).toEqual([false, true, true])
    expect(results[0]).toEqual({ url: at('/gone.png'), ok: false, error: 'logo.test answered 404.' })
  })

  it('refuses other schemes, credentials and keys in the address', async () => {
    const results = await fetchWebPictures(['file:///etc/passwd', 'data:image/png;base64,AA==', 'ftp://logo.test/a.png', `http://me:pw@logo.test:${port}/logo.png`, 'https://logo.test/{{KEY}}.png', 'https://logo.test/%7B%7BKEY%7D%7D.png', 'not an address'], site)
    expect(results.map((r) => !r.ok && r.error)).toEqual([NOT_ON_THE_WEB, NOT_ON_THE_WEB, NOT_ON_THE_WEB, NOT_AN_ADDRESS, NOT_AN_ADDRESS, NOT_AN_ADDRESS, NOT_AN_ADDRESS])
  })

  it('refuses this computer and its network, given as an address or by a name resolving there', async () => {
    const results = await fetchWebPictures(
      [`http://127.0.0.1:${port}/logo.png`, `http://[::1]:${port}/logo.png`, 'http://10.0.0.5/logo.png', 'http://93.184.216.34/logo.png', `http://intranet.test:${port}/logo.png`],
      site
    )
    expect(results.map((r) => !r.ok && r.error)).toEqual([NOT_NEAR, NOT_NEAR, NOT_NEAR, NOT_NEAR, NOT_NEAR])
    // By default this computer is refused too: the test's own site, by its name.
    const [here] = await fetchWebPictures([`http://here.test:${port}/logo.png`], { lookup, timeoutMs: 2_000 })
    expect(here).toEqual({ url: `http://here.test:${port}/logo.png`, ok: false, error: NOT_NEAR })
  })

  it('refuses a redirect to the network, to an address, to another scheme, down to http, or past five', async () => {
    const results = await fetchWebPictures([at('/to-intranet'), at('/to-literal'), at('/to-file'), at('/loop')], site)
    expect(results.map((r) => !r.ok && r.error)).toEqual([NOT_NEAR, NOT_NEAR, NOT_ON_THE_WEB, 'logo.test sent the picture somewhere it cannot be fetched from.'])
    expect(redirectRefusal(new URL('https://a.example/x.png'), new URL('http://a.example/x.png'))).toBe('a.example sent the picture somewhere it cannot be fetched from.')
    expect(redirectRefusal(new URL('http://a.example/x.png'), new URL('https://cdn.example/x.png'))).toBeUndefined()
  })

  it('refuses more than the limit, said or streamed', async () => {
    const results = await fetchWebPictures([at('/said-big.png'), at('/big.png')], { ...site, maxBytes: 1_000 })
    expect(results.map((r) => !r.ok && r.error)).toEqual([TOO_LARGE, TOO_LARGE])
  })

  it('refuses what is not one of the four types, or whose bytes say another', async () => {
    const results = await fetchWebPictures([at('/page.png'), at('/liar.png')], site)
    expect(results.map((r) => !r.ok && r.error)).toEqual([NOT_A_PICTURE, NOT_A_PICTURE])
  })

  it('gives up on a site that does not answer in time', async () => {
    const started = Date.now()
    const [result] = await fetchWebPictures([at('/slow.png')], { ...site, timeoutMs: 300 })
    expect(result).toEqual({ url: at('/slow.png'), ok: false, error: 'logo.test did not answer.' })
    expect(Date.now() - started).toBeLessThan(2_000)
  })

  it("knows each type by its first bytes, and a picture's name", () => {
    expect(sniffedType(PNG)).toBe('image/png')
    expect(sniffedType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(sniffedType(GIF)).toBe('image/gif')
    expect(sniffedType(Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ', 'latin1'))).toBe('image/webp')
    expect(sniffedType(Buffer.from('<svg'))).toBeUndefined()
    expect(pictureName(new URL('https://harbourline.example/brand/harbourline%20logo.png?v=2'))).toBe('harbourline logo.png')
    expect(pictureName(new URL('https://harbourline.example/'))).toBe('harbourline.example')
  })
})
