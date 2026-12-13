import { describe, expect, it } from 'vitest'
import type { TranscriptItem } from '../../../shared/core/transcript'
import { chatTrace, compactTimeline, MAX_PAUSE, MAX_VALUE, type ChatTraceOptions, type FeedbackSpan } from './chat-trace'

const OPTIONS: ChatTraceOptions = { conversationId: 'fb_1', agent: 'Claude Code', model: 'claude-opus-5-5', redact: (t) => t.replaceAll('/Users/ana', '~'), attachmentTitle: () => 'login.png', now: 99_000 }

const user = (ts: number, text: string): TranscriptItem => ({ id: `u${ts}`, kind: 'user', text, ts })
const reply = (ts: number, text: string): TranscriptItem => ({ id: `a${ts}`, kind: 'assistant', text, ts })
const end = (ts: number, stopped?: true): TranscriptItem => ({ id: `e${ts}`, kind: 'turn-end', ts, ...(stopped ? { stopped } : {}) })
const tool = (ts: number, name: string, more: Partial<Extract<TranscriptItem, { kind: 'tool' }>> = {}): TranscriptItem => ({
  id: `t${ts}`,
  kind: 'tool',
  name,
  input: { file_path: '/Users/ana/app/a.ts' },
  status: 'done',
  output: 'ok',
  ts,
  ...more
})

const messages = (span: FeedbackSpan, key: 'gen_ai.input.messages' | 'gen_ai.output.messages') => {
  const value = span.attributes[key]
  return typeof value === 'string' ? JSON.parse(value) : undefined
}

describe('chatTrace', () => {
  it('makes a turn per user message, a chat span per reply and a tool span per call, in seconds', () => {
    const { conversationId, spans } = chatTrace([user(1000, 'Fix the login'), reply(2000, 'Looking.'), tool(3000, 'Read'), reply(5000, 'Fixed.'), end(6000)], OPTIONS)
    expect(conversationId).toBe('fb_1')
    expect(spans).toHaveLength(1)
    const [turn] = spans
    expect([turn.name, turn.op, turn.start, turn.end]).toEqual(['invoke_agent Claude Code', 'gen_ai.invoke_agent', 1, 6])
    expect(turn.children.map((c) => [c.op, c.start, c.end])).toEqual([
      ['gen_ai.chat', 2, 3],
      ['gen_ai.execute_tool', 3, 5],
      ['gen_ai.chat', 5, 6]
    ])
    const [first, call, last] = turn.children
    // The turn's first model span carries the user's message; Sentry builds its turns from them.
    expect(messages(first, 'gen_ai.input.messages')).toEqual([{ role: 'user', parts: [{ type: 'text', content: 'Fix the login' }] }])
    expect(messages(first, 'gen_ai.output.messages')).toEqual([{ role: 'assistant', parts: [{ type: 'text', content: 'Looking.' }, { type: 'tool_call', id: 't3000', name: 'Read' }] }])
    expect(last.attributes).not.toHaveProperty('gen_ai.input.messages')
    expect(messages(turn, 'gen_ai.output.messages')).toEqual([{ role: 'assistant', parts: [{ type: 'text', content: 'Fixed.' }] }])
    expect(call.attributes).toMatchObject({
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'Read',
      'gen_ai.tool.call.id': 't3000',
      'gen_ai.tool.call.arguments': '{"file_path":"~/app/a.ts"}',
      'gen_ai.tool.call.result': 'ok',
      'gen_ai.conversation.id': 'fb_1',
      'gen_ai.agent.name': 'Claude Code',
      'gen_ai.request.model': 'claude-opus-5-5'
    })
  })

  it('opens a chat span for a turn that starts with a call, to carry the message and the call', () => {
    const { spans } = chatTrace([user(1000, 'Run it'), tool(2000, 'Bash'), end(3000)], { ...OPTIONS, model: undefined })
    const [chat, call] = spans[0].children
    expect(chat.name).toBe('chat Claude Code')
    expect(chat.attributes).not.toHaveProperty('gen_ai.request.model')
    expect(messages(chat, 'gen_ai.input.messages')[0].parts[0].content).toBe('Run it')
    expect(messages(chat, 'gen_ai.output.messages')).toEqual([{ role: 'assistant', parts: [{ type: 'tool_call', id: 't2000', name: 'Bash' }] }])
    expect(call.name).toBe('execute_tool Bash')
  })

  it('marks a failed call as an error, a stopped one and its turn as stopped only', () => {
    const { spans } = chatTrace([user(0, 'Go'), tool(1000, 'Bash', { status: 'error' }), tool(2000, 'Bash', { status: 'error', stopped: true }), end(3000, true)], OPTIONS)
    const [, failed, stopped] = spans[0].children
    expect(failed.error).toBe('tool_error')
    expect(stopped.error).toBeUndefined()
    expect(stopped.attributes['renshi.stopped']).toBe(true)
    expect(spans[0].attributes['renshi.stopped']).toBe(true)
  })

  it("nests a subagent's calls under the call that started it, which lasts as long as they do", () => {
    const { spans } = chatTrace([user(0, 'Go'), tool(1000, 'Task'), tool(2000, 'Grep', { parent: 't1000' }), tool(8000, 'Read', { parent: 't1000' }), end(9000)], OPTIONS)
    const [chat, task] = spans[0].children
    expect(spans[0].children).toHaveLength(2)
    expect(messages(chat, 'gen_ai.output.messages')[0].parts).toEqual([{ type: 'tool_call', id: 't1000', name: 'Task' }])
    expect(task.children.map((c) => c.name)).toEqual(['execute_tool Grep', 'execute_tool Read'])
    expect(task.end).toBe(9)
  })

  it('keeps an error notice on its turn, and ends an unfinished turn now', () => {
    const { spans } = chatTrace([user(0, 'Go'), { id: 'n', kind: 'notice', level: 'error', text: 'Claude Code exited', ts: 1000 }, tool(2000, 'Bash', { status: 'running', output: undefined })], OPTIONS)
    expect(spans[0].error).toBe('agent_error')
    expect(spans[0].attributes['renshi.notice']).toBe('Claude Code exited')
    expect(spans[0].end).toBe(99)
    const call = spans[0].children[1]
    expect(call.attributes['renshi.unfinished']).toBe(true)
    expect(call.attributes).not.toHaveProperty('gen_ai.tool.call.result')
  })

  it('takes folder names out of every text and cuts long values', () => {
    const long = 'x'.repeat(MAX_VALUE + 5)
    const { spans } = chatTrace([user(0, 'See /Users/ana/app'), tool(1000, 'Read', { output: long }), reply(2000, 'In /Users/ana/app'), end(3000)], OPTIONS)
    expect(JSON.stringify(spans)).not.toContain('/Users/ana')
    expect(spans[0].children[1].attributes['gen_ai.tool.call.result']).toBe(`${'x'.repeat(MAX_VALUE)}… (cut, ${MAX_VALUE + 5} characters)`)
  })
})

