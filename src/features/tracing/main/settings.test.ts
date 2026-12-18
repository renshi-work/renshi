import { describe, expect, it } from 'vitest'
import { DEFAULT_TRACING, type TracingSettingsPart } from '../shared'
import { NO_PROJECT } from '../../../shared/core/no-project'
import { tracingDestination, tracingProject, tracingSet } from './settings'

const settings = (over: Partial<TracingSettingsPart['tracing']> = {}, projects: TracingSettingsPart['projects'] = {}): TracingSettingsPart => ({
  tracing: { ...DEFAULT_TRACING, ...over },
  projects
})

describe('tracing settings actions', () => {
  it('turns tracing on and picks a tool, keeping each tool its own fields', () => {
    const s = settings({ tools: { langfuse: { project: 'p1' }, phoenix: { url: 'http://phoenix.lan/v1/traces' } } })
    const next = tracingSet(s, { enabled: true, tool: 'phoenix' }).tracing!
    expect(next).toMatchObject({ enabled: true, tool: 'phoenix' })
    expect(next.tools).toEqual(s.tracing.tools)
  })

  it('refuses an unknown tool or scope', () => {
    expect(() => tracingSet(settings(), { tool: 'jaeger' as never })).toThrow('Unknown tracing tool')
    expect(() => tracingSet(settings(), { scope: 'some' as never })).toThrow()
  })

  it("changes one tool's fields and leaves the others' as they were", () => {
    const s = settings({ tools: { langsmith: { url: 'https://eu.api.smith.langchain.com/otel/v1/traces', project: 'renshi' } } })
    const next = tracingDestination(s, 'langfuse', { project: ' p1 ' }).tracing!
    expect(next.tools).toEqual({ langsmith: s.tracing.tools.langsmith, langfuse: { project: 'p1' } })
    const cleared = tracingDestination(s, 'langsmith', { project: '' }).tracing!
    expect(cleared.tools.langsmith).toEqual({ url: 'https://eu.api.smith.langchain.com/otel/v1/traces' })
  })

  it('refuses an address that is not http(s), and takes plain http for any host', () => {
    expect(() => tracingDestination(settings(), 'langfuse', { url: 'cloud.langfuse' })).toThrow('Not a web address.')
    expect(() => tracingDestination(settings(), 'other', { url: 'grpc://collector:4317' })).toThrow('Not a web address.')
    expect(tracingDestination(settings(), 'other', { url: 'http://collector.lan:4318/v1/traces' }).tracing!.tools.other).toEqual({ url: 'http://collector.lan:4318/v1/traces' })
  })

  it('keeps header names only, each once and valid', () => {
    expect(tracingDestination(settings(), 'other', { headers: ['Authorization', ' x-bt-parent '] }).tracing!.tools.other).toEqual({ headers: ['Authorization', 'x-bt-parent'] })
    expect(() => tracingDestination(settings(), 'other', { headers: ['bad name'] })).toThrow('not a header name')
    expect(() => tracingDestination(settings(), 'other', { headers: ['A', 'a'] })).toThrow('once')
  })

  it("sets a project's switch, keeping its other settings", () => {
    const s = settings({}, { '/p': { traced: false, pinned: true } as never })
    expect(tracingProject(s, '/p', true).projects!['/p']).toEqual({ traced: true, pinned: true })
    expect(tracingProject(s, '/p', false).projects!['/p']).toMatchObject({ pinned: true })
    expect(tracingProject(s, '/p', false).projects!['/p'].traced).toBeUndefined()
    expect(() => tracingProject(s, NO_PROJECT, true)).toThrow()
  })
})
