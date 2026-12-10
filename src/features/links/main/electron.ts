import { Readable } from 'node:stream'
import { net } from 'electron'
import { faviconFinder, type Fetcher } from './favicons'

/**
 * A GET on Electron's network stack that hands a redirect back as its 3xx response (with `location`) for the finder to
 * check: `net.fetch` with `redirect: 'manual'` rejects with "Redirect was cancelled" instead. No cookies are sent
 * (`net.request` blocks them unless asked).
 */
const fetchOnce: Fetcher = (url, init) =>
  new Promise<Response>((resolve, reject) => {
    const request = net.request({ url, redirect: 'manual' })
    const signal = init.signal
    const abort = () => {
      request.abort()
      reject(signal?.reason ?? new Error('Aborted'))
    }
    if (signal?.aborted) return abort()
    signal?.addEventListener('abort', abort, { once: true })
    request.on('redirect', (status, _method, location) => {
      request.abort()
      resolve(new Response(null, { status, headers: { location } }))
    })
    request.on('response', (response) => {
      const headers = new Headers()
      for (const [name, value] of Object.entries(response.headers)) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
      const body = Readable.toWeb(response as unknown as Readable) as ReadableStream<Uint8Array>
      resolve(new Response(body, { status: response.statusCode, statusText: response.statusMessage, headers }))
    })
    request.on('error', reject)
    request.end()
  })

/** The site icons main fetches for the renderer (`links.favicon`), through Electron's network stack: the only file of this feature's main side that imports Electron. */
export const favicon = faviconFinder(fetchOnce)
