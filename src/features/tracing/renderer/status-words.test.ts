import { describe, expect, it } from 'vitest'
import { DEFAULT_TRACING, type TracingSettings, type TracingState } from '../shared'
import { tracingStatusLine } from './status-words'

const tracing = (over: Partial<TracingSettings> = {}): TracingSettings => ({ ...DEFAULT_TRACING, tool: 'langfuse', tools: { langfuse: { project: 'p1' } }, ...over })
const state = (over: Partial<TracingState> = {}): TracingState => ({ configured: true, secrets: ['langfuse:secretKey'], testing: false, ...over })
const NOW = Date.UTC(2026, 11, 18, 12)

describe('tracingStatusLine', () => {
  it('names what is missing first', () => {
    expect(tracingStatusLine(tracing(), state({ secrets: [] }), NOW)).toEqual({ dot: 'off', words: 'No key yet' })
    expect(tracingStatusLine(tracing({ tools: {} }), state(), NOW)).toEqual({ dot: 'off', words: 'No Project ID yet' })
    expect(tracingStatusLine(tracing({ tool: 'other' }), state(), NOW)).toEqual({ dot: 'off', words: 'No address yet' })
  })

  it('says a test is on its way, then what came back', () => {
    expect(tracingStatusLine(tracing(), state({ testing: true }), NOW).words).toBe('Sending a test trace…')
    expect(tracingStatusLine(tracing(), state(), NOW)).toEqual({ dot: 'off', words: 'Not tested yet' })
    expect(tracingStatusLine(tracing(), state({ status: { ok: true, at: NOW, test: true, ms: 212 } }), NOW)).toEqual({ dot: 'ok', words: 'Test trace received · 212 ms' })
    expect(tracingStatusLine(tracing(), state({ status: { ok: true, at: NOW - 2 * 60_000 } }), NOW)).toEqual({ dot: 'ok', words: 'Receiving · last trace 2 min ago' })
  })

  it('puts a failure in plain words, then the tool’s own answer', () => {
    const failed = (failure: NonNullable<TracingState['status']>['failure']) => tracingStatusLine(tracing(), state({ status: { ok: false, at: NOW, failure } }), NOW)
    expect(failed({ kind: 'refused', status: 401, statusText: 'Unauthorized', where: 'cloud.langfuse.com' })).toEqual({
      dot: 'error',
      words: 'Langfuse refused the keys',
      detail: '401 Unauthorized · cloud.langfuse.com'
    })
    expect(failed({ kind: 'not-found', status: 404, statusText: 'Not Found', where: 'cloud.langfuse.com/api/public' }).words).toBe('Nothing takes traces at this address')
    expect(failed({ kind: 'unreachable', statusText: 'Connection refused', where: 'localhost:6006/v1/traces' })).toEqual({
      dot: 'error',
      words: 'Could not reach localhost:6006',
      detail: 'Connection refused'
    })
    expect(failed({ kind: 'answered', status: 500, statusText: 'Internal Server Error', where: 'h' }).words).toBe('Langfuse answered 500')
  })
})
