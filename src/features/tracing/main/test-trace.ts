import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider, type ReadableSpan } from '@opentelemetry/sdk-trace'
import type { Resource } from '@opentelemetry/resources'
import { otelSink } from './otel-sink'
import { startTurnTrace } from './turn-trace'

/** The made-up turn "Send a test trace" sends: one model call and one tool call, named so it is found in the tool. */
export function testTraceSpans(resource: Resource, now: number): ReadableSpan[] {
  const collected = new InMemorySpanExporter()
  const provider = new TracerProvider({ resource, spanProcessors: [new SimpleSpanProcessor({ exporter: collected })] })
  const sink = otelSink(provider.getTracer('renshi'))
  const turn = startTurnTrace(
    sink,
    {
      agent: 'Renshi test trace',
      chatId: `renshi-test-${now}`,
      chatName: 'Renshi test trace',
      sessionId: 'renshi-test',
      sessionName: 'Renshi test trace',
      projectName: 'Renshi',
      words: 'Renshi test trace: is this tool receiving?',
      attachments: [],
      includeContents: true,
      secrets: []
    },
    now - 900
  )
  turn.item({ id: 'answer', kind: 'assistant', text: 'Checking the connection.', ts: now - 800 }, now - 600)
  turn.item({ id: 'call', kind: 'tool', name: 'Read', input: { file: 'README.md' }, status: 'running', ts: now - 500 }, now - 500)
  turn.item({ id: 'call', kind: 'tool', name: 'Read', input: { file: 'README.md' }, status: 'done', output: 'It works.', ts: now - 500 }, now - 200)
  turn.usage({ inputTokens: 12, outputTokens: 8, cacheReadTokens: 0, cacheWriteTokens: 0 })
  turn.end('done', now)
  return collected.getFinishedSpans()
}
