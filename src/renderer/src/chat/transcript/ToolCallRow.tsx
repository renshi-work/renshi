import { useContext, useState } from 'react'
import { FilePenIcon, FileTextIcon, GitBranchIcon, GlobeIcon, MessageCircleQuestionIcon, SearchIcon, TerminalIcon, WrenchIcon, type LucideIcon } from 'lucide-react'
import { ToolPayloadBlock } from '@/chat/transcript/ToolPayloadBlock'
import { TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle } from '@renshi/design/components/trace'
import { useSettings } from '@/hooks/use-settings'
import { toolLabel, toolSummary } from '@/chat/transcript/tool-labels'
import { rowImages } from '@/chat/transcript/tool-images'
import { ToolThumbnails } from '@/chat/transcript/ToolImages'
import { ASK_TOOLS, toolCopies, toolIntent, toolKind, toolTarget, type ToolItem, type ToolKind } from '@/chat/transcript/transcript'
import { MessageActionMenu, copyText, type MessageAction } from '@/chat/transcript/MessageActions'
import type { AgentQuestion } from '../../../../shared/core/agents'
import { quoteMark } from '@/chat/transcript/transcript-quote'
import { useRevealItem } from '@/chat/transcript/use-reveal-item'
import { homeDir } from '@/lib/clients'
import { AppToolAnswer } from '../../../../features/apps/renderer'
import { TranscriptPlaceContext } from '@/chat/transcript/transcript-place'


const TOOL_ICONS: Record<ToolKind, LucideIcon> = {
  shell: TerminalIcon,
  read: FileTextIcon,
  edit: FilePenIcon,
  search: SearchIcon,
  browser: GlobeIcon,
  web: GlobeIcon,
  other: WrenchIcon
}

/** Targets that are paths, commands or patterns: set in mono. */
const MONO: Record<ToolKind, boolean> = { shell: true, read: true, edit: true, search: true, browser: false, web: true, other: false }

/** Renshi's own rows under a session's first message (main's sessions/drafts.ts, session.ts): a branch, a command. */
const PREPARATION: Record<string, LucideIcon | undefined> = { 'New branch': GitBranchIcon, 'Existing branch': GitBranchIcon, 'Setup script': TOOL_ICONS.other }

/** The icon of a call's row: its kind's, at the rows' size. */
function ToolIcon({ kind, name = '' }: { kind: ToolKind; name?: string }) {
  const Icon = PREPARATION[name] ?? TOOL_ICONS[kind]
  return (
    <TraceIcon>
      <Icon />
    </TraceIcon>
  )
}

/** The words of a call's row: a shell call's description alone (else its command), or a label and a short target. */
function ToolCallLine({ tool, cwd, mark, note }: { tool: ToolItem; cwd: string; mark?: ReturnType<typeof quoteMark>; note?: string }) {
  const kind = toolKind(tool.name)
  const status = tool.status === 'running' ? 'running' : tool.status === 'error' && !tool.stopped ? 'error' : undefined
  if (kind === 'shell') {
    const intent = toolIntent(tool.name, tool.input)
    return (
      <TraceLine status={status} {...mark}>
        <ToolIcon kind={kind} />
        <TraceTitle variant={intent ? 'default' : 'mono'} className="min-w-0 shrink truncate">{intent ?? (toolSummary(tool.name, tool.input) || toolLabel(tool.name))}</TraceTitle>
        {tool.background && <TraceDescription className="shrink-0">background</TraceDescription>}
      </TraceLine>
    )
  }
  const target = toolTarget(tool, cwd, homeDir())
  return (
    <TraceLine status={status} {...mark}>
      <ToolIcon kind={kind} name={tool.name} />
      <TraceTitle variant="strong" className="shrink-0">{toolLabel(tool.name)}</TraceTitle>
      {target && <TraceDescription variant={MONO[kind] || PREPARATION[tool.name] ? 'mono' : 'default'} className="min-w-0 shrink truncate">{target}</TraceDescription>}
      {note && <TraceDescription className="shrink-0">· {note}</TraceDescription>}
    </TraceLine>
  )
}

/** The questions a call asked and the user's answers (`renshiAnswers`, set by main when the user answered). */
function askedQuestions(tool: ToolItem): { questions: AgentQuestion[]; answers: string[][] | 'skipped' | undefined } {
  const input = tool.input && typeof tool.input === 'object' ? (tool.input as Record<string, unknown>) : {}
  const questions = Array.isArray(input.questions)
    ? (input.questions as AgentQuestion[])
    : typeof input.question === 'string'
      ? [{ question: input.question, options: [] }]
      : []
  // `vqaAnswers`: legacy vQA name, kept for data saved before the rename.
  const given = input.renshiAnswers ?? input.vqaAnswers
  const answers = given === 'skipped' ? 'skipped' : Array.isArray(given) ? (given as string[][]) : undefined
  return { questions, answers }
}

