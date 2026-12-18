import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronDownIcon, PlusIcon, UserRoundXIcon, XIcon } from 'lucide-react'
import { Avatar, AvatarFallback } from '@renshi/design/components/avatar'
import { Button } from '@renshi/design/components/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@renshi/design/components/command'
import { Input } from '@renshi/design/components/input'
import { Spinner } from '@renshi/design/components/spinner'
import { Textarea } from '@renshi/design/components/textarea'
import { cn } from '@/lib/utils'
import { errorMessage } from '@/lib/errors'
import { KEY_REFUSED, LINEAR_PRIORITIES, type LinearAssignee, type LinearLabel, type LinearOptions, type LinearOptionsResult } from '../shared'
import { buildTicket, setTicket, toggleLabel, type FeedbackBatch, type FeedbackNote } from './feedback-notes'
import { getState, saveState } from './feedback-store'

type Props = {
  batch: FeedbackBatch
  notes: FeedbackNote[]
  /** Back to the batch: cancelled, or pushed (the batch then has its ticket). */
  onClose: () => void
}

/** A batch on its way to Linear: the API key the first time, then the ticket's title, who gets it, its priority and its labels. */
export function PushForm({ batch, notes, onClose }: Props) {
  const [result, setResult] = useState<LinearOptionsResult | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let left = false
    window.devFeedback?.linearOptions().then(
      (next) => !left && setResult(next),
      (err) => !left && setError(errorMessage(err))
    )
    return () => {
      left = true
    }
  }, [attempt])

  if (result && 'options' in result) return <TicketForm options={result.options} batch={batch} notes={notes} onKeyRefused={() => setResult({ key: 'refused' })} onClose={onClose} />
  if (result) return <KeyForm refused={result.key === 'refused'} onResult={setResult} onClose={onClose} />
  return (
    <>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner /> Reading Linear
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!error}
          onClick={() => {
            setError('')
            setAttempt(attempt + 1)
          }}
        >
          Try again
        </Button>
      </div>
    </>
  )
}

function KeyForm({ refused, onResult, onClose }: { refused: boolean; onResult: (result: LinearOptionsResult) => void; onClose: () => void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(refused ? 'Linear refused this key.' : '')
  const connect = async (event: FormEvent) => {
    event.preventDefault()
    if (!key.trim() || busy || !window.devFeedback) return
    setBusy(true)
    setError('')
    try {
      const result = await window.devFeedback.linearConnect(key)
      if ('options' in result) return onResult(result)
      setError('Linear refused this key.')
    } catch (err) {
      setError(errorMessage(err))
    }
    setBusy(false)
  }
  return (
    <form className="flex flex-col gap-2" onSubmit={(event) => void connect(event)}>
      <span className="text-sm font-medium">Connect Linear</span>
      <p className="text-xs text-muted-foreground">
        Paste your personal API key (Linear › Settings › Security & access). It is stored encrypted on this computer.
      </p>
      <Input autoFocus type="password" value={key} onChange={(event) => setKey(event.target.value)} aria-label="Linear API key" aria-invalid={!!error} />
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!key.trim() || busy}>
          {busy && <Spinner data-icon="inline-start" />}
          Connect
        </Button>
      </div>
    </form>
  )
}

/** Searches the names only: a label's value is its id, whose letters would match too. */
const byName = (_id: string, search: string, names?: string[]) => (names?.some((name) => name.toLowerCase().includes(search.trim().toLowerCase())) ? 1 : 0)

/** Not `autoFocus` with `onFocus`: React sends no focus event for it. */
const focusTitle = (field: HTMLTextAreaElement | null) => {
  field?.focus()
  field?.select()
}

type FieldMenu = 'assignee' | 'priority' | 'labels'

