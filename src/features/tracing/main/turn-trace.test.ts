import { describe, expect, it } from 'vitest'
import type { TranscriptItem } from '../../../shared/core/transcript'
import { startTurnTrace, type SpanAttributes, type SpanSink, type TurnContext } from './turn-trace'

interface Recorded {
  name: string
  start: number
  end?: number
  attributes: SpanAttributes
  error?: string
  parent?: Recorded
  children: Recorded[]
}

/** A sink that keeps every span as a tree, and fails a test on a call to a span already ended. */
function recorder() {
  const roots: Recorded[] = []
  const live = (s: Recorded) => {
    if (s.end !== undefined) throw new Error(`${s.name} already ended`)
    return s
  }
  const sink: SpanSink<Recorded> = {
    start(name, at, attributes, parent) {
      const span: Recorded = { name, start: at, attributes: { ...attributes }, parent, children: [] }
      ;(parent ? parent.children : roots).push(span)
      return span
    },
    set: (s, a) => void Object.assign(live(s).attributes, a),
    fail: (s, d) => void (live(s).error = d),
    end: (s, at) => void (live(s).end = at)
  }
  const all = (): Recorded[] => {
    const out: Recorded[] = []
    const walk = (s: Recorded) => (out.push(s), s.children.forEach(walk))
    roots.forEach(walk)
    return out
  }
  return { sink, roots, all }
}

const CONTEXT: TurnContext = {
  agent: 'Claude Code',
  model: 'claude-opus-5-5',
  effort: 'high',
  chatId: 'chat_1',
  chatName: 'Fix login',
  sessionId: 'ses_1',
  sessionName: 'Login',
  projectName: 'Shop',
  words: 'Fix the login',
  attachments: [],
  includeContents: true,
  secrets: []
}

const answer = (id: string, text: string, streaming?: boolean): TranscriptItem => ({ id, kind: 'assistant', text, ts: 0, ...(streaming ? { streaming } : {}) })
const tool = (id: string, name: string, more: Partial<Extract<TranscriptItem, { kind: 'tool' }>> = {}): TranscriptItem => ({
  id,
  kind: 'tool',
  name,
  input: { file_path: 'a.ts' },
  status: 'running',
  ts: 0,
  ...more
})
const json = (v: SpanAttributes[string] | undefined) => JSON.parse(String(v))

