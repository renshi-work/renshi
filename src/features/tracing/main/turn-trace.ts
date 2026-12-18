import type { AgentItem, TurnUsage } from '../../../shared/core/agents'
import { cutValue, genAiMessage } from './gen-ai'
import { redactSecrets } from './redact'

/**
 * A transcript item as a trace reads it (`TranscriptItem` fits it): the agent's items, the user's message and the
 * turn's end by kind only. Not the transcript's own type, which reaches the apps feature, itself reaching this one
 * through the settings (src/architecture.test.ts: no cycle between features).
 */
export type TracedItem = AgentItem | { id: string; kind: 'user' | 'turn-end'; ts: number }

/**
 * One turn of a chat (the user's message until the agent stops) as one trace, built as the turn goes from the events
 * the chat already reports: `invoke_agent <agent>` for the turn, `chat <model>` for each answer, `execute_tool <name>`
 * for each call (the names and `gen_ai.*` attributes of feedback's `chat-trace.ts`). Plain Node: spans go to a
 * `SpanSink`, an OpenTelemetry tracer in the service. Times are the ones each event passes, not guessed afterwards.
 */

export type SpanAttributes = Record<string, string | number | boolean>

/** Where spans go: an OpenTelemetry tracer in the service, a recorder in tests. Times in milliseconds since the epoch. */
export interface SpanSink<S = unknown> {
  /** A new span; no parent = the turn's root (a new trace). */
  start(name: string, at: number, attributes: SpanAttributes, parent?: S): S
  set(span: S, attributes: SpanAttributes): void
  /** Marks the span failed (ERROR status) with a short description. */
  fail(span: S, description: string): void
  end(span: S, at: number): void
}

/** What a turn knows when it starts. */
export interface TurnContext {
  /** The agent's display name ("Claude Code") and the chat's model and effort, when set. */
  agent: string
  model?: string
  effort?: string
  chatId: string
  chatName: string
  sessionId: string
  sessionName: string
  projectName: string
  environmentName?: string
  /** The user's words; undefined for a turn the agent started itself (empty input). */
  words?: string
  /** Titles of the message's attachments: named only, never their content. */
  attachments: string[]
  includeContents: boolean
  /** Values masked wherever they appear (secret variables, keys Renshi holds). */
  secrets: readonly string[]
}

/** One turn being traced. Each call takes "now" in ms. */
export interface TurnTrace {
  /** A transcript item written (first sight or update): an `assistant`, `tool` or error `notice` item; others are ignored. */
  item(item: TracedItem, at: number): void
  /** Tokens and cost reported (may come several times: summed). */
  usage(usage: TurnUsage): void
  /** The turn ended: every span still open ends here. */
  end(outcome: 'done' | 'error' | 'interrupted', at: number): void
}

/** An answer's span: open until the next answer or the end of the turn, so the calls after it join its output. */
interface ChatSpan<S> {
  span: S
  text: string
  calls: object[]
  /** When the answer stopped streaming. */
  finalAt?: number
}

