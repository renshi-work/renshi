import { webAddress, type TracingFailure } from '../shared'

/** The network errors that mean the address could not be reached, in words. */
const NETWORK: Record<string, string> = {
  ECONNREFUSED: 'Connection refused',
  ECONNRESET: 'Connection reset',
  ENOTFOUND: 'Host not found',
  EAI_AGAIN: 'Host not found',
  ETIMEDOUT: 'Timed out',
  ENETUNREACH: 'Network unreachable',
  EHOSTUNREACH: 'Host unreachable',
  EPIPE: 'Connection closed'
}

/** host[:port][/path] of the address: where the status line says it went, never a header or a query. */
export function tracingWhere(url: string): string {
  const address = webAddress(url)
  if (!address) return url
  const path = address.pathname === '/' ? '' : address.pathname
  return `${address.host}${path}`
}

/**
 * Why an export failed, from what the OTLP exporter reports: an `OTLPExporterError` carries the HTTP status in `code`
 * and the status text in `message`; a network error its `code` (ECONNREFUSED…); a time-out "Request timed out".
 */
export function tracingFailure(error: unknown, url: string): TracingFailure {
  const where = tracingWhere(url)
  const e = (error && typeof error === 'object' ? error : {}) as { code?: unknown; message?: unknown; cause?: unknown }
  const message = typeof e.message === 'string' ? e.message : ''
  if (typeof e.code === 'number') {
    const status = e.code
    const statusText = message || undefined
    if (status === 401 || status === 403) return { kind: 'refused', status, statusText, where }
    if (status === 404) return { kind: 'not-found', status, statusText, where }
    return { kind: 'answered', status, statusText, where }
  }
  const code = typeof e.code === 'string' ? e.code : undefined
  if (code && NETWORK[code]) return { kind: 'unreachable', statusText: NETWORK[code], where }
  if (/timed out|timeout/i.test(message)) return { kind: 'unreachable', statusText: 'Timed out', where }
  if (e.cause) return tracingFailure(e.cause, url)
  // A busy tool (429, 502, 503, 504) retried until the time ran out: the exporter keeps no status for it.
  if (/retryable/i.test(message)) return { kind: 'answered', statusText: 'Busy, try again later', where }
  return { kind: 'unreachable', statusText: code ?? (message || 'No answer'), where }
}