describe('compactTimeline', () => {
  const DAY = 86_400_000
  // Two turns two days apart, the second ended an hour before the report.
  const trace = () => chatTrace([user(0, 'Fix it'), tool(1000, 'Read'), reply(3000, 'Fixed.'), end(4000), user(2 * DAY, 'Again'), reply(2 * DAY + 2000, 'Done.'), end(2 * DAY + 5000)], OPTIONS)
  const now = 2 * DAY + 5000 + 3_600_000

  it('ends the trace now, the pause between turns cut, each turn and its spans as they were', () => {
    const [first, second] = compactTimeline(trace(), now).spans
    expect(second.end).toBe(now / 1000)
    expect(second.start).toBe(now / 1000 - 5)
    expect(second.start - first.end).toBe(MAX_PAUSE)
    const offsets = (turn: FeedbackSpan) => [turn.end, ...turn.children.flatMap((c) => [c.start, c.end])].map((t) => t - turn.start)
    expect(offsets(first)).toEqual(offsets(trace().spans[0]))
    expect(offsets(second)).toEqual(offsets(trace().spans[1]))
  })

  it('keeps each turn\'s real start, and a short pause as it was', () => {
    const [first, second] = compactTimeline(chatTrace([user(0, 'Go'), end(1000), user(31_000, 'Again'), end(32_000)], OPTIONS), 40_000).spans
    expect(second.start - first.end).toBe(30)
    expect(second.end).toBe(40)
    expect(first.attributes['renshi.started_at']).toBe(new Date(0).toISOString())
    expect(second.attributes['renshi.started_at']).toBe(new Date(31_000).toISOString())
  })

  it('leaves the trace it was given as it was', () => {
    const before = trace()
    const copy = structuredClone(before)
    compactTimeline(before, now)
    expect(before).toEqual(copy)
  })
})
