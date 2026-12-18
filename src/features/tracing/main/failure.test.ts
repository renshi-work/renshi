import { describe, expect, it } from 'vitest'
import { tracingFailure, tracingWhere } from './failure'

const URL = 'https://cloud.langfuse.com/api/public/otel/v1/traces?x=1'
const http = (code: number, message: string) => Object.assign(new Error(message), { code })
const network = (code: string) => Object.assign(new Error(`connect ${code} 127.0.0.1:6006`), { code })

describe('tracingFailure', () => {
  it('reads 401 and 403 as refused keys, 404 as no traces there, other statuses as an answer', () => {
    expect(tracingFailure(http(401, 'Unauthorized'), URL)).toEqual({ kind: 'refused', status: 401, statusText: 'Unauthorized', where: 'cloud.langfuse.com/api/public/otel/v1/traces' })
    expect(tracingFailure(http(403, 'Forbidden'), URL).kind).toBe('refused')
    expect(tracingFailure(http(404, 'Not Found'), URL)).toMatchObject({ kind: 'not-found', status: 404 })
    expect(tracingFailure(http(500, 'Internal Server Error'), URL)).toMatchObject({ kind: 'answered', status: 500, statusText: 'Internal Server Error' })
  })

  it('reads a refused connection and a time-out as unreachable', () => {
    expect(tracingFailure(network('ECONNREFUSED'), 'http://localhost:6006/v1/traces')).toEqual({ kind: 'unreachable', statusText: 'Connection refused', where: 'localhost:6006/v1/traces' })
    expect(tracingFailure(new Error('Request timed out'), URL)).toMatchObject({ kind: 'unreachable', statusText: 'Timed out' })
    expect(tracingFailure(network('ENOTFOUND'), URL)).toMatchObject({ kind: 'unreachable', statusText: 'Host not found' })
  })

  it('never names a query or a header', () => {
    expect(tracingWhere('https://user:pw@host.test/v1/traces?token=t')).toBe('host.test/v1/traces')
    expect(JSON.stringify(tracingFailure(http(401, 'Unauthorized'), 'https://host.test/v1/traces?api_key=k'))).not.toContain('k"')
  })
})
