import { describe, expect, it } from 'vitest'
import { DEFAULT_TRACING, type TracingSettings } from '../shared'
import { tracingDestinationOf, tracingKeys } from './destination'

const tracing = (over: Partial<TracingSettings>): TracingSettings => ({ ...DEFAULT_TRACING, ...over })
const keys = (saved: Record<string, string>) => (id: string) => saved[id]

describe('tracingDestinationOf', () => {
  it('signs Langfuse in with its secret key as a bearer, its project id and the ingestion version', () => {
    const d = tracingDestinationOf(tracing({ tool: 'langfuse', tools: { langfuse: { project: 'proj-1' } } }), keys({ 'langfuse:secretKey': 'sk-lf-test' }))!
    expect(d.url).toBe('https://cloud.langfuse.com/api/public/otel/v1/traces')
    expect(d.headers()).toEqual({ Authorization: 'Bearer sk-lf-test', 'langfuse-project-id': 'proj-1', 'x-langfuse-ingestion-version': '4' })
  })

  it('signs LangSmith in with x-api-key, its project only when filled in', () => {
    const without = tracingDestinationOf(tracing({ tool: 'langsmith' }), keys({ 'langsmith:apiKey': 'lsv2_test' }))!
    expect(without.headers()).toEqual({ 'x-api-key': 'lsv2_test' })
    const withProject = tracingDestinationOf(tracing({ tool: 'langsmith', tools: { langsmith: { project: 'renshi' } } }), keys({ 'langsmith:apiKey': 'lsv2_test' }))!
    expect(withProject.headers()).toEqual({ 'x-api-key': 'lsv2_test', 'Langsmith-Project': 'renshi' })
  })

  it('sends Phoenix no header without a key, a bearer with one', () => {
    expect(tracingDestinationOf(tracing({ tool: 'phoenix' }), keys({}))!.headers()).toEqual({})
    expect(tracingDestinationOf(tracing({ tool: 'phoenix' }), keys({ 'phoenix:apiKey': 'px' }))!.headers()).toEqual({ Authorization: 'Bearer px' })
  })

  it("sends Other's named headers with their saved values, skipping one without a value", () => {
    const t = tracing({ tool: 'other', tools: { other: { url: 'https://collector.test/v1/traces', headers: ['Authorization', 'x-bt-parent'] } } })
    expect(tracingDestinationOf(t, keys({ 'other:header:Authorization': 'Bearer b' }))!.headers()).toEqual({ Authorization: 'Bearer b' })
  })

  it('is not configured while a required key, project or address is missing', () => {
    expect(tracingDestinationOf(tracing({ tool: 'langfuse', tools: { langfuse: { project: 'p' } } }), keys({}))).toBeUndefined()
    expect(tracingDestinationOf(tracing({ tool: 'langfuse' }), keys({ 'langfuse:secretKey': 'sk' }))).toBeUndefined()
    expect(tracingDestinationOf(tracing({ tool: 'langsmith' }), keys({}))).toBeUndefined()
    expect(tracingDestinationOf(tracing({ tool: 'other' }), keys({}))).toBeUndefined()
  })

  it('reads a key again on each send', () => {
    const saved: Record<string, string> = { 'langsmith:apiKey': 'old' }
    const d = tracingDestinationOf(tracing({ tool: 'langsmith' }), keys(saved))!
    saved['langsmith:apiKey'] = 'new'
    expect(d.headers()['x-api-key']).toBe('new')
  })

  it("lists the tool picked's keys to mask", () => {
    const saved = { 'langsmith:apiKey': 'ls', 'langfuse:secretKey': 'lf' }
    expect(tracingKeys(tracing({ tool: 'langsmith' }), keys(saved), Object.keys(saved))).toEqual(['ls'])
  })
})