function TicketForm({ options, batch, notes, onKeyRefused, onClose }: Props & { options: LinearOptions; onKeyRefused: () => void }) {
  const [title, setTitle] = useState<string | null>(null)
  const [assigneeId, setAssigneeId] = useState<string | null>(options.assigneeId)
  const [priority, setPriority] = useState(0)
  const [labelIds, setLabelIds] = useState(options.labelIds)
  const [menu, setMenu] = useState<FieldMenu | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const assignee = options.assignees.find(({ id }) => id === assigneeId) ?? null
  const ticket = buildTicket(batch, notes)
  const labels = options.labelGroups.flatMap((group) => group.labels)

  const toggle = (next: FieldMenu) => setMenu(menu === next ? null : next)
  // The focus goes back to the field the menu is of.
  const closeMenu = () => {
    formRef.current?.querySelector<HTMLElement>('button[aria-expanded="true"]')?.focus()
    setMenu(null)
  }
  const push = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || !window.devFeedback) return
    setMenu(null)
    setError('')
    setBusy(true)
    try {
      const issue = await window.devFeedback.linearPush({ ...ticket, title: title?.trim() || ticket.title, assignee, priority, labelIds })
      // The state of now: notes may have changed meanwhile, and the panel may be closed.
      saveState(setTicket(getState(), batch.id, issue, new Date().toISOString()))
      onClose()
    } catch (err) {
      const message = errorMessage(err)
      if (message === KEY_REFUSED) return onKeyRefused()
      setError(`${message} Your notes and choices are still here.`)
      setBusy(false)
    }
  }
  // The widget's own Escape closes the menu first, whatever has the focus in it.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !menu) return
    event.stopPropagation()
    closeMenu()
  }

  return (
    <form ref={formRef} className="flex flex-col gap-2" onSubmit={(event) => void push(event)} onKeyDown={onKeyDown}>
      <div className="flex items-start gap-2">
        <span className="w-16 shrink-0 pt-1.5 text-xs text-muted-foreground">Title</span>
        {/* A text area, to show a long title whole, but still one line of text: Enter pushes. The suggestion is selected, so
            typing replaces it; left empty, the suggestion is the title. */}
        <Textarea
          ref={focusTitle}
          rows={1}
          aria-label="Title"
          // eslint-disable-next-line shadcn/no-restyle -- One line, as tall as the rows under it, until the title wraps.
          className="min-h-7 min-w-0 flex-1 resize-none py-1"
          value={title ?? ticket.title}
          placeholder={ticket.title}
          disabled={busy}
          onChange={(event) => setTitle(event.target.value.replace(/\s*\n\s*/g, ' '))}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }}
        />
      </div>
      <Row label="Assign to" chosen={assignee?.name ?? 'Nobody'} open={menu === 'assignee'} disabled={busy} onToggle={() => toggle('assignee')} value={<AssigneeName assignee={assignee} />}>
        <Choices label="Assign to" value={assigneeId ?? 'nobody'}>
          {[true, false].map((agent) => (
            <CommandGroup key={String(agent)} heading={agent ? 'Agents' : 'People'}>
              {options.assignees
                .filter((one) => one.agent === agent)
                .map((one) => (
                  <Choice
                    key={one.id}
                    id={one.id}
                    checked={one.id === assigneeId}
                    hint={one.agent ? 'Starts right away' : one.you ? 'You' : undefined}
                    onSelect={() => {
                      setAssigneeId(one.id)
                      closeMenu()
                    }}
                  >
                    <AssigneeName assignee={one} />
                  </Choice>
                ))}
              {!agent && (
                <Choice
                  id="nobody"
                  checked={assigneeId === null}
                  hint="Decide later"
                  onSelect={() => {
                    setAssigneeId(null)
                    closeMenu()
                  }}
                >
                  <AssigneeName assignee={null} />
                </Choice>
              )}
            </CommandGroup>
          ))}
        </Choices>
      </Row>

      <Row label="Priority" chosen={LINEAR_PRIORITIES[priority]} open={menu === 'priority'} disabled={busy} onToggle={() => toggle('priority')} value={<PriorityName priority={priority} />}>
        <Choices label="Priority" value={LINEAR_PRIORITIES[priority]}>
          <CommandGroup>
            {LINEAR_PRIORITIES.map((name, index) => (
              <Choice
                key={name}
                id={name}
                checked={index === priority}
                onSelect={() => {
                  setPriority(index)
                  closeMenu()
                }}
              >
                <PriorityName priority={index} />
              </Choice>
            ))}
          </CommandGroup>
        </Choices>
      </Row>

      <div className="flex items-start gap-2">
        <span className="w-16 shrink-0 pt-1 text-xs text-muted-foreground">Labels</span>
        <div className="flex min-w-0 flex-1 flex-wrap gap-1">
          {labels
            .filter(({ id }) => labelIds.includes(id))
            .map((label) => (
              <Button
                key={label.id}
                type="button"
                variant="outline"
                size="xs"
                className="max-w-full"
                disabled={busy}
                aria-label={`Remove the label ${label.name}`}
                onClick={() => setLabelIds(toggleLabel(options.labelGroups, labelIds, label.id))}
              >
                <LabelName label={label} />
                <XIcon data-icon="inline-end" />
              </Button>
            ))}
          <Button type="button" variant="ghost" size="xs" disabled={busy} aria-expanded={menu === 'labels'} onClick={() => toggle('labels')}>
            <PlusIcon data-icon="inline-start" />
            Add
          </Button>
        </div>
      </div>
      {menu === 'labels' && (
        <Command label="Labels" filter={byName} variant="outline" className="h-auto">
          <CommandInput autoFocus placeholder="Search labels" />
          <CommandList className="max-h-48">
            <CommandEmpty>No label found</CommandEmpty>
            {options.labelGroups.map((group) => (
              <CommandGroup key={group.id} heading={`${group.name ?? 'Other'}${group.single ? ', pick one' : ''}`}>
                {group.labels.map((label) => (
                  <Choice
                    key={label.id}
                    id={label.id}
                    keywords={[label.name]}
                    checked={labelIds.includes(label.id)}
                    onSelect={() => setLabelIds(toggleLabel(options.labelGroups, labelIds, label.id))}
                  >
                    <LabelName label={label} />
                  </Choice>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      )}

      {error && (
        <p role="alert" className="text-xs wrap-break-word text-destructive">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          {busy && <Spinner data-icon="inline-start" />}
          {busy ? 'Pushing…' : error ? 'Try again' : 'Push'}
        </Button>
      </div>
    </form>
  )
}

/** A field with its menu under it, in the panel: a portal would be outside the widget, which keeps its own events (FeedbackWidget). */
function Row({
  label,
  chosen,
  value,
  open,
  disabled,
  onToggle,
  children
}: {
  label: string
  /** The value in words, for a screen reader. */
  chosen: string
  value: ReactNode
  open: boolean
  disabled: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <>
      <div className="flex items-center gap-2">
        <span className="w-16 shrink-0 text-xs text-muted-foreground">{label}</span>
        <Button type="button" variant="outline" size="sm" className="min-w-0 flex-1 justify-between" aria-label={`${label}: ${chosen}`} aria-expanded={open} disabled={disabled} onClick={onToggle}>
          {value}
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </div>
      {open && children}
    </>
  )
}

const focusList = (list: HTMLElement | null) => list?.focus()

/** A list without a search line: it takes the focus itself, for the arrow keys. */
function Choices({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <Command label={label} defaultValue={value} variant="outline" className="h-auto" ref={focusList}>
      <CommandList className="max-h-64">{children}</CommandList>
    </Command>
  )
}

function Choice({ id, keywords, checked, hint, onSelect, children }: { id: string; keywords?: string[]; checked: boolean; hint?: string; onSelect: () => void; children: ReactNode }) {
  return (
    <CommandItem value={id} keywords={keywords} data-checked={checked} onSelect={onSelect}>
      {children}
      {hint && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{hint}</span>}
    </CommandItem>
  )
}

function AssigneeName({ assignee }: { assignee: LinearAssignee | null }) {
  return (
    <span className="flex min-w-0 items-center gap-2 font-normal">
      {assignee ? (
        <Avatar className="size-5">
          <AvatarFallback>
            <span className={cn('flex size-full items-center justify-center rounded-full text-xs uppercase', assignee.agent && 'bg-agent text-agent-foreground')}>{assignee.name.charAt(0)}</span>
          </AvatarFallback>
        </Avatar>
      ) : (
        <UserRoundXIcon className="mx-0.5 text-muted-foreground" />
      )}
      <span className="truncate">{assignee?.name ?? 'Nobody'}</span>
    </span>
  )
}

const BAR_HEIGHTS = ['h-1.5', 'h-2', 'h-3']

/** Linear's own signs: three bars, filled up to the priority; Urgent stands out. */
function PriorityName({ priority }: { priority: number }) {
  // High (2) fills three bars, Medium two, Low one.
  const filled = priority > 1 ? 5 - priority : 0
  return (
    <span className="flex items-center gap-2 font-normal">
      <span aria-hidden className="flex size-4 items-end justify-center gap-0.5">
        {priority === 1 ? (
          <span className="flex size-4 items-center justify-center rounded-sm bg-warning text-xs font-bold text-warning-foreground">!</span>
        ) : (
          BAR_HEIGHTS.map((height, index) => (
            <span key={height} className={cn('w-1 rounded-sm', priority ? height : 'h-0.5', index < filled ? 'bg-foreground' : 'bg-muted-foreground/40')} />
          ))
        )}
      </span>
      {LINEAR_PRIORITIES[priority]}
    </span>
  )
}

function LabelName({ label }: { label: LinearLabel }) {
  return (
    <>
      {/* The label's color is Linear's data, not one of the app's. */}
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-(--label)" style={{ '--label': label.color } as CSSProperties} />
      <span className="truncate">{label.name}</span>
    </>
  )
}
