import { describe, expect, it, vi } from 'vitest'
import { fakeRunnerHost } from './test-host'

/**
 * How each runner ends a tool call, fed its SDK's messages or events: the rows they leave on the transcript (success,
 * error, a call left in the background, a subagent's call under its parent, a call never seen starting). Stop's mark
 * is the chat's (chat.test.ts).
 */

// Only the handlers run: no agent process is started.
vi.mock('@microsoft/copilot-sdk', () => ({ CopilotClient: class {}, RuntimeConnection: {} }))
vi.mock('electron', () => ({ app: { getPath: () => '/tmp/renshi-test', isPackaged: false }, clipboard: {}, nativeImage: {} }))

const { ClaudeRunner } = await import('./claude')
const { CodexRunner } = await import('./codex')
const { CopilotRunner } = await import('./copilot')
const { resultContent } = await import('./runner')

type Feed = (message: unknown) => void

function claude() {
  const fake = fakeRunnerHost('claude')
  const runner = new ClaudeRunner(fake.host) as unknown as { handle: Feed }
  return { ...fake, feed: (m: unknown) => runner.handle(m) }
}

const call = (id: string, name: string, input: unknown, parent: string | null = null) => ({
  type: 'assistant',
  parent_tool_use_id: parent,
  message: { content: [{ type: 'tool_use', id, name, input }] }
})
const result = (id: string, content: unknown, isError = false, parent: string | null = null) => ({
  type: 'user',
  parent_tool_use_id: parent,
  message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] }
})

describe('Claude Code', () => {
  it('ends a call with its result, keeping the name and input of the row it started', () => {
    const t = claude()
    t.feed(call('t1', 'Bash', { command: 'ls' }))
    t.feed(result('t1', [{ type: 'text', text: 'a\nb' }]))
    t.feed(call('t2', 'mcp__qa__record_check', { title: 'x' }))
    t.feed(result('t2', 'boom', true))
    expect(t.rows()).toEqual([
      { id: 't1', kind: 'tool', name: 'Bash', input: { command: 'ls' }, status: 'done', output: 'a\nb' },
      { id: 't2', kind: 'tool', name: 'record_check', input: { title: 'x' }, status: 'error', output: 'boom' }
    ])
  })

  it('marks a shell left in the background, from its task start or a later update', () => {
    const t = claude()
    t.feed(call('t1', 'Bash', { command: 'npm run dev', run_in_background: true }))
    t.feed({ type: 'system', subtype: 'task_started', task_id: 'k1', tool_use_id: 't1', description: 'npm run dev', is_backgrounded: true })
    t.feed(call('t2', 'Bash', { command: 'sleep 99' }))
    t.feed({ type: 'system', subtype: 'task_started', task_id: 'k2', tool_use_id: 't2', description: 'sleep 99' })
    t.feed({ type: 'system', subtype: 'task_updated', task_id: 'k2', patch: { is_backgrounded: true } })
    // Ambient tasks are not the call's.
    t.feed(call('t3', 'Bash', { command: 'ls' }))
    t.feed({ type: 'system', subtype: 'task_started', task_id: 'k3', tool_use_id: 't3', description: 'ls', is_backgrounded: true, ambient: true })
    expect(t.rows()).toEqual([
      { id: 't1', kind: 'tool', name: 'Bash', input: { command: 'npm run dev', run_in_background: true }, status: 'running', background: true },
      { id: 't2', kind: 'tool', name: 'Bash', input: { command: 'sleep 99' }, status: 'running', background: true },
      { id: 't3', kind: 'tool', name: 'Bash', input: { command: 'ls' }, status: 'running' }
    ])
  })

  it('ends a subagent’s call under the call that started it', () => {
    const t = claude()
    t.feed(call('task1', 'Agent', { description: 'Explore' }))
    t.feed(call('s1', 'Read', { file_path: '/a.ts' }, 'task1'))
    t.feed(result('s1', 'text', false, 'task1'))
    expect(t.rows()).toEqual([
      { id: 'task1', kind: 'tool', name: 'Agent', input: { description: 'Explore' }, status: 'running' },
      { id: 's1', kind: 'tool', name: 'Read', input: { file_path: '/a.ts' }, status: 'done', output: 'text', parent: 'task1' }
    ])
  })

  it('a result for a call never seen is a nameless row', () => {
    const t = claude()
    t.feed(result('x1', 'late', false, 'task9'))
    expect(t.rows()).toEqual([{ id: 'x1', kind: 'tool', name: '', input: undefined, status: 'done', output: 'late', parent: 'task9' }])
  })
})