/** A call that asked the user questions: "Asked 3 questions · Scope: Checkout only · …", opening to each question and answer. */
function AskedRow({ tool }: { tool: ToolItem }) {
  const [open, setOpen] = useState(false)
  useRevealItem((id) => id === tool.id, () => setOpen(true))
  const mark = quoteMark(tool.id, 'tool', tool.name)
  const { questions, answers } = askedQuestions(tool)
  const asked = questions.length === 1 ? 'Asked a question' : `Asked ${questions.length || ''} questions`.replace('  ', ' ')
  const answerOf = (i: number) => (Array.isArray(answers) ? (answers[i] ?? []).join(', ') : '')
  const summary =
    answers === 'skipped'
      ? 'Skipped'
      : Array.isArray(answers)
        ? questions.map((q, i) => (questions.length > 1 ? `${q.header || `Question ${i + 1}`}: ${answerOf(i)}` : answerOf(i))).join(' · ')
        : ''
  const line = (
    <TraceLine status={tool.status === 'running' ? 'running' : undefined} {...(tool.status === 'running' || !questions.length ? mark : {})}>
      <TraceIcon>
        <MessageCircleQuestionIcon />
      </TraceIcon>
      <TraceTitle variant="strong" className="shrink-0">{asked}</TraceTitle>
      {summary && <TraceDescription className="min-w-0 shrink truncate">{summary}</TraceDescription>}
    </TraceLine>
  )
  if (tool.status === 'running' || !questions.length) return line
  return (
    <TraceCollapsible open={open} onOpenChange={setOpen} {...mark}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="flex flex-col gap-2">
        {questions.map((q, i) => (
          <div key={i} className="flex flex-col gap-0.5 text-sm">
            <span className="text-muted-foreground">{q.question}</span>
            <span>{answers === 'skipped' ? 'Skipped' : answerOf(i) || '—'}</span>
          </div>
        ))}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

/** A row's right-click menu: what of its call can be copied (`toolCopies`). */
export function toolCopyActions(tool: ToolItem, children?: ToolItem[]): MessageAction[] {
  return toolCopies(tool, children).map(({ label, text }) => ({ kind: 'copy', label, run: () => copyText(text) }))
}

/**
 * One tool call: a quiet, compact row that opens to its input and output; right-click copies its command, path or output.
 * `note`: a word after it ("its page did not load").
 */
export function ToolCallRow({ tool, cwd, sessionId, note }: { tool: ToolItem; cwd: string; sessionId: string; note?: string }) {
  return (
    <MessageActionMenu actions={toolCopyActions(tool)}>
      <ToolCallBody tool={tool} cwd={cwd} sessionId={sessionId} note={note} />
    </MessageActionMenu>
  )
}

function ToolCallBody({ tool, cwd, sessionId, note }: { tool: ToolItem; cwd: string; sessionId: string; note?: string }) {
  if (ASK_TOOLS.has(tool.name)) return <AskedRow tool={tool} />
  return <CallRow tool={tool} cwd={cwd} sessionId={sessionId} note={note} />
}

function CallRow({ tool, cwd, sessionId, note }: { tool: ToolItem; cwd: string; sessionId: string; note?: string }) {
  const { expandToolCalls } = useSettings()
  const [open, setOpen] = useState(expandToolCalls)
  useRevealItem((id) => id === tool.id, () => setOpen(true))
  const place = useContext(TranscriptPlaceContext)
  const mark = quoteMark(tool.id, 'tool', tool.name)
  if (tool.status === 'running') return <ToolCallLine tool={tool} cwd={cwd} mark={mark} note={note} />
  const line = <ToolCallLine tool={tool} cwd={cwd} note={note} />
  const images = rowImages(tool)

  return (
    <TraceCollapsible open={open} onOpenChange={setOpen} {...mark}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="flex flex-col gap-2">
        <ToolPayloadBlock title="Input" value={tool.input} />
        {(tool.output || images.length > 0) && (
          <ToolPayloadBlock title="Output" value={tool.output ?? ''} error={tool.status === 'error'}>
            {images.length > 0 && <ToolThumbnails title={toolLabel(tool.name)} images={images} sessionId={sessionId} />}
          </ToolPayloadBlock>
        )}
        {tool.app && place && <AppToolAnswer row={tool.app} sessionId={place.sessionId} chatId={place.chatId} itemId={tool.id} />}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}
