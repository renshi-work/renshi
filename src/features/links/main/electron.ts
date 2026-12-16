import { Readable } from 'node:stream'
import { net } from 'electron'
import { faviconFinder } from './favicons'
import { checkedGet, type Fetcher } from './web-get'

/** Statuses a `Response` takes no body with. */
const NO_BODY = new Set([204, 205, 304])

/**
 * A GET on Electron's network stack that hands a redirect back as its 3xx response (with `location`) for `checkedGet`
 * to check: `net.fetch` with `redirect: 'manual'` rejects with "Redirect was cancelled" instead. No cookies are sent
 * (`net.request` blocks them unless asked).
 */
const fetchOnce: Fetcher = (url, init) =>
  new Promise<Response>((resolve, reject) => {
    const request = net.request({ url, redirect: 'manual' })
    new Headers(init.headers).forEach((value, name) => request.setHeader(name, value))
    const signal = init.signal
    const abort = () => {
      request.abort()
      reject(signal?.reason ?? new Error('Aborted'))
    }
    if (signal?.aborted) return abort()
    signal?.addEventListener('abort', abort, { once: true })
    /** A site may answer what a `Response` cannot hold (status 999, a broken header): no answer then, rather than an error nobody catches. */
    const answer = (make: () => Response) => {
      try {
        resolve(make())
      } catch (err) {
        reject(err)
        request.abort()
      }
    }
    request.on('redirect', (status, _method, location) => {
      request.abort()
      answer(() => new Response(null, { status, headers: { location } }))
    })
    request.on('response', (response) =>
      answer(() => {
        const headers = new Headers()
        for (const [name, value] of Object.entries(response.headers)) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
        const body = NO_BODY.has(response.statusCode) ? null : (Readable.toWeb(response as unknown as Readable) as ReadableStream<Uint8Array>)
        return new Response(body, { status: response.statusCode, statusText: response.statusMessage, headers })
      })
    )
    request.on('error', reject)
    request.end()
  })

/** The site icons main fetches for the renderer (`links.favicon`). This file alone of the feature's main side imports Electron. */
export const favicon = faviconFinder(fetchOnce)

/**
 * A GET of any web address for another feature (a picture the user adds to a document), through the same checks; null when
 * a site sends Renshi where it may not go. Aborting `signal` stops the request, its body too.
 */
export const webGet = async (url: string, init: { headers: Record<string, string>; signal: AbortSignal }): Promise<Response | null> =>
  (await checkedGet(fetchOnce, url, () => init))?.response ?? null
