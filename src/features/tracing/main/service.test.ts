import { trace, type ProxyTracerProvider } from '@opentelemetry/api'
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace'
import { describe, expect, it } from 'vitest'
import { NO_PROJECT } from '../../../shared/core/no-project'
import { DEFAULT_TRACING, type TracingSettings, type TracingSettingsPart } from '../shared'
import type { Destination } from './destination'
import { createTracing, type TracingSecrets, type TurnBegin } from './service'

const TURN: TurnBegin = {
  project: '/work/shop',
  agent: 'Claude Code',
  chatId: 'c1',
  chatName: 'Chat 1',
  sessionId: 's1',
  sessionName: 'Fix the login',
  projectName: 'shop',
  words: 'Fix the login with token sk-variable-secret',
  attachments: [],
  secrets: ['sk-variable-secret']
}

function setup(tracing: Partial<TracingSettings> = {}, projects: TracingSettingsPart['projects'] = {}, hang = false) {
  let settings: TracingSettingsPart = { tracing: { ...DEFAULT_TRACING, enabled: true, tool: 'langsmith', ...tracing }, projects }
  const listeners: Array<(s: TracingSettingsPart) => void> = []
  const keys: Record<string, string> = { 'langsmith:apiKey': 'lsv2-key', 'phoenix:apiKey': 'px-key' }
  const secrets: TracingSecrets = {
    get: (id) => keys[id],
    has: (id) => !!keys[id],
    ids: () => Object.keys(keys),
    set: () => {},
    onChange: () => () => {}
  }
  const exported: Array<{ url: string; spans: ReadableSpan[] }> = []
  const exporters: string[] = []
  const service = createTracing({
    settings: () => settings,
    onSettingsChange: (listener) => listeners.push(listener),
    secrets,
    appVersion: '9.9.9',
    changed: () => {},
    heldKeys: () => ['sk-ant-agent-key'],
    exporter: (destination: Destination, record) => {
      exporters.push(destination.url)
      const exporter: SpanExporter = {
        export: (spans, done) => {
          if (hang) return
          exported.push({ url: destination.url, spans })
          record({ ok: true })
          done({ code: 0 })
        },
        shutdown: async () => {},
        forceFlush: () => (hang ? new Promise<void>(() => {}) : Promise.resolve())
      }
      return exporter
    }
  })
  const change = (next: Partial<TracingSettings>, nextProjects = settings.projects) => {
    settings = { tracing: { ...settings.tracing, ...next }, projects: nextProjects }
    listeners.forEach((l) => l(settings))
  }
  const spans = () => exported.flatMap((e) => e.spans)
  return { service, change, exported, exporters, spans }
}

describe('the tracing service', () => {
  it('gives no turn to trace while tracing is off, the tool lacks its key, or the project is not selected', () => {
    expect(setup({ enabled: false }).service.begin(TURN)).toBeUndefined()
    expect(setup({ tool: 'langfuse' }).service.begin(TURN)).toBeUndefined()
    expect(setup({ scope: 'selected' }).service.begin(TURN)).toBeUndefined()
    expect(setup({ scope: 'selected' }, { '/work/shop': { traced: true } }).service.begin(TURN)).toBeDefined()
    expect(setup({ scope: 'selected' }, { '/work/shop': { traced: true } }).service.begin({ ...TURN, project: NO_PROJECT })).toBeUndefined()
  })

  it('sends a turn whole when it ends, secrets and keys masked', async () => {
    const { service, spans } = setup()
    const turn = service.begin({ ...TURN, words: 'Use sk-variable-secret and sk-ant-agent-key and lsv2-key' })!
    turn.item({ id: 'a1', kind: 'assistant', text: 'Done.', ts: 1 })
    expect(spans()).toEqual([])
    turn.end('done')
    await service.flush(1000)
    expect(spans().map((s) => s.name).sort()).toEqual(['chat Claude Code', 'invoke_agent Claude Code'])
    const text = JSON.stringify(spans().map((s) => s.attributes))
    expect(text).not.toContain('sk-variable-secret')
    expect(text).not.toContain('sk-ant-agent-key')
    expect(text).not.toContain('lsv2-key')
    const root = spans().find((s) => !s.parentSpanContext)!
    expect(root.resource.attributes).toMatchObject({ 'service.name': 'renshi', 'service.version': '9.9.9' })
  })

  it('masks the keys saved for the other tracing tools too', async () => {
    const { service, spans } = setup()
    const turn = service.begin({ ...TURN, words: 'The old Phoenix key was px-key' })!
    turn.item({ id: 't1', kind: 'tool', name: 'Bash', input: { command: 'echo px-key' }, output: 'px-key', status: 'done', ts: 1 })
    turn.end('done')
    await service.flush(1000)
    expect(spans().length).toBeGreaterThan(0)
    expect(JSON.stringify(spans().map((s) => s.attributes))).not.toContain('px-key')
  })

  it('does not trace a turn that started before tracing was turned on', async () => {
    const { service, change, spans } = setup({ enabled: false })
    expect(service.begin(TURN)).toBeUndefined()
    change({ enabled: true })
    await service.flush(1000)
    expect(spans()).toEqual([])
  })

  it('drops a turn under way when tracing or its project is turned off', async () => {
    const { service, change, spans } = setup()
    const turn = service.begin(TURN)!
    turn.item({ id: 't1', kind: 'tool', name: 'Read', input: {}, status: 'done', ts: 1 })
    change({ enabled: false })
    turn.end('done')
    await service.flush(1000)
    expect(spans()).toEqual([])

    const selected = setup({ scope: 'selected' }, { '/work/shop': { traced: true } })
    const other = selected.service.begin(TURN)!
    selected.change({}, { '/work/shop': { traced: false } })
    other.end('done')
    await selected.service.flush(1000)
    expect(selected.spans()).toEqual([])
  })

  it('starts a new exporter when the tool changes, dropping the turn under way on the old one', async () => {
    const { service, change, exported, exporters } = setup()
    const first = service.begin(TURN)!
    change({ tool: 'phoenix' })
    first.end('done')
    service.begin(TURN)!.end('done')
    await service.flush(1000)
    expect(exporters).toEqual(['https://api.smith.langchain.com/otel/v1/traces', 'http://localhost:6006/v1/traces'])
    expect(exported.every((e) => e.url === 'http://localhost:6006/v1/traces')).toBe(true)
    expect(exported.flatMap((e) => e.spans)).toHaveLength(1)
  })

  it('ends the open turns as interrupted before it flushes', async () => {
    const { service, spans } = setup()
    service.begin(TURN)
    await service.flush(1000)
    expect(spans()).toHaveLength(1)
    expect(spans()[0].attributes['renshi.stopped']).toBe(true)
  })

  it('returns within its time when the export never ends', async () => {
    const { service } = setup({}, {}, true)
    service.begin(TURN)!.end('done')
    const started = Date.now()
    await service.flush(50)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('never becomes the global tracer provider (Sentry has its own)', async () => {
    const before = (trace.getTracerProvider() as ProxyTracerProvider).getDelegate()
    const { service } = setup()
    service.begin(TURN)!.end('done')
    await service.flush(1000)
    expect((trace.getTracerProvider() as ProxyTracerProvider).getDelegate()).toBe(before)
  })
})