function codex() {
  const fake = fakeRunnerHost('codex')
  const runner = new CodexRunner(fake.host) as unknown as { handleItem(item: unknown, done: boolean): void; turnId: string }
  runner.turnId = 'turn1'
  return { ...fake, item: (item: unknown, done = false) => runner.handleItem(item, done) }
}

describe('Codex', () => {
  it('ends a shell command with its exit code', () => {
    const t = codex()
    t.item({ id: 'item_0', type: 'command_execution', command: 'ls', aggregated_output: '', status: 'in_progress' })
    t.item({ id: 'item_0', type: 'command_execution', command: 'ls', aggregated_output: 'a', status: 'in_progress' })
    t.item({ id: 'item_0', type: 'command_execution', command: 'ls', aggregated_output: 'a\nb', exit_code: 0, status: 'completed' }, true)
    t.item({ id: 'item_1', type: 'command_execution', command: 'false', aggregated_output: '', status: 'in_progress' })
    t.item({ id: 'item_1', type: 'command_execution', command: 'false', aggregated_output: 'no', exit_code: 1, status: 'completed' }, true)
    expect(t.rows()).toEqual([
      { id: 'turn1-item_0', kind: 'tool', name: 'Shell', input: { command: 'ls' }, status: 'done', output: 'a\nb' },
      { id: 'turn1-item_1', kind: 'tool', name: 'Shell', input: { command: 'false' }, status: 'error', output: 'no' }
    ])
  })

  it('ends an MCP call with its result or error, and a file change or search it only saw done', () => {
    const t = codex()
    t.item({ id: 'item_0', type: 'mcp_tool_call', server: 'qa', tool: 'record_check', arguments: { title: 'x' }, status: 'in_progress' })
    t.item({ id: 'item_0', type: 'mcp_tool_call', server: 'qa', tool: 'record_check', arguments: { title: 'x' }, status: 'completed', result: { content: [{ type: 'text', text: 'ok' }] } }, true)
    t.item({ id: 'item_1', type: 'mcp_tool_call', server: 'linear', tool: 'save_issue', arguments: {}, status: 'in_progress' })
    t.item({ id: 'item_1', type: 'mcp_tool_call', server: 'linear', tool: 'save_issue', arguments: {}, status: 'failed', error: { message: 'refused' } }, true)
    t.item({ id: 'item_2', type: 'file_change', changes: [{ path: 'a.ts', kind: 'update' }], status: 'completed' }, true)
    t.item({ id: 'item_3', type: 'web_search', query: 'vitest' }, true)
    expect(t.rows()).toEqual([
      { id: 'turn1-item_0', kind: 'tool', name: 'record_check', input: { title: 'x' }, status: 'done', output: 'ok' },
      { id: 'turn1-item_1', kind: 'tool', name: 'mcp__linear__save_issue', input: {}, status: 'error', output: 'refused' },
      { id: 'turn1-item_2', kind: 'tool', name: 'Edit files', input: { changes: [{ path: 'a.ts', kind: 'update' }] }, status: 'done', output: 'update a.ts' },
      { id: 'turn1-item_3', kind: 'tool', name: 'Web search', input: { query: 'vitest' }, status: 'done' }
    ])
  })

  it('shows an error item as a quiet notice, once: the SDK keeps fatal errors for turn.failed', () => {
    const t = codex()
    const warning = 'This session was recorded with model `gpt-6-luna` but is resuming with `gpt-5.6-luna`.'
    t.item({ id: 'item_0', type: 'error', message: warning })
    t.item({ id: 'item_0', type: 'error', message: warning }, true)
    expect(t.calls.filter(([name]) => name === 'notice')).toEqual([['notice', 'info', warning]])
  })
})

function copilot() {
  const fake = fakeRunnerHost('copilot')
  const runner = new CopilotRunner(fake.host) as unknown as { handle: Feed }
  return { ...fake, event: (e: unknown) => runner.handle(e) }
}

const start = (toolCallId: string, data: object, agentId?: string) => ({
  type: 'tool.execution_start',
  ...(agentId && { agentId }),
  data: { toolCallId, arguments: {}, ...data }
})
const complete = (toolCallId: string, data: object, agentId?: string) => ({
  type: 'tool.execution_complete',
  ...(agentId && { agentId }),
  data: { toolCallId, ...data }
})