export function startTurnTrace<S>(sink: SpanSink<S>, context: TurnContext, at: number): TurnTrace {
  const contents = context.includeContents
  const text = (s: string) => cutValue(redactSecrets(s, context.secrets))
  const common: SpanAttributes = {
    // The chat groups its turns: Langfuse and the GenAI conventions, Phoenix, LangSmith.
    'gen_ai.conversation.id': context.chatId,
    'session.id': context.chatId,
    'langsmith.metadata.thread_id': context.chatId,
    'gen_ai.agent.name': context.agent,
    ...(context.model ? { 'gen_ai.request.model': context.model, 'llm.model_name': context.model } : {}),
    ...(context.effort ? { 'renshi.effort': context.effort } : {}),
    'renshi.session.id': context.sessionId,
    'renshi.session.name': context.sessionName,
    'renshi.chat.name': context.chatName,
    'renshi.project.name': context.projectName,
    ...(context.environmentName ? { 'renshi.environment.name': context.environmentName } : {})
  }

  // The user's message as the turn's input: words and attachment titles, never the prompt as sent.
  let input: string | undefined
  if (context.words !== undefined) {
    const attached = context.attachments.length ? `Attached: ${context.attachments.join(', ')}` : ''
    input = text([context.words, attached].filter(Boolean).join('\n\n') || '(attachments only)')
  }
  const inputAttributes = (): SpanAttributes =>
    contents && input !== undefined ? { 'gen_ai.input.messages': JSON.stringify([genAiMessage('user', input)]), 'input.value': input } : {}

  const root = sink.start(`invoke_agent ${context.agent}`, at, { 'gen_ai.operation.name': 'invoke_agent', 'openinference.span.kind': 'AGENT', ...common, ...inputAttributes() })

  const chats = new Map<string, ChatSpan<S>>()
  let chat: ChatSpan<S> | null = null
  /** Whether a chat span already carried the user's input (only the turn's first one does). */
  let inputSent = false
  let reply = ''
  let lastAnswerId: string | null = null
  const tools = new Map<string, { span: S; open: boolean }>()
  const notices = new Map<string, string>()
  let usage: TurnUsage | null = null
  let ended = false

  const closeChat = (at: number) => {
    if (!chat) return
    if (contents) sink.set(chat.span, { 'gen_ai.output.messages': JSON.stringify([genAiMessage('assistant', chat.text, chat.calls)]), 'output.value': chat.text })
    sink.end(chat.span, chat.finalAt ?? at)
    chat = null
  }
  const openChat = (id: string | null, reply: string, at: number): ChatSpan<S> => {
    closeChat(at)
    const span = sink.start(`chat ${context.model ?? context.agent}`, at, { 'gen_ai.operation.name': 'chat', 'openinference.span.kind': 'LLM', ...common, ...(inputSent ? {} : inputAttributes()) }, root)
    inputSent = true
    chat = { span, text: reply, calls: [] }
    if (id) chats.set(id, chat)
    return chat
  }

  const finishTool = (call: { span: S; open: boolean }, item: Extract<TracedItem, { kind: 'tool' }>, at: number) => {
    sink.set(call.span, {
      ...(contents
        ? {
            'gen_ai.tool.call.arguments': text(JSON.stringify(item.input ?? {})),
            'input.value': text(JSON.stringify(item.input ?? {})),
            ...(item.output !== undefined ? { 'gen_ai.tool.call.result': text(item.output), 'output.value': text(item.output) } : {})
          }
        : {}),
      ...(item.stopped ? { 'renshi.stopped': true } : {})
    })
    if (item.status === 'error' && !item.stopped) sink.fail(call.span, 'tool_error')
    sink.end(call.span, at)
    call.open = false
  }

  const onItem = (item: TracedItem, at: number) => {
    switch (item.kind) {
      case 'assistant': {
        const words = item.text.trim()
        if (!words) return
        const known = chats.get(item.id)
        const answer = known ?? openChat(item.id, '', at)
        answer.text = text(words)
        if (!item.streaming) answer.finalAt ??= at
        if (!known) lastAnswerId = item.id
        if (lastAnswerId === item.id) reply = answer.text
        return
      }
      case 'tool': {
        if (!item.name) return
        let call = tools.get(item.id)
        if (!call) {
          // A subagent's call goes under the call that started it; the agent's own calls are its model's tool calls.
          const parent = item.parent ? tools.get(item.parent) : undefined
          if (!parent) (chat ?? openChat(null, '', at)).calls.push({ type: 'tool_call', id: item.id, name: item.name })
          const span = sink.start(
            `execute_tool ${item.name}`,
            at,
            { 'gen_ai.operation.name': 'execute_tool', 'openinference.span.kind': 'TOOL', ...common, 'gen_ai.tool.name': item.name, 'tool.name': item.name, 'gen_ai.tool.call.id': item.id },
            parent?.span ?? root
          )
          call = { span, open: true }
          tools.set(item.id, call)
        }
        // A Codex call may be seen only at its end: started and ended here.
        if (call.open && (item.status !== 'running' || item.stopped)) finishTool(call, item, at)
        return
      }
      case 'notice':
        if (item.level === 'error') notices.set(item.id, item.text)
        return
      default:
        return
    }
  }

  return {
    item(item, at) {
      if (!ended) onItem(item, at)
    },
    usage(u) {
      if (ended) return
      const sum = (a?: number, b?: number) => (a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0))
      usage = {
        inputTokens: (usage?.inputTokens ?? 0) + u.inputTokens,
        outputTokens: (usage?.outputTokens ?? 0) + u.outputTokens,
        cacheReadTokens: (usage?.cacheReadTokens ?? 0) + u.cacheReadTokens,
        cacheWriteTokens: (usage?.cacheWriteTokens ?? 0) + u.cacheWriteTokens,
        ...(sum(usage?.costUsd, u.costUsd) !== undefined ? { costUsd: sum(usage?.costUsd, u.costUsd) } : {})
      }
    },
    end(outcome, at) {
      if (ended) return
      ended = true
      closeChat(at)
      // A background call, or one that never finished: it ends with its turn.
      for (const call of tools.values()) {
        if (!call.open) continue
        sink.set(call.span, { 'renshi.unfinished': true })
        sink.end(call.span, at)
        call.open = false
      }
      const noticeText = notices.size ? text([...notices.values()].join('\n')) : ''
      sink.set(root, {
        ...(contents && reply ? { 'gen_ai.output.messages': JSON.stringify([genAiMessage('assistant', reply)]), 'output.value': reply } : {}),
        ...(usage
          ? {
              'gen_ai.usage.input_tokens': usage.inputTokens,
              'gen_ai.usage.output_tokens': usage.outputTokens,
              'gen_ai.usage.cache_read.input_tokens': usage.cacheReadTokens,
              'gen_ai.usage.cache_creation.input_tokens': usage.cacheWriteTokens,
              ...(usage.costUsd !== undefined ? { 'gen_ai.usage.cost': usage.costUsd } : {})
            }
          : {}),
        ...(outcome === 'interrupted' ? { 'renshi.stopped': true } : {}),
        ...(contents && noticeText ? { 'renshi.notice': noticeText } : {})
      })
      if (outcome === 'error') sink.fail(root, contents && noticeText ? noticeText : 'agent_error')
      sink.end(root, at)
    }
  }
}
