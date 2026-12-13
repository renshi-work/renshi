import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { TranscriptItem } from '../../../shared/core/transcript'
import type { FeedbackReport } from '../shared'
import { feedbackAttachments, feedbackHandlers, type FeedbackHandlersDeps } from './handlers'
import { ARM_MS, MAX_RECORDING_BYTES, recordingGate, type RecordingHost } from './recording'

const CHAT = 'c1' as ChatId

const items = (...kinds: Array<'user' | 'assistant'>): TranscriptItem[] =>
  kinds.map((kind, i) => ({ id: `i${i}`, kind, text: `${kind} ${i}`, ts: i }) as unknown as TranscriptItem)

/** A recording host with the OS's leave. */
function host(): RecordingHost {
  return { access: () => 'granted', ask: async () => 'granted', grantedOnRelaunch: async () => false, openSettings: vi.fn(async () => {}), relaunch: vi.fn(async () => {}), arm: vi.fn() }
}

function setup(patch: Partial<FeedbackHandlersDeps> = {}) {
  let logged = ['line one']
  const deps: FeedbackHandlersDeps = {
    capture: {
      window: () => ({ capture: async () => new Uint8Array([1]), size: { width: 800, height: 600 } }),
      visibleViews: () => [
        { capture: async () => new Uint8Array([2]), bounds: { x: 300, y: 40, width: 500, height: 560 } },
        { capture: async () => null, bounds: { x: 0, y: 0, width: 10, height: 10 } },
        { capture: async () => new Uint8Array([3]), bounds: { x: 0, y: 0, width: 0, height: 0 } }
      ]
    },
    diagnostics: {
      appVersion: '1.4.0',
      os: () => 'macOS 15.2',
      arch: 'arm64',
      locale: () => 'en-GB',
      agents: async () => [
        { name: 'Claude Code', installed: true, version: '2.1.0 (Claude Code)' },
        { name: 'Copilot', installed: true, version: 'GitHub Copilot CLI 1.0.122.' },
        { name: 'DeepSeek', installed: true, version: '0.2.2-rc.5' },
        { name: 'Codex', installed: false }
      ],
      errors: () => [{ at: 0, source: 'main', message: 'boom', eventId: 'e1' }],
      log: () => logged
    },
    recording: host(),
    keptDraftFile: join(tmpdir(), `renshi-feedback-${randomUUID()}.bin`),
    chatItems: (id) => {
      if (id !== CHAT) throw new Error('That chat is not open.')
      return items('user', 'assistant', 'user', 'assistant', 'user', 'assistant')
    },
    chatAgent: () => ({ agent: 'Claude Code', model: 'claude-opus-5-5' }),
    attachmentTitle: () => 'login.png',
    chatMarkdown: (list) => list.map((i) => (i as { text: string }).text).join('\n'),
    redact: (text) => text.replaceAll('/Users/ana', '~'),
    send: vi.fn(async () => ({ ref: 'abcd1234', queued: false })),
    track: vi.fn(),
    ...patch
  }
  return { handlers: feedbackHandlers(deps), deps, setLog: (l: string[]) => void (logged = l) }
}

const REPORT: FeedbackReport = {
  entry: 'sidebar',
  message: '  The page went blank  ',
  email: ' ana@example.com ',
  screenshots: [new Uint8Array([9])],
  logs: true
}

