import { useState, type KeyboardEvent } from 'react'
import { useData, useToolCall } from '@renshi/app'
import { Alert, AlertDescription, Button, Spinner } from '@renshi/ui'
import { ArchiveIcon, CheckIcon, CircleAlertIcon, FolderInputIcon, MailOpenIcon, StarIcon, TagIcon, Trash2Icon, type LucideIcon } from 'lucide-react'
import { mail } from '../calls'
import { said } from '../compose/context'
import { SEND_KEY } from '../compose/writer'
import type { Action, AgentAction, AgentActionState } from '../types'
import { actionContext, actionIdOf, actionWords, conversationsText, savedAction } from './data'
import { AgentPage, CallState, KeyHint, NotInChat, RowMailbox, useMailboxes, useModelContext } from './parts'
import { pageTools } from './tools'

/** The first conversations the card lists; the others are "+N more". */
const SHOWN = 5

const ICONS: Record<Action['kind'], LucideIcon> = {
  archive: ArchiveIcon,
  delete: Trash2Icon,
  deleteForGood: Trash2Icon,
  spam: CircleAlertIcon,
  notSpam: FolderInputIcon,
  inbox: FolderInputIcon,
  move: FolderInputIcon,
  label: TagIcon,
  read: MailOpenIcon,
  star: StarIcon
}

/**
 * `/agent/action`, the page of the agent's actions in the chat (`archive`, `move`, `label`, `mark_read`, `star`): over 5
 * conversations, a card to confirm ("Archive 12 conversations?", the first 5, +N more, Archive / Cancel), then Undo;
 * at most 5, done already, with Undo. Drawn from the call's saved data and the action as Mail keeps it now.
 */
export function AgentActionPage() {
  const call = useToolCall()
  if (!call) return <NotInChat />
  const id = actionIdOf(call.data)
  if (!id) return <CallState failed={call.status === 'failed'} label="Working…" />
  return <ConfirmCard id={id} saved={savedAction(call.data)} />
}

function ConfirmCard({ id, saved }: { id: string; saved?: AgentAction }) {
  const live = useData(() => Promise.resolve(mail.agentAction(id)), [id])
  const mailboxes = useMailboxes()
  /** The state the user's press gave, until Mail says so too. */
  const [pressed, setPressed] = useState<{ state: AgentActionState; was: AgentActionState }>()
  const [busy, setBusy] = useState<'confirm' | 'cancel' | 'undo'>()
  const [error, setError] = useState<string>()
  const kept = live.data ?? saved
  const action: AgentAction | undefined = kept && (pressed && pressed.was === kept.state ? { ...kept, state: pressed.state } : kept)
  // Gone from Mail (null): what was saved, no longer to act on.
  const state: AgentActionState | undefined = action && (live.data === null && action.state === 'pending' ? 'expired' : action.state)
  // Saved as the tool answered: done at once (at most 5 conversations), or waiting for Confirm.
  useModelContext(action && state && actionContext({ ...action, state }, { asked: saved?.state !== 'done' }))

  if (live.loading && !action) return <CallState label="Working…" />
  if (!action || !state) return <CallState failed label="" />

  const words = actionWords(action.action, action.count)
  const Icon = ICONS[action.action.kind]
  const press = async (what: 'confirm' | 'cancel' | 'undo', next: AgentActionState) => {
    if (busy) return
    setBusy(what)
    setError(undefined)
    try {
      if (what === 'undo') await pageTools.undoAction(id)
      else await pageTools.confirmAction(id, what === 'confirm')
      setPressed({ state: next, was: state })
    } catch (err) {
      setError(said(err))
    } finally {
      setBusy(undefined)
    }
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (state !== 'pending' || e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
    e.preventDefault()
    void press('confirm', 'done')
  }
  const more = action.count - Math.min(SHOWN, action.first.length)

  return (
    <AgentPage label="Confirm" onKeyDown={onKeyDown}>
      <div className="flex gap-3 px-3 pt-3 pb-2">
        <span className="flex size-8 flex-none items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Icon className="size-4" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-semibold">{state === 'done' ? words.done : state === 'pending' ? words.question : words.question.replace(/\?$/, '')}</span>
          <span className="text-xs text-muted-foreground">
            {state === 'pending'
              ? 'The agent asks first: nothing changes until you confirm.'
              : state === 'done'
                ? action.said || 'Done.'
                : state === 'undone'
                  ? 'Undone: nothing changed.'
                  : state === 'cancelled'
                    ? 'Cancelled: nothing changed.'
                    : 'Not confirmed in time: nothing changed. Ask the agent again.'}
          </span>
        </div>
      </div>
      <ul className="mx-3 mb-2 flex flex-col rounded-lg border">
        {action.first.slice(0, SHOWN).map((c) => (
          <li key={`${c.account}:${c.thread}`} className="flex min-h-8 items-center gap-2 border-b px-2.5 last:border-b-0">
            <RowMailbox mailboxes={mailboxes} account={c.account} />
            <span className="w-31 flex-none truncate">{c.people || 'No one'}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{c.subject.trim() || 'No subject'}</span>
          </li>
        ))}
        {more > 0 && <li className="flex min-h-8 items-center px-2.5 text-xs text-muted-foreground">+{more.toLocaleString('en-GB')} more</li>}
      </ul>
      {error && (
        <div className="px-3 pb-2">
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </div>
      )}
      <footer className="flex flex-wrap items-center gap-1.5 border-t px-3 py-2">
        {state === 'pending' ? (
          <>
            <Button size="sm" disabled={!!busy} aria-keyshortcuts={SEND_KEY.aria} onClick={() => void press('confirm', 'done')}>
              {busy === 'confirm' && <Spinner data-icon="inline-start" />}
              {words.button}
            </Button>
            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void press('cancel', 'cancelled')}>
              Cancel
            </Button>
            <span className="flex-1" />
            <span className="hidden text-xs text-muted-foreground @md:flex">
              <KeyHint keys={SEND_KEY.label}>{words.button.toLowerCase()}</KeyHint>
            </span>
          </>
        ) : state === 'done' ? (
          <>
            <span className="flex items-center gap-1.5 text-xs text-success-text">
              <CheckIcon className="size-3.5" />
              Done
            </span>
            <span className="flex-1" />
            {action.undo && (
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void press('undo', 'undone')}>
                {busy === 'undo' && <Spinner data-icon="inline-start" />}
                Undo
              </Button>
            )}
          </>
        ) : (
          <span className="text-xs text-muted-foreground">{conversationsText(action.count)} left as they were.</span>
        )}
      </footer>
    </AgentPage>
  )
}
