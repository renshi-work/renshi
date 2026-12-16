import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'

/**
 * A file as an answer of one of Renshi's own schemes (`renshi-artifact:`, `renshi-app:`), whole or the range asked for, so a
 * player can seek. The caller checked the path and says the type: `nosniff` keeps the window to it.
 */
export async function serveFile(request: Request, path: string, type: string, extra: Record<string, string> = {}): Promise<Response> {
  const fail = (status: number) => new Response(null, { status })
  const info = await stat(path).catch(() => null)
  if (!info?.isFile()) return fail(404)

  const size = info.size
  const headers: Record<string, string> = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', ...extra }
  const body = (start: number, end: number) =>
    Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream<Uint8Array>

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range')?.trim() ?? '')
  if (!range || (!range[1] && !range[2])) {
    if (!size) return new Response(null, { status: 200, headers: { ...headers, 'Content-Length': '0' } })
    return new Response(body(0, size - 1), { status: 200, headers: { ...headers, 'Content-Length': String(size) } })
  }
  let start: number
  let end: number
  if (!range[1]) {
    // "bytes=-500": the last 500 bytes.
    start = Math.max(0, size - Number(range[2]))
    end = size - 1
  } else {
    start = Number(range[1])
    end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
  }
  return new Response(body(start, end), {
    status: 206,
    headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) }
  })
}