describe('Copilot', () => {
  it('ends a call with its result or error, keeping the name and input of the row it started', () => {
    const t = copilot()
    t.event(start('c1', { toolName: 'bash', arguments: { command: 'ls -la' }, shellToolInfo: { displayCommand: 'ls' } }))
    t.event(complete('c1', { success: true, result: { content: 'short', detailedContent: 'a\nb' } }))
    t.event(start('c2', { toolName: 'bash', arguments: { command: 'false' } }))
    t.event(complete('c2', { success: false, error: { message: 'exit 1' } }))
    expect(t.rows()).toEqual([
      { id: 'c1', kind: 'tool', name: 'Shell', input: { command: 'ls' }, status: 'done', output: 'a\nb' },
      { id: 'c2', kind: 'tool', name: 'Shell', input: { command: 'false' }, status: 'error', output: 'exit 1' }
    ])
  })

  it('ends a subagent’s call under the call that started it', () => {
    const t = copilot()
    t.event(start('task1', { toolName: 'task', arguments: { description: 'Explore' } }))
    t.event({ type: 'subagent.started', agentId: 'a1', data: { toolCallId: 'task1' } })
    t.event(start('s1', { toolName: 'view', arguments: { path: '/a.ts' } }, 'a1'))
    t.event(complete('s1', { success: true, result: { content: 'text' } }, 'a1'))
    t.event(complete('task1', { success: true, result: { content: 'report' } }))
    expect(t.rows()).toEqual([
      { id: 'task1', kind: 'tool', name: 'task', input: { description: 'Explore' }, status: 'done', output: 'report' },
      { id: 's1', kind: 'tool', name: 'Read', input: { path: '/a.ts', file_path: '/a.ts' }, status: 'done', output: 'text', parent: 'task1' }
    ])
  })

  it('a completion for a call never seen is a nameless row', () => {
    const t = copilot()
    t.event(complete('x1', { success: false, error: { message: 'gone' } }))
    expect(t.rows()).toEqual([{ id: 'x1', kind: 'tool', name: '', input: undefined, status: 'error', output: 'gone' }])
  })
})

/** The images each runner hands over with a result, apart from its text (`calls` holds what it gave the chat). */
describe('images', () => {
  const IMAGE = 'aW1hZ2U='
  const ends = (t: { calls: unknown[][] }) => t.calls.filter(([name]) => name === 'toolEnded').map(([, id, end]) => [id, end])
  const mcp = { type: 'image', data: IMAGE, mimeType: 'image/png' }

  it('Claude Code: out of the result’s blocks, the text as it was', () => {
    const t = claude()
    const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: IMAGE } }
    t.feed(result('t1', [{ type: 'text', text: 'a' }, image, { type: 'text', text: 'b' }]))
    t.feed(result('t2', [image, image], false, 'task1'))
    expect(ends(t)).toEqual([
      ['t1', { status: 'done', output: 'a\nb', images: [IMAGE] }],
      ['t2', { status: 'done', output: '', images: [IMAGE, IMAGE], parent: 'task1' }]
    ])
  })

  it('Claude Code: an image given by address has no data to keep, and says so', () => {
    const t = claude()
    t.feed(result('t1', [{ type: 'image', source: { type: 'url', url: 'https://a.com/b.png' } }]))
    expect(ends(t)).toEqual([['t1', { status: 'done', output: '[image]' }]])
  })

  it('Codex: out of an MCP call’s result', () => {
    const t = codex()
    t.item({ id: 'i', type: 'mcp_tool_call', server: 'shots', tool: 'take', arguments: {}, status: 'completed', result: { content: [{ type: 'text', text: 'ok' }, mcp] } }, true)
    const whole = { content: [{ type: 'text', text: 'ok' }, mcp] }
    expect(ends(t)).toEqual([['turn1-i', { status: 'done', output: 'ok', images: [IMAGE], whole, call: { name: 'mcp__shots__take', input: {} } }]])
  })

  it('Copilot: out of the contents', () => {
    const t = copilot()
    t.event(complete('c1', { success: true, result: { content: 'ok', contents: [mcp] } }))
    // The whole result too, for a page its server may ship.
    expect(ends(t)).toEqual([['c1', { status: 'done', output: 'ok', images: [IMAGE], whole: { content: [mcp] } }]])
  })

  it('never leaves one in text shown as JSON, however deep it is', () => {
    const { output, images } = resultContent({ ok: true, content: [mcp, { type: 'resource', resource: { mimeType: 'image/png', blob: IMAGE } }] })
    expect(images).toEqual([IMAGE, IMAGE])
    expect(output).toContain('"ok": true')
    expect(output).not.toContain(IMAGE)
  })
})
