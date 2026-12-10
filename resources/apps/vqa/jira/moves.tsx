import { createContext, useContext, useState, type MouseEvent, type ReactNode } from 'react'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Popover,
  PopoverAnchor,
  PopoverContent,
  Skeleton,
  Spinner,
  Textarea,
  toast
} from '@renshi/ui'
import { openUrl } from '@renshi/app'
import { ChevronDownIcon, ExternalLinkIcon, TriangleAlertIcon } from 'lucide-react'
import { jira } from './data'
import { asJiraError, attempt, Picker, Said, StatusMark, type Option } from './parts'
import { undoable, useApp } from './shared'
import type { JiraError, Move, MoveField, Ticket } from './types'

type Values = Record<string, string | string[]>

/**
 * What is open on a ticket's status button: the moves to pick from (still loading without any), or what one of them asks.
 * `place`: the menu that asked, when it was not the status button (that menu shows the form itself).
 */
export type Step = { key: string; moves?: Move[]; error?: JiraError; asking?: Move; place?: string }
/** Jira's refusal of a ticket's last move; `place` as in Step. */
export type MoveRefusal = { key: string; error: JiraError; place?: string }

export interface Mover {
  /** The moves the workflow allows this person from where the ticket is. */
  movesOf: (ticket: Ticket) => Promise<Move[]>
  /** Moves it: at once, through its form when Jira asks for something, or in Jira when the form cannot be drawn. */
  run: (ticket: Ticket, move: Move, place?: string) => void
  /** A card dropped on a column: its one move there, else the menu with only those. */
  offer: (ticket: Ticket, moves: Move[]) => void
  step: Step | null
  openMenu: (ticket: Ticket) => void
  close: () => void
  /** Throws what Jira answers: the form shows it and keeps what was typed. */
  send: (ticket: Ticket, move: Move, values: Values) => Promise<void>
  /** The last refusal, shown on its ticket until it is dismissed or moved again. */
  refusal: MoveRefusal | null
  dismiss: () => void
  /** How many moves went through: the ticket's page loads again after one. */
  done: number
}

const MoverContext = createContext<Mover | null>(null)

export function useMover(): Mover {
  const mover = useContext(MoverContext)
  if (!mover) throw new Error('useMover outside MoveProvider')
  return mover
}

/** A ticket's page in Jira, when the ticket itself was not loaded in full. */
export function useTicketUrl() {
  const { me } = useApp()
  return (key: string) => (me ? `${me.site}/browse/${key}` : undefined)
}

export function MoveProvider({ children }: { children: ReactNode }) {
  const { patch } = useApp()
  const urlOf = useTicketUrl()
  const [step, setStep] = useState<Step | null>(null)
  const [refusal, setRefusal] = useState<Mover['refusal']>(null)
  const [done, setDone] = useState(0)

  const movesOf = (ticket: Ticket) => jira.moves(ticket.key)

  const moved = async (ticket: Ticket, move: Move, values: Values) => {
    await jira.move(ticket.key, move, values)
    patch(ticket.id, { status: move.to })
    // Its form, if it had one and it is still open.
    setStep((s) => (s?.asking === move ? null : s))
    setDone((n) => n + 1)
  }

  const send = async (ticket: Ticket, move: Move, values: Values) => {
    await moved(ticket, move, values)
    toast.success(`${ticket.key} is now ${move.to.name}`)
  }

  /** Undo is the move back, when the workflow offers one that asks nothing. */
  async function told(ticket: Ticket, move: Move) {
    const text = `${ticket.key} is now ${move.to.name}`
    const back = (await jira.moves(ticket.key).catch(() => [])).find((m) => m.to.id === ticket.status.id && !m.fields.length)
    if (!back) return void toast.success(text)
    undoable(text, async () => {
      patch(ticket.id, { status: ticket.status })
      try {
        await jira.move(ticket.key, back, {})
        setDone((n) => n + 1)
      } catch (error) {
        patch(ticket.id, { status: move.to })
        toast.error(asJiraError(error).message)
      }
    })
  }

  const run = (ticket: Ticket, move: Move, place?: string) => {
    setRefusal(null)
    if (move.fields.some((f) => f.input === 'unsupported')) {
      setStep(null)
      const url = urlOf(ticket.key)
      if (url) openUrl(url)
      return
    }
    if (move.fields.length) return setStep({ key: ticket.key, asking: move, ...(place && { place }) })
    setStep(null)
    // Shown at once everywhere, and back where it was if Jira refuses.
    patch(ticket.id, { status: move.to })
    moved(ticket, move, {}).then(
      () => told(ticket, move),
      (error: unknown) => {
        patch(ticket.id, { status: ticket.status })
        setRefusal({ key: ticket.key, error: asJiraError(error), ...(place && { place }) })
      }
    )
  }

  const openMenu = (ticket: Ticket) => {
    setRefusal(null)
    setStep({ key: ticket.key })
    void attempt(() => movesOf(ticket)).then((loaded) =>
      // Unless it was closed, or another one opened, meanwhile.
      setStep((s) => (s?.key === ticket.key && !s.moves && !s.asking ? { key: ticket.key, moves: loaded.value, error: loaded.error } : s))
    )
  }

  const mover: Mover = {
    movesOf,
    run,
    offer: (ticket, moves) => (moves.length === 1 ? run(ticket, moves[0]) : moves.length > 1 && setStep({ key: ticket.key, moves })),
    step,
    openMenu,
    close: () => setStep(null),
    send,
    refusal,
    dismiss: () => setRefusal(null),
    done
  }
  return <MoverContext.Provider value={mover}>{children}</MoverContext.Provider>
}

