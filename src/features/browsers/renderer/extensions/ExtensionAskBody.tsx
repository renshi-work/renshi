import { PuzzleIcon } from 'lucide-react'
import type { AgentQuestion } from '../../../../shared/core/agents'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import type { ExtensionAsk } from '../../shared'
import { BrowserKindMark } from '../BrowserKindMark'
import { ExtensionCallout } from './ExtensionCallout'
import { ExtensionIcon } from './ExtensionIcon'

/**
 * The card of `request_browser_extension` (boards 5f, 5g) inside core's `AskCard`: the agent asks to add an extension
 * to an identity, or to let agents use one already there. Its answers are the question's options (`EXTENSION_ASK_ANSWERS`),
 * the last the main one in looks. The focus (so ↵) and Esc are the first ("Don’t add", "Don’t allow"), as a skip is:
 * nothing changes; what widens access is only ever a click, never a stray Enter as the card shows up.
 */
export function ExtensionAskBody({
  ask,
  question,
  count,
  onAnswer
}: {
  ask: ExtensionAsk
  /** The one question main asked with it: its title and the answers' labels. */
  question: AgentQuestion
  count?: string
  onAnswer: (answers: string[][] | null) => void
}) {
  const labels = question.options.map((o) => o.label)
  const add = ask.kind === 'add'
  const answer = (label: string) => onAnswer([[label]])
  return (
    <div
      className="flex flex-col gap-3"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
        e.preventDefault()
        e.stopPropagation()
        onAnswer(null)
      }}
    >
      <div className="flex items-start gap-2">
        <PuzzleIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0 flex-1 text-sm font-medium wrap-anywhere">{question.question}</div>
        {count && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{count}</span>}
      </div>
      <p className="-mt-1.5 flex flex-wrap items-center gap-1 pl-6 text-xs text-muted-foreground">
        {add ? 'The agent asks to add an extension on' : 'The agent asks to use an extension on'}
        <BrowserKindMark kind="identity" className="text-foreground" />
        <span className="font-medium text-foreground">{ask.identity.name}</span>
      </p>
      <div className="flex items-center gap-3">
        <ExtensionIcon icon={ask.extension.icon} className="size-7" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{ask.extension.name}</span>
          <span className="text-xs text-muted-foreground">{add ? `${ask.extension.version ? `${ask.extension.version}, ` : ''}from the Chrome Web Store` : 'Agents can’t use it today.'}</span>
        </div>
      </div>
      {add ? (
        <>
          {ask.can.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">It can</span>
              <Lines lines={ask.can} />
            </div>
          )}
          {!!ask.gaps?.length && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Doesn’t work in Renshi</span>
              <Lines lines={ask.gaps.map((gap) => `${gap.what} ${gap.why}`)} />
            </div>
          )}
        </>
      ) : ask.warning ? (
        // The same warning as Settings' "Agents can use it" (4f).
        <ExtensionCallout title={ask.warning.title}>
          {ask.can.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </ExtensionCallout>
      ) : (
        <div className="flex flex-col gap-1 text-sm">
          {ask.can.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {!add && <span className="mr-auto text-xs text-muted-foreground">For every chat, until you turn it off in Settings.</span>}
        {labels.map((label, i) => {
          const refuse = i === 0
          return (
            <Button
              key={label}
              variant={i === labels.length - 1 ? 'default' : 'outline'}
              size="sm"
              {...(refuse && { 'data-ask-default': true })}
              onClick={() => answer(label)}
            >
              {label}
              {refuse && <Kbd>Esc</Kbd>}
            </Button>
          )
        })}
      </div>
    </div>
  )
}

function Lines({ lines }: { lines: string[] }) {
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {lines.map((line) => (
        <li key={line} className="flex gap-2">
          <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground" />
          <span className="min-w-0 flex-1">{line}</span>
        </li>
      ))}
    </ul>
  )
}