describe('startTurnTrace', () => {
  it('makes a turn with its answer, the input on the root and the first chat span, the answer as output', () => {
    const { sink, roots } = recorder()
    const turn = startTurnTrace(sink, CONTEXT, 1000)
    turn.item(answer('a1', 'Fixed.'), 2000)
    turn.end('done', 3000)

    expect(roots).toHaveLength(1)
    const [root] = roots
    expect(root.name).toBe('invoke_agent Claude Code')
    expect(root.attributes).toMatchObject({
      'gen_ai.operation.name': 'invoke_agent',
      'openinference.span.kind': 'AGENT',
      'gen_ai.conversation.id': 'chat_1',
      'session.id': 'chat_1',
      'langsmith.metadata.thread_id': 'chat_1',
      'gen_ai.agent.name': 'Claude Code',
      'gen_ai.request.model': 'claude-opus-5-5',
      'llm.model_name': 'claude-opus-5-5',
      'renshi.effort': 'high',
      'renshi.session.id': 'ses_1',
      'renshi.session.name': 'Login',
      'renshi.chat.name': 'Fix login',
      'renshi.project.name': 'Shop',
      'input.value': 'Fix the login',
      'output.value': 'Fixed.'
    })
    expect(root.attributes['renshi.environment.name']).toBeUndefined()
    expect(json(root.attributes['gen_ai.input.messages'])).toEqual([{ role: 'user', parts: [{ type: 'text', content: 'Fix the login' }] }])
    expect(json(root.attributes['gen_ai.output.messages'])).toEqual([{ role: 'assistant', parts: [{ type: 'text', content: 'Fixed.' }] }])

    const [chat] = root.children
    expect(chat.name).toBe('chat claude-opus-5-5')
    expect(chat.attributes).toMatchObject({ 'gen_ai.operation.name': 'chat', 'openinference.span.kind': 'LLM', 'input.value': 'Fix the login', 'output.value': 'Fixed.', 'session.id': 'chat_1' })
    expect(root.error).toBeUndefined()
  })

  it('keeps the real times passed in, not the next item', () => {
    const { sink, roots } = recorder()
    const turn = startTurnTrace(sink, CONTEXT, 1000)
    turn.item(answer('a1', 'Look', true), 1500)
    turn.item(answer('a1', 'Looking.'), 1800)
    turn.item(tool('t1', 'Read'), 4000)
    turn.item(tool('t1', 'Read', { status: 'done', output: 'ok' }), 4200)
    turn.end('done', 9000)

    const [root] = roots
    const [chat, read] = root.children
    expect([root.start, root.end]).toEqual([1000, 9000])
    expect([chat.start, chat.end]).toEqual([1500, 1800])
    expect([read.start, read.end]).toEqual([4000, 4200])
  })

  it('lists the tool calls after an answer in that answer’s output, then opens a new chat span for the next answer', () => {
    const { sink, roots } = recorder()
    const turn = startTurnTrace(sink, CONTEXT, 0)
    turn.item(answer('a1', 'Looking.'), 10)
    turn.item(tool('t1', 'Read'), 20)
    turn.item(tool('t1', 'Read', { status: 'done', output: 'ok' }), 30)
    turn.item(answer('a2', 'Fixed.'), 40)
    turn.end('done', 50)

    const [root] = roots
    expect(root.children.map((c) => c.name)).toEqual(['chat claude-opus-5-5', 'execute_tool Read', 'chat claude-opus-5-5'])
    const [first, read, second] = root.children
    expect(json(first.attributes['gen_ai.output.messages'])).toEqual([
      { role: 'assistant', parts: [{ type: 'text', content: 'Looking.' }, { type: 'tool_call', id: 't1', name: 'Read' }] }
    ])
    expect(second.attributes['input.value']).toBeUndefined()
    expect(json(second.attributes['gen_ai.output.messages'])).toEqual([{ role: 'assistant', parts: [{ type: 'text', content: 'Fixed.' }] }])
    expect(read.attributes).toMatchObject({
      'gen_ai.operation.name': 'execute_tool',
      'openinference.span.kind': 'TOOL',
      'gen_ai.tool.name': 'Read',
      'tool.name': 'Read',
      'gen_ai.tool.call.id': 't1',
      'gen_ai.tool.call.arguments': '{"file_path":"a.ts"}',
      'input.value': '{"file_path":"a.ts"}',
      'gen_ai.tool.call.result': 'ok',
      'output.value': 'ok'
    })
    expect(root.attributes['output.value']).toBe('Fixed.')
  })

  it('opens an empty chat span for a call made before any answer', () => {
    const { sink, roots } = recorder()
    const turn = startTurnTrace(sink, CONTEXT, 0)
    turn.item(tool('t1', 'Read', { status: 'done', output: 'ok' }), 5)
    turn.end('done', 9)
    const [chat, read] = roots[0].children
    expect(chat.name).toBe('chat claude-opus-5-5')
    expect(chat.attributes['input.value']).toBe('Fix the login')
    expect(json(chat.attributes['gen_ai.output.messages'])).toEqual([{ role: 'assistant', parts: [{ type: 'tool_call', id: 't1', name: 'Read' }] }])
    expect(read.name).toBe('execute_tool Read')
  })

  it('nests a subagent’s call under the call that started it, outside the model’s tool calls', () => {
    const { sink, roots } = recorder()
    const turn = startTurnTrace(sink, CONTEXT, 0)
    turn.item(tool('task', 'Task'), 10)
    turn.item(tool('sub', 'Grep', { parent: 'task' }), 20)
    turn.item(tool('sub', 'Grep', { parent: 'task', status: 'done', output: 'x' }), 30)
    turn.item(tool('task', 'Task', { status: 'done', output: 'done' }), 40)
    turn.end('done', 50)

    const [chat, task] = roots[0].children
    expect(task.name).toBe('execute_tool Task')
    expect(task.children.map((c) => c.name)).toEqual(['execute_tool Grep'])
    expect(task.children[0].parent).toBe(task)
    expect(json(chat.attributes['gen_ai.output.messages'])[0].parts).toEqual([{ type: 'tool_call', id: 'task', name: 'Task' }])
  })

  it('starts and ends at once a call seen only at its end (Codex)', () => {
    const { sink, roots } = recorder()
    const turn = startTurnTrace(sink, CONTEXT, 0)
    turn.item(tool('c1', 'shell', { status: 'done', output: 'ok' }), 70)
    turn.end('done', 90)
    const read = roots[0].children[1]
    expect([read.start, read.end]).toEqual([70, 70])
    expect(read.attributes['gen_ai.tool.call.result']).toBe('ok')
    expect(read.attributes['renshi.unfinished']).toBeUndefined()
  })

  it('ends a background call still running with the turn, marked unfinished', () => {
    const { sink, roots } = recorder()
    const turn = startTurnTrace(sink, CONTEXT, 0)
    turn.item(tool('b1', 'Bash', { background: true }), 10)
    turn.item(answer('a1', 'Started the server.'), 20)
    turn.end('done', 30)
    const bash = roots[0].children[1]
    expect(bash.end).toBe(30)
    expect(bash.attributes['renshi.unfinished']).toBe(true)
    expect(bash.attributes['gen_ai.tool.call.arguments']).toBeUndefined()
  })

  it('marks a failed tool and a failed turn with an error', () => {
    const { sink, roots } = recorder()
    const turn = startTurnTrace(sink, CONTEXT, 0)
    turn.item(tool('t1', 'Bash', { status: 'error', output: 'exit 1' }), 10)
    turn.item({ id: 'n1', kind: 'notice', level: 'error', text: 'Rate limited', ts: 0 }, 20)
    turn.item({ id: 'n2', kind: 'notice', level: 'info', text: 'Compacted', ts: 0 }, 21)
    turn.end('error', 30)
    const [root] = roots
    expect(root.children[1].error).toBe('tool_error')
    expect(root.error).toBe('Rate limited')
    expect(root.attributes['renshi.notice']).toBe('Rate limited')
  })

  it('marks a stopped turn and a stopped call without calling them failed', () => {
    const { sink, roots } = recorder()
    const turn = startTurnTrace(sink, CONTEXT, 0)
    turn.item(tool('t1', 'Bash'), 10)
    turn.item(tool('t1', 'Bash', { status: 'error', stopped: true }), 20)
    turn.end('interrupted', 30)
    const [root] = roots
    const bash = root.children[1]
    expect(bash.attributes['renshi.stopped']).toBe(true)
    expect(bash.error).toBeUndefined()
    expect(bash.end).toBe(20)
    expect(root.attributes['renshi.stopped']).toBe(true)
    expect(root.error).toBeUndefined()
  })

  it('leaves out every text with contents off, keeping names, times, model and tokens', () => {
    const { sink, roots, all } = recorder()
    const turn = startTurnTrace(sink, { ...CONTEXT, includeContents: false, attachments: ['login.png'] }, 0)
    turn.item(answer('a1', 'Looking.'), 10)
    turn.item(tool('t1', 'Read', { status: 'error', output: 'secret file' }), 20)
    turn.item({ id: 'n1', kind: 'notice', level: 'error', text: 'Rate limited', ts: 0 }, 25)
    turn.usage({ inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 })
    turn.end('error', 30)

    const texts = ['gen_ai.input.messages', 'gen_ai.output.messages', 'input.value', 'output.value', 'gen_ai.tool.call.arguments', 'gen_ai.tool.call.result', 'renshi.notice']
    for (const span of all()) for (const key of texts) expect(span.attributes[key], `${span.name} ${key}`).toBeUndefined()
    const dump = JSON.stringify(all().map((s) => [s.attributes, s.error]))
    for (const word of ['Fix the login', 'login.png', 'Looking.', 'secret file', 'Rate limited']) expect(dump).not.toContain(word)
    const [root] = roots
    expect(root.children.map((c) => c.name)).toEqual(['chat claude-opus-5-5', 'execute_tool Read'])
    expect(root.attributes).toMatchObject({ 'gen_ai.usage.input_tokens': 10, 'gen_ai.usage.output_tokens': 5, 'gen_ai.request.model': 'claude-opus-5-5' })
    expect(root.error).toBe('agent_error')
    expect(root.children[1].error).toBe('tool_error')
  })

  it('names attachments only, and an agent-started turn has no input', () => {
    const named = recorder()
    startTurnTrace(named.sink, { ...CONTEXT, attachments: ['login.png', 'mock.png'] }, 0).end('done', 1)
    expect(named.roots[0].attributes['input.value']).toBe('Fix the login\n\nAttached: login.png, mock.png')
    const only = recorder()
    startTurnTrace(only.sink, { ...CONTEXT, words: '', attachments: ['login.png'] }, 0).end('done', 1)
    expect(only.roots[0].attributes['input.value']).toBe('Attached: login.png')
    const agent = recorder()
    const turn = startTurnTrace(agent.sink, { ...CONTEXT, words: undefined }, 0)
    turn.item(answer('a1', 'Done.'), 1)
    turn.end('done', 2)
    for (const span of agent.all()) expect(span.attributes['input.value']).toBeUndefined()
  })

  it('sums usage over several reports', () => {
    const { sink, roots } = recorder()
    const turn = startTurnTrace(sink, CONTEXT, 0)
    turn.usage({ inputTokens: 100, outputTokens: 10, cacheReadTokens: 50, cacheWriteTokens: 5, costUsd: 0.01 })
    turn.usage({ inputTokens: 200, outputTokens: 20, cacheReadTokens: 60, cacheWriteTokens: 0, costUsd: 0.02 })
    turn.end('done', 1)
    expect(roots[0].attributes).toMatchObject({
      'gen_ai.usage.input_tokens': 300,
      'gen_ai.usage.output_tokens': 30,
      'gen_ai.usage.cache_read.input_tokens': 110,
      'gen_ai.usage.cache_creation.input_tokens': 5
    })
    expect(roots[0].attributes['gen_ai.usage.cost']).toBeCloseTo(0.03)
  })

  it('makes one span of an answer’s streaming updates', () => {
    const { sink, roots } = recorder()
    const turn = startTurnTrace(sink, CONTEXT, 0)
    turn.item(answer('a1', '', true), 5)
    turn.item(answer('a1', 'Fix', true), 10)
    turn.item(answer('a1', 'Fixing the', true), 20)
    turn.item(answer('a1', 'Fixing the login.'), 30)
    turn.end('done', 40)
    const chats = roots[0].children
    expect(chats).toHaveLength(1)
    expect([chats[0].start, chats[0].end]).toEqual([10, 30])
    expect(chats[0].attributes['output.value']).toBe('Fixing the login.')
  })

  it('masks secrets in every text and ignores calls after the end', () => {
    const { sink, roots, all } = recorder()
    const turn = startTurnTrace(sink, { ...CONTEXT, words: 'use sk-abcdef123', secrets: ['sk-abcdef123'] }, 0)
    turn.item(tool('t1', 'Bash', { input: { command: 'curl -H sk-abcdef123' }, status: 'done', output: 'ok' }), 5)
    turn.end('done', 10)
    turn.item(answer('a9', 'late'), 11)
    turn.end('error', 12)
    expect(JSON.stringify(all().map((s) => s.attributes))).not.toContain('sk-abcdef123')
    expect(roots[0].attributes['input.value']).toBe('use ‹secret›')
    expect(roots[0].end).toBe(10)
    expect(roots[0].error).toBeUndefined()
    expect(all()).toHaveLength(3)
  })
})