describe('feedback handlers', () => {
  it('captures the window with the native views that came back, in window points', async () => {
    const { handlers } = setup()
    const shot = await handlers.captureWindow()
    expect(shot).toEqual({ base: new Uint8Array([1]), width: 800, height: 600, layers: [{ png: new Uint8Array([2]), x: 300, y: 40, width: 500, height: 560 }] })
  })

  it('lists only installed agents, by name and version', async () => {
    const { handlers } = setup()
    const d = await handlers.diagnostics()
    expect(d.agents).toEqual([
      { name: 'Claude Code', version: '2.1.0' },
      { name: 'Copilot', version: '1.0.122' },
      { name: 'DeepSeek', version: '0.2.2-rc.5' }
    ])
    expect(d.system).toEqual({ app: '1.4.0', os: 'macOS 15.2', arch: 'arm64', locale: 'en-GB' })
  })

  it('cuts the chat at the n-th user message from the end, or keeps it all', async () => {
    const { handlers } = setup()
    expect(await handlers.chatTurns(CHAT, 1)).toEqual({ text: '# Conversation: last 1 of 3 messages\nuser 4\nassistant 5\n', trace: '', total: 3, messages: ['user 4'] })
    expect((await handlers.chatTurns(CHAT, 2)).messages).toEqual(['user 2', 'user 4'])
    expect((await handlers.chatTurns(CHAT, 2)).text).toContain('user 2\nassistant 3\nuser 4')
    expect((await handlers.chatTurns(CHAT, 'all')).text).toBe('# Conversation: all 3 messages\nuser 0\nassistant 1\nuser 2\nassistant 3\nuser 4\nassistant 5\n')
    expect((await handlers.chatTurns(CHAT, 9)).text).toContain('all 3 messages')
  })

  it('shows the tool calls the trace sends, as sent (paths redacted), beside the Markdown', async () => {
    const withCall = [
      { id: 'u', kind: 'user', text: 'open it', ts: 0 },
      { id: 't1', kind: 'tool', name: 'Read', input: { path: '/Users/ana/app/a.ts' }, output: 'const a = 1', status: 'done', ts: 1 },
      { id: 'a', kind: 'assistant', text: 'done', ts: 2 }
    ] as unknown as TranscriptItem[]
    const { handlers, deps } = setup({ chatItems: () => withCall })
    const shown = await handlers.chatTurns(CHAT, 'all')
    expect(shown.trace).toBe('Read\n  input: {"path":"~/app/a.ts"}\n  output: const a = 1')
    await handlers.send({ ...REPORT, chat: { chatId: CHAT, turns: 'all' } })
    const tool = vi.mocked(deps.send).mock.calls[0][0].trace?.spans[0].children.find((c) => c.op === 'gen_ai.execute_tool')
    expect(shown.trace).toContain(String(tool?.attributes['gen_ai.tool.call.arguments']))
    expect(shown.trace).toContain(String(tool?.attributes['gen_ai.tool.call.result']))
  })

  it('sends what the dialog showed, only the rows that are on, and counts it', async () => {
    const { handlers, deps, setLog } = setup()
    await handlers.diagnostics()
    setLog(['a line written after the dialog opened'])
    const result = await handlers.send({ ...REPORT, chat: { chatId: CHAT, turns: 1 }, error: 'Agent crashed' })
    expect(result).toEqual({ ref: 'abcd1234', queued: false })
    const sent = vi.mocked(deps.send).mock.calls[0][0]
    expect(sent.message).toBe('The page went blank')
    expect(sent.email).toBe('ana@example.com')
    expect(sent.source).toBe('sidebar')
    expect(sent.attachments.map((a) => a.filename)).toEqual(['screenshot-1.png', 'errors.txt', 'log.txt', 'chat.md', 'error.txt'])
    expect(sent.tags).toEqual({ 'agent.claude-code': '2.1.0', 'agent.copilot': '1.0.122', 'agent.deepseek': '0.2.2-rc.5', conversation: sent.trace?.conversationId })
    expect(sent.attachments.find((a) => a.filename === 'chat.md')?.data).toBe('# Conversation: last 1 of 3 messages\nuser 4\nassistant 5\n')
    expect(sent.attachments.find((a) => a.filename === 'log.txt')?.data).toBe('line one')
    expect(deps.track).toHaveBeenCalledWith('feedback_sent', {
      entry: 'sidebar',
          screenshots: 1,
      recording: false,
      chat: '1',
      logs: true,
      error: true,
      email: true,
      queued: false
    })
  })

  it('sends the conversation as a trace too, the same turns, under a new id each time', async () => {
    const { handlers, deps } = setup()
    await handlers.send({ ...REPORT, chat: { chatId: CHAT, turns: 2 } })
    await handlers.send({ ...REPORT, chat: { chatId: CHAT, turns: 2 } })
    const [first, second] = vi.mocked(deps.send).mock.calls.map((c) => c[0].trace)
    expect(first?.conversationId).toMatch(/^fb_[0-9a-f-]{36}$/)
    expect(second?.conversationId).not.toBe(first?.conversationId)
    expect(first?.spans.map((s) => [s.name, s.attributes['gen_ai.input.messages']])).toEqual([
      ['invoke_agent Claude Code', JSON.stringify([{ role: 'user', parts: [{ type: 'text', content: 'user 2' }] }])],
      ['invoke_agent Claude Code', JSON.stringify([{ role: 'user', parts: [{ type: 'text', content: 'user 4' }] }])]
    ])
    expect(first?.spans[0].children[0].attributes['gen_ai.request.model']).toBe('claude-opus-5-5')
  })

  it('sends no trace without the conversation', async () => {
    const { handlers, deps } = setup()
    await handlers.send(REPORT)
    const sent = vi.mocked(deps.send).mock.calls[0][0]
    expect(sent.trace).toBeUndefined()
    expect(sent.tags).not.toHaveProperty('conversation')
  })

  it('refuses an empty message', async () => {
    const { handlers, deps } = setup()
    await expect(handlers.send({ ...REPORT, message: '   ' })).rejects.toThrow('Write what happened first.')
    expect(deps.send).not.toHaveBeenCalled()
  })

  it('sends a report about an error without words', async () => {
    const { handlers, deps } = setup()
    await handlers.send({ ...REPORT, message: '', error: 'Agent crashed' })
    expect(vi.mocked(deps.send).mock.calls[0][0].message).toBe('(No message: see error.txt.)')
  })

  it('hides the folders in the error it sends', async () => {
    const { handlers, deps } = setup()
    await handlers.send({ ...REPORT, error: 'ENOENT: /Users/ana/app/config.json' })
    const sent = vi.mocked(deps.send).mock.calls[0][0]
    expect(sent.attachments.find((a) => a.filename === 'error.txt')?.data).toBe('ENOENT: ~/app/config.json')
  })

  it('passes on a refusal to send', async () => {
    const { handlers, deps } = setup({ send: async () => Promise.reject(new Error('This build of Renshi cannot send feedback.')) })
    await expect(handlers.send(REPORT)).rejects.toThrow('cannot send feedback')
    expect(deps.track).not.toHaveBeenCalled()
  })

  it('sends a recording as recording.mp4 and counts it', async () => {
    const { handlers, deps } = setup()
    await handlers.send({ ...REPORT, recording: { data: new Uint8Array([7]), type: 'video/mp4' } })
    const sent = vi.mocked(deps.send).mock.calls[0][0]
    expect(sent.attachments.find((a) => a.filename === 'recording.mp4')).toEqual({ filename: 'recording.mp4', data: new Uint8Array([7]), contentType: 'video/mp4' })
    expect(vi.mocked(deps.track).mock.calls[0][1]).toMatchObject({ recording: true })
  })

  it('refuses a recording too large to send', async () => {
    const { handlers, deps } = setup()
    const data = { byteLength: MAX_RECORDING_BYTES + 1 } as Uint8Array
    await expect(handlers.send({ ...REPORT, recording: { data, type: 'video/webm' } })).rejects.toThrow('too large')
    expect(deps.send).not.toHaveBeenCalled()
  })

  it('arms the recording only with the OS’s leave, asking once when never asked', async () => {
    const granted = setup()
    expect(await granted.handlers.prepareRecording()).toBe('granted')
    expect(granted.deps.recording.arm).toHaveBeenCalledOnce()

    const ask = vi.fn(async () => 'denied' as const)
    const asked = setup({ recording: { ...host(), access: () => 'not-determined', ask } })
    expect(await asked.handlers.prepareRecording()).toBe('denied')
    expect(ask).toHaveBeenCalledOnce()
    expect(asked.deps.recording.arm).not.toHaveBeenCalled()
  })

  it('says to relaunch when the leave was given since launch, and arms nothing', async () => {
    const given = setup({ recording: { ...host(), access: () => 'denied', grantedOnRelaunch: async () => true } })
    expect(await given.handlers.prepareRecording()).toBe('relaunch')
    expect(await given.handlers.recordingAccess()).toBe('relaunch')
    expect(given.deps.recording.arm).not.toHaveBeenCalled()

    const refused = setup({ recording: { ...host(), access: () => 'denied' } })
    expect(await refused.handlers.recordingAccess()).toBe('denied')
  })
})

