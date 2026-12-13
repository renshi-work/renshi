import type { TranscriptItem } from '../../../shared/core/transcript'
import type { FeedbackSpan, FeedbackTrace } from '../shared'

export type { FeedbackSpan, FeedbackTrace }

/**
 * "Conversation" as a Sentry trace, beside `chat.md`: the same turns as `gen_ai.*` spans, so Sentry's Explore → Agents
 * → Conversations shows them turn by turn (each call with its input and output). Pure: plain data, core's
 * `sendFeedback` turns it into spans.
 */

export interface ChatTraceOptions {
  /** A new id for each report, so two reports of one chat stay apart. */
  conversationId: string
  /** The agent's name (Claude Code, Codex…) and the chat's model, when set. */
  agent: string
  model?: string
  /** Paths taken out (core's `redactPaths`), run on every text. */
  redact(text: string): string
  /** What a message's attachment is called (core's `attachableTitle`). */
  attachmentTitle(a: Attachment): string
  /** Milliseconds: the end of what has no end yet. */
  now: number
}

/** One of a user message's attachments. */
type Attachment = NonNullable<Extract<TranscriptItem, { kind: 'user' }>['artifacts']>[number]

/** The longest text one attribute carries. */
export const MAX_VALUE = 8000

function cut(text: string): string {
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}… (cut, ${text.length} characters)` : text
}

const message = (role: 'user' | 'assistant', content: string, extra: object[] = []) => ({ role, parts: [...(content ? [{ type: 'text', content }] : []), ...extra] })

interface Turn {
  span: FeedbackSpan
  /** The user's message, until the turn's first model span carries it. */
  input: string | null
  chat: { span: FeedbackSpan; text: string; calls: object[] } | null
  chats: Array<{ span: FeedbackSpan; text: string; calls: object[] }>
  reply: string
  notices: string[]
}

/** The items (already cut to the turns sent) as spans: an `invoke_agent` per user message, a `chat` per reply, an `execute_tool` per call. */
export function chatTrace(items: readonly TranscriptItem[], o: ChatTraceOptions): FeedbackTrace {
  const sec = (ms: number) => ms / 1000
  const text = (s: string) => cut(o.redact(s))
  const common = { 'gen_ai.conversation.id': o.conversationId, 'gen_ai.agent.name': o.agent, ...(o.model ? { 'gen_ai.request.model': o.model } : {}) }
  const spans: FeedbackSpan[] = []
  const tools = new Map<string, FeedbackSpan>()
  let turn: Turn | null = null

  // When an item ends: when the next one starts (the transcript keeps no end times), or now.
  const endOf = (i: number) => sec(items[i + 1]?.ts ?? o.now)

  const openTurn = (ts: number, input: string | null): Turn => {
    const span: FeedbackSpan = {
      name: `invoke_agent ${o.agent}`,
      op: 'gen_ai.invoke_agent',
      start: sec(ts),
      end: sec(ts),
      attributes: { 'gen_ai.operation.name': 'invoke_agent', ...common, ...(input !== null ? { 'gen_ai.input.messages': JSON.stringify([message('user', input)]) } : {}) },
      children: []
    }
    spans.push(span)
    return { span, input, chat: null, chats: [], reply: '', notices: [] }
  }
  const closeTurn = (t: Turn, end: number | null) => {
    for (const chat of t.chats) chat.span.attributes['gen_ai.output.messages'] = JSON.stringify([message('assistant', chat.text, chat.calls)])
    if (t.reply) t.span.attributes['gen_ai.output.messages'] = JSON.stringify([message('assistant', t.reply)])
    if (t.notices.length) {
      t.span.attributes['renshi.notice'] = cut(t.notices.join('\n'))
      t.span.error = 'agent_error'
    }
    t.span.end = Math.max(end ?? 0, ...t.span.children.map((c) => c.end), t.span.start)
  }
  const openChat = (t: Turn, ts: number, end: number, reply: string) => {
    const span: FeedbackSpan = {
      name: `chat ${o.model ?? o.agent}`,
      op: 'gen_ai.chat',
      start: sec(ts),
      end,
      attributes: { 'gen_ai.operation.name': 'chat', ...common, ...(t.input !== null ? { 'gen_ai.input.messages': JSON.stringify([message('user', t.input)]) } : {}) },
      children: []
    }
    t.input = null
    t.span.children.push(span)
    t.chat = { span, text: reply, calls: [] }
    t.chats.push(t.chat)
    return t.chat
  }

  for (const [i, item] of items.entries()) {
    switch (item.kind) {
      case 'user': {
        if (turn) closeTurn(turn, sec(item.ts))
        const attached = (item.artifacts ?? []).map(o.attachmentTitle)
        const words = [item.text, attached.length ? `Attached: ${attached.join(', ')}` : ''].filter(Boolean).join('\n\n')
        turn = openTurn(item.ts, text(words || '(attachments only)'))
        break
      }
      case 'assistant': {
        if (!item.text.trim()) break
        turn ??= openTurn(item.ts, null)
        const reply = text(item.text.trim())
        openChat(turn, item.ts, endOf(i), reply)
        turn.reply = reply
        break
      }
      case 'tool': {
        if (!item.name) break
        turn ??= openTurn(item.ts, null)
        const failed = item.status === 'error' && !item.stopped
        const span: FeedbackSpan = {
          name: `execute_tool ${item.name}`,
          op: 'gen_ai.execute_tool',
          start: sec(item.ts),
          end: endOf(i),
          attributes: {
            'gen_ai.operation.name': 'execute_tool',
            ...common,
            'gen_ai.tool.name': item.name,
            'gen_ai.tool.call.id': item.id,
            'gen_ai.tool.call.arguments': text(JSON.stringify(item.input ?? {})),
            ...(item.output !== undefined ? { 'gen_ai.tool.call.result': text(item.output) } : {}),
            ...(item.stopped ? { 'renshi.stopped': true } : {}),
            ...(item.status === 'running' && !item.stopped ? { 'renshi.unfinished': true } : {})
          },
          ...(failed ? { error: 'tool_error' } : {}),
          children: []
        }
        tools.set(item.id, span)
        // A subagent's call goes under the call that started it; the agent's own calls are its model's tool calls.
        const parent = item.parent ? tools.get(item.parent) : undefined
        if (parent) {
          parent.children.push(span)
        } else {
          const chat = turn.chat ?? openChat(turn, item.ts, sec(item.ts), '')
          chat.calls.push({ type: 'tool_call', id: item.id, name: item.name })
          turn.span.children.push(span)
        }
        break
      }
      case 'notice':
        if (item.level === 'error') (turn ??= openTurn(item.ts, null)).notices.push(text(item.text))
        break
      case 'turn-end':
        if (!turn) break
        if (item.stopped) turn.span.attributes['renshi.stopped'] = true
        closeTurn(turn, sec(item.ts))
        turn = null
        break
    }
  }
  if (turn) closeTurn(turn, sec(o.now))
  // A call's subagent can outlast it: a parent ends after its children.
  const stretch = (s: FeedbackSpan): number => (s.end = Math.max(s.end, s.start, ...s.children.map(stretch)))
  spans.forEach(stretch)
  return { conversationId: o.conversationId, spans }
}

/** The longest pause kept between two turns, in seconds. */
export const MAX_PAUSE = 60

/**
 * The trace moved up to `now` (milliseconds), each pause between turns cut to `MAX_PAUSE`: Sentry finds a feedback's
 * trace only near the feedback's time (about a day and a half), and Explore by the spans' times, so a chat left for
 * days would send a trace no one sees. Each turn keeps its length and its spans their places in it; its real start
 * goes in `renshi.started_at`.
 */
export function compactTimeline(trace: FeedbackTrace, now: number): FeedbackTrace {
  if (!trace.spans.length) return trace
  // How much earlier each turn moves: the sum of the pauses cut before it.
  let cut = 0
  let lastEnd: number | null = null
  const earlier = trace.spans.map((turn) => {
    if (lastEnd !== null && turn.start - lastEnd > MAX_PAUSE) cut += turn.start - lastEnd - MAX_PAUSE
    lastEnd = Math.max(lastEnd ?? turn.end, turn.end)
    return cut
  })
  const later = now / 1000 - Math.max(...trace.spans.map((turn, i) => turn.end - earlier[i]))
  const moved = (s: FeedbackSpan, by: number): FeedbackSpan => ({ ...s, start: s.start + by, end: s.end + by, children: s.children.map((c) => moved(c, by)) })
  const spans = trace.spans.map((turn, i) => {
    const span = moved(turn, later - earlier[i])
    span.attributes = { ...turn.attributes, 'renshi.started_at': new Date(turn.start * 1000).toISOString() }
    return span
  })
  return { ...trace, spans }
}

/**
 * What the trace sends that `chat.md` does not: each tool call's input and output (subagents' calls indented under the
 * call that started them), as the dialog shows it under the turns. Empty without a call.
 */
export function traceText(trace: FeedbackTrace): string {
  const lines: string[] = []
  const walk = (spans: FeedbackSpan[], depth: number) => {
    for (const s of spans) {
      const a = s.attributes
      if (s.op === 'gen_ai.execute_tool') {
        const pad = '  '.repeat(depth)
        lines.push(`${pad}${String(a['gen_ai.tool.name'])}${s.error ? ' (failed)' : ''}`)
        lines.push(`${pad}  input: ${String(a['gen_ai.tool.call.arguments'] ?? '')}`)
        if (a['gen_ai.tool.call.result'] !== undefined) lines.push(`${pad}  output: ${String(a['gen_ai.tool.call.result'])}`)
        walk(s.children, depth + 1)
      } else {
        walk(s.children, depth)
      }
    }
  }
  walk(trace.spans, 0)
  return lines.join('\n')
}