const stop = (e: MouseEvent) => e.stopPropagation()

/** The status, as a button: opens Move to, then what the picked move asks. `small`: on a card. */
export function StatusButton({ ticket, small }: { ticket: Ticket; small?: boolean }) {
  const { step, openMenu, close, run } = useMover()
  // A step another menu opened is that menu's.
  const mine = step?.key === ticket.key && !step.place ? step : null
  return (
    // What happens in the menu and the form stays off the card around them (its click opens the ticket).
    <span className="inline-flex max-w-full min-w-0" onClick={stop} onKeyDown={(e) => e.stopPropagation()}>
      <Popover open={!!mine?.asking} onOpenChange={(open) => !open && close()}>
        <DropdownMenu open={!!mine && !mine.asking} onOpenChange={(open) => (open ? openMenu(ticket) : close())}>
          <PopoverAnchor asChild>
            <DropdownMenuTrigger asChild>
              <Button size={small ? 'xs' : 'sm'} variant="outline" className={cn('max-w-full min-w-0', small && 'font-normal')}>
                <StatusMark status={ticket.status} />
                <span className="truncate">{ticket.status.name}</span>
                {!small && <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />}
              </Button>
            </DropdownMenuTrigger>
          </PopoverAnchor>
          {/* The focus goes to the form when one follows, not back to the button. */}
          <DropdownMenuContent align="start" className="w-96 max-w-(--radix-dropdown-menu-content-available-width)" onCloseAutoFocus={(e) => mine?.asking && e.preventDefault()}>
            <DropdownMenuLabel>Move to</DropdownMenuLabel>
            {mine?.error ? (
              <p className="px-2 py-1 text-sm text-destructive">{mine.error.message}</p>
            ) : !mine?.moves ? (
              <div className="flex flex-col gap-2 p-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-56" />
              </div>
            ) : mine.moves.length === 0 ? (
              <p className="px-2 py-1 text-sm text-muted-foreground">No move is open to you from here</p>
            ) : (
              mine.moves.map((m) => (
                <DropdownMenuItem
                  key={m.id}
                  onSelect={(e) => {
                    // The menu closes by itself with the step.
                    e.preventDefault()
                    run(ticket, m)
                  }}
                >
                  <StatusMark status={m.to} />
                  <span className="shrink-0">
                    {m.name}
                    {m.name !== m.to.name && <span className="text-muted-foreground"> → {m.to.name}</span>}
                  </span>
                  <span className="ml-auto truncate pl-3 text-xs text-muted-foreground">{asks(m)}</span>
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <PopoverContent align="start" className="max-h-(--radix-popover-content-available-height) w-80 max-w-(--radix-popover-content-available-width) overflow-y-auto">
          {mine?.asking && <MoveForm key={mine.asking.id} ticket={ticket} move={mine.asking} />}
        </PopoverContent>
      </Popover>
    </span>
  )
}

const asks = (move: Move) =>
  move.fields.some((f) => f.input === 'unsupported') ? 'opens Jira' : move.fields.length > 0 && `asks ${move.fields.map((f) => f.name).join(', ')}`

const filled = (value: string | string[] | undefined) => (Array.isArray(value) ? value.length > 0 : !!value?.trim())

export function MoveForm({ ticket, move }: { ticket: Ticket; move: Move }) {
  const { close, send } = useMover()
  const [values, setValues] = useState<Values>({})
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<JiraError>()

  const submit = async () => {
    setTried(true)
    if (!move.fields.every((f) => filled(values[f.key]))) return
    setBusy(true)
    setRefused(undefined)
    try {
      await send(ticket, move, values)
    } catch (error) {
      setRefused(asJiraError(error))
      setBusy(false)
    }
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit()
      }}
    >
      <div className="font-medium">
        <span className="font-mono text-xs font-normal text-muted-foreground">{ticket.key}</span> {move.name}
        {move.name !== move.to.name && ` → ${move.to.name}`}
      </div>
      <FieldGroup className="gap-3">
        {move.fields.map((f) => {
          const missing = tried && !filled(values[f.key])
          return (
            <Field key={f.key} data-invalid={missing} className="gap-1.5">
              <FieldLabel htmlFor={`move-${f.key}`} className="text-xs text-muted-foreground">
                {f.name}
              </FieldLabel>
              <MoveInput field={f} ticket={ticket} invalid={missing} value={values[f.key]} onChange={(v) => setValues((all) => ({ ...all, [f.key]: v }))} />
              {missing && <FieldError className="text-xs">Jira needs this for {move.to.name}.</FieldError>}
            </Field>
          )
        })}
      </FieldGroup>
      {refused && (
        <div role="alert" className="flex flex-col gap-1 text-sm">
          <span className="text-destructive">{refused.message}</span>
          <Said lines={refused.said} />
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          {busy && <Spinner data-icon="inline-start" />}
          Move
        </Button>
      </div>
    </form>
  )
}

function MoveInput({ field, ticket, invalid, value, onChange }: { field: MoveField; ticket: Ticket; invalid: boolean; value?: string | string[]; onChange: (value: string | string[]) => void }) {
  const [people, setPeople] = useState<Option[]>([])
  const props = { id: `move-${field.key}`, 'aria-invalid': invalid }
  const text = typeof value === 'string' ? value : ''
  if (field.input === 'paragraph') return <Textarea {...props} value={text} onChange={(e) => onChange(e.target.value)} />
  if (field.input === 'text' || field.input === 'number' || field.input === 'date')
    return <Input {...props} type={field.input} step="any" value={text} onChange={(e) => onChange(e.target.value)} />

  const person = field.input === 'person'
  const multi = field.input === 'choices'
  const options = person ? people : (field.choices ?? [])
  const picked = Array.isArray(value) ? value : value ? [value] : []
  const search = async (q: string) => {
    const found = await attempt(() => jira.people(ticket.key, q))
    // The one picked stays in the list, so its name still shows.
    setPeople((before) => [...before.filter((o) => picked.includes(o.value)), ...(found.value ?? []).filter((p) => !picked.includes(p.id)).map((p) => ({ value: p.id, label: p.name }))])
  }
  return (
    <Picker options={options} value={picked} multi={multi} onChange={(v) => onChange(multi ? v : v[0])} onSearch={person ? search : undefined} placeholder={field.name}>
      <Button {...props} type="button" variant="outline" className="justify-between font-normal" onClick={() => person && !people.length && void search('')}>
        <span className="truncate">{options.filter((o) => picked.includes(o.value)).map((o) => o.label).join(', ')}</span>
        <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
      </Button>
    </Picker>
  )
}

/** Jira's refusal of the ticket's last move, nothing when there is none. `small`: at the bottom of a card. */
export function Refusal({ ticket, url, small }: { ticket: Ticket; url?: string; small?: boolean }) {
  const { refusal, dismiss } = useMover()
  if (refusal?.key !== ticket.key || refusal.place) return null
  const { message, said } = refusal.error
  if (small)
    return (
      <div role="alert" className="flex cursor-default flex-col items-start gap-1 border-t pt-2 text-xs" onClick={stop}>
        <span className="font-medium">{message}</span>
        <Said lines={said} />
        <Button size="xs" variant="ghost" className="-ml-2" onClick={dismiss}>
          Dismiss
        </Button>
      </div>
    )
  return (
    <Alert className="border-destructive/45 bg-destructive/10">
      <TriangleAlertIcon className="text-destructive" />
      <AlertTitle>{message}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <Said lines={said} />
        <span className="flex gap-1">
          {url && (
            <Button size="sm" variant="outline" onClick={() => openUrl(url)}>
              <ExternalLinkIcon data-icon="inline-start" />
              Open in Jira
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={dismiss}>
            Dismiss
          </Button>
        </span>
      </AlertDescription>
    </Alert>
  )
}
