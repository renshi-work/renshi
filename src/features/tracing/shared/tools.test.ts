import { describe, expect, it } from 'vitest'
import { DEFAULT_TRACING, destinationUrl, normalizeTracing, tracingMissing, tracingSite } from './tools'

describe('tracingSite', () => {
  it("is the address's origin, LangSmith's api. dropped", () => {
    expect(tracingSite('langfuse', 'https://cloud.langfuse.com/api/public/otel/v1/traces')).toBe('https://cloud.langfuse.com')
    expect(tracingSite('langfuse', 'https://us.cloud.langfuse.com/api/public/otel/v1/traces')).toBe('https://us.cloud.langfuse.com')
    expect(tracingSite('langsmith', 'https://api.smith.langchain.com/otel/v1/traces')).toBe('https://smith.langchain.com')
    expect(tracingSite('langsmith', 'https://eu.api.smith.langchain.com/otel/v1/traces')).toBe('https://eu.smith.langchain.com')
    expect(tracingSite('phoenix', 'http://localhost:6006/v1/traces')).toBe('http://localhost:6006')
  })

  it('is undefined for Other and for an address that is not a web one', () => {
    expect(tracingSite('other', 'https://api.braintrust.dev/otel/v1/traces')).toBeUndefined()
    expect(tracingSite('langfuse', 'cloud.langfuse')).toBeUndefined()
    expect(tracingSite('langfuse', 'file:///etc/passwd')).toBeUndefined()
  })
})

describe('tracingMissing', () => {
  const none = () => false
  const all = () => true

  it('names the first thing a tool lacks', () => {
    expect(tracingMissing('langfuse', undefined, none)).toBe('project')
    expect(tracingMissing('langfuse', { project: 'p1' }, none)).toBe('key')
    expect(tracingMissing('langfuse', { project: 'p1' }, (id) => id === 'langfuse:secretKey')).toBeNull()
    expect(tracingMissing('langsmith', undefined, none)).toBe('key')
    expect(tracingMissing('langsmith', undefined, all)).toBeNull()
    expect(tracingMissing('phoenix', undefined, none)).toBeNull()
    expect(tracingMissing('other', undefined, all)).toBe('url')
    expect(tracingMissing('other', { url: 'https://example.test/v1/traces' }, none)).toBeNull()
  })

  it('uses the default address when none is saved', () => {
    expect(destinationUrl('phoenix', {})).toBe('http://localhost:6006/v1/traces')
    expect(destinationUrl('phoenix', { url: 'http://phoenix.lan/v1/traces' })).toBe('http://phoenix.lan/v1/traces')
  })
})

describe('normalizeTracing', () => {
  it('falls back to the defaults for anything it does not know', () => {
    expect(normalizeTracing(undefined)).toEqual(DEFAULT_TRACING)
    expect(normalizeTracing('on')).toEqual(DEFAULT_TRACING)
    expect(normalizeTracing({ enabled: 'yes', tool: 'jaeger', scope: 'some', includeContents: 1, tools: [] })).toEqual(DEFAULT_TRACING)
  })

  it('keeps what it knows, and drops header names HTTP would refuse', () => {
    const saved = { enabled: true, tool: 'other', scope: 'selected', includeContents: false, tools: { other: { url: 'https://x.test', headers: ['Authorization', 'bad name', 3] }, jaeger: { url: 'x' } } }
    expect(normalizeTracing(saved)).toEqual({ enabled: true, tool: 'other', scope: 'selected', includeContents: false, tools: { other: { url: 'https://x.test', headers: ['Authorization'] } } })
  })
})