describe('recordingGate', () => {
  it('grants one request, within ARM_MS of Record', () => {
    let now = 0
    const gate = recordingGate(() => now)
    expect(gate.take()).toBe(false)
    gate.arm()
    now = ARM_MS
    expect(gate.take()).toBe(true)
    expect(gate.take()).toBe(false)
    gate.arm()
    now += ARM_MS + 1
    expect(gate.take()).toBe(false)
  })
})

describe('feedbackAttachments', () => {
  const diagnostics = { system: { app: '1', os: 'Linux', arch: 'x64', locale: 'fr' }, agents: [{ name: 'Codex' }], errors: [], log: [] }

  it('sends nothing but the words when every row is off', () => {
    expect(feedbackAttachments({ ...REPORT, screenshots: [], logs: false }, diagnostics, null)).toEqual([])
  })

  it('sends the errors and the log as Logs, each only when it holds something', () => {
    const logs = { ...diagnostics, errors: [{ at: 0, source: 'main', message: 'boom' }], log: ['started'] }
    const files = feedbackAttachments({ ...REPORT, screenshots: [], logs: true }, logs, null)
    expect(files.map((f) => [f.filename, f.data])).toEqual([
      ['errors.txt', '1970-01-01T00:00:00.000Z main\nboom'],
      ['log.txt', 'started']
    ])
    expect(feedbackAttachments({ ...REPORT, screenshots: [], logs: true }, { ...logs, errors: [] }, null).map((f) => f.filename)).toEqual(['log.txt'])
    expect(feedbackAttachments({ ...REPORT, screenshots: [], logs: true }, diagnostics, null)).toEqual([])
  })

  it('always sends the error it was opened from', () => {
    const files = feedbackAttachments({ ...REPORT, screenshots: [], logs: false, error: 'Agent crashed' }, diagnostics, null)
    expect(files).toEqual([{ filename: 'error.txt', data: 'Agent crashed', contentType: 'text/plain' }])
  })

  it('sends at most five screenshots', () => {
    const shots = Array.from({ length: 7 }, () => new Uint8Array([1]))
    expect(feedbackAttachments({ ...REPORT, screenshots: shots }, diagnostics, null).filter((a) => a.contentType === 'image/png')).toHaveLength(5)
  })
})
