import { useState, type ReactNode, type SyntheticEvent } from 'react'
import { cn, Input, Popover, PopoverContent, PopoverTrigger, toast } from '@renshi/ui'
import { PlusIcon, SignalZeroIcon, TagIcon, TriangleAlertIcon } from 'lucide-react'
import { ado } from './data'
import { numberOf, PersonValue } from './fields'
import { useListSearch } from './list-search'
import { Picker, PersonMark, PRIORITIES, PriorityMark, sayRefused, SEVERITIES, SeverityMark } from './parts'
import { useApp } from './shared'
import { useLoaded } from './states'
import { PRIORITY, SEVERITY, type CardEdits, type WorkItem } from './types'
import { Badge, Button } from './ui'

/**
 * A board card's fields, each edited where it shows, as on the work item's page: a pick is saved at once and shown on
 * every page meanwhile; a refusal puts it back and is said on a toast. A field its type has but the work item leaves
 * empty shows only while the card is hovered (`group/card`), so it can be set from there.
 */

/** The row of a menu that empties the field. */
const NONE = '\u0000none'
/** The row that adds what was typed as a new tag. */
const NEW_TAG = '\u0000new'

/** Shown only while the card is hovered, or the field has focus or its menu is open. */
const UNTIL_HOVER = 'opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100'

const stop = (e: SyntheticEvent) => e.stopPropagation()

/** What happens in a field stays off the card around it: its click opens the work item, Enter too. */
const Stay = ({ className, children }: { className?: string; children: ReactNode }) => (
  <span className={cn('flex min-w-0', className)} onClick={stop} onKeyDown={stop}>
    {children}
  </span>
)

/** What a card may edit of its work item's type, once Azure DevOps said (asked once per project and type). */
export const useCardEdits = (item: WorkItem): CardEdits | undefined => useLoaded(() => ado.cardEdits(item), `${item.project}:${item.type.name}`)?.value

/** Writes to a card's work item: shown at once (`shown`), then asked of Azure DevOps (`run`). */
function useCardWrite() {
  const { patch } = useApp()
  return (item: WorkItem, shown: Partial<WorkItem>, run: () => Promise<void>) => {
    const was = Object.fromEntries(Object.keys(shown).map((k) => [k, item[k as keyof WorkItem]])) as Partial<WorkItem>
    patch(item.id, shown)
    run().catch((error: unknown) => {
      patch(item.id, was)
      const e = sayRefused(error)
      toast.error(e.message, { description: e.description })
    })
  }
}

/** One of a list of values, or none (once it has one). */
const choices = (values: string[], current: string | undefined, icon: (v: string) => ReactNode) => [
  ...values.map((v) => ({ value: v, label: v, icon: icon(v) })),
  ...(current !== undefined ? [{ value: NONE, label: 'None' }] : [])
]

/** Its priority's bars, which open the priorities its type allows. */
export function CardPriority({ item, values }: { item: WorkItem; values: string[] }) {
  const write = useCardWrite()
  const shown = values.length ? values : PRIORITIES
  const current = item.priority?.toString()
  return (
    <Stay>
      <Picker
        options={choices(shown, current, (v) => <PriorityMark value={v} values={shown} />)}
        value={current === undefined ? [] : [current]}
        onChange={([v]) => {
          if (v === undefined || v === current) return
          const to = v === NONE ? null : Number(v)
          write(item, { priority: to ?? undefined }, () => ado.update(item, { [PRIORITY]: to }))
        }}
        placeholder="Priority…"
        align="end"
      >
        <Button size="icon-xs" variant="ghost" aria-label={current ? `Priority ${current}` : 'Set priority'} title={current ? `Priority ${current}` : 'Priority'} className={cn(!current && UNTIL_HOVER)}>
          {current ? <PriorityMark value={current} values={shown} /> : <SignalZeroIcon className="text-muted-foreground" />}
        </Button>
      </Picker>
    </Stay>
  )
}

/** A bug's severity, its alert and words, which open the severities its type allows. */
export function CardSeverity({ item, values }: { item: WorkItem; values: string[] }) {
  const write = useCardWrite()
  const shown = values.length ? values : SEVERITIES
  const current = item.severity
  return (
    <Stay>
      <Picker
        options={choices(shown, current, (v) => <SeverityMark value={v} values={shown} />)}
        value={current === undefined ? [] : [current]}
        onChange={([v]) => {
          if (v === undefined || v === current) return
          const to = v === NONE ? null : v
          write(item, { severity: to ?? undefined }, () => ado.update(item, { [SEVERITY]: to }))
        }}
        placeholder="Severity…"
      >
        <Button
          size="xs"
          variant="ghost"
          aria-label={current ? `Severity ${current}` : 'Set severity'}
          title={current ? `Severity ${current}` : 'Severity'}
          className={cn('min-w-0 font-normal text-muted-foreground', !current && UNTIL_HOVER)}
        >
          {current ? <SeverityMark value={current} values={shown} /> : <TriangleAlertIcon />}
          <span className="truncate">{current ? current.replace(/^\d+\s*-\s*/, '') : 'Severity'}</span>
        </Button>
      </Picker>
    </Stay>
  )
}

/** Its effort (story points, effort or size): a number typed in a popover; Enter saves it, blank empties it, Esc leaves it. */
export function CardEffort({ item, field }: { item: WorkItem; field: { ref: string; name: string } }) {
  const write = useCardWrite()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const current = item.effort
  const save = () => {
    let n: number | null
    try {
      n = numberOf(text, field.name, false)
    } catch (error) {
      return toast.error(sayRefused(error).message)
    }
    setOpen(false)
    if (n === (current ?? null)) return
    write(item, { effort: n ?? undefined }, () => ado.update(item, { [field.ref]: n }))
  }
  return (
    <Stay>
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o)
          if (o) setText(current?.toString() ?? '')
        }}
      >
        <PopoverTrigger asChild>
          <Button
            size="xs"
            variant="ghost"
            aria-label={current !== undefined ? `${field.name} ${current}` : `Set ${field.name.toLowerCase()}`}
            title={field.name}
            className={cn('min-w-6 px-1 font-normal text-muted-foreground tabular-nums', current === undefined && UNTIL_HOVER)}
          >
            {current ?? '–'}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-44 p-2" align="end">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              save()
            }}
          >
            <Input aria-label={field.name} placeholder={field.name} inputMode="decimal" autoFocus value={text} onChange={(e) => setText(e.target.value)} />
          </form>
        </PopoverContent>
      </Popover>
    </Stay>
  )
}

/** Who has it, their initials, which open the project's people. */
export function CardAssignee({ item }: { item: WorkItem }) {
  const write = useCardWrite()
  const name = item.assignee?.name
  return (
    <Stay>
      <PersonValue project={item.project} person={item.assignee} empty="Unassigned" onPick={(to) => write(item, { assignee: to }, () => ado.assign(item, to))}>
        <Button size="icon-xs" variant="ghost" className="rounded-full" aria-label={name ? `Assigned to ${name}` : 'Assign'} title={name ?? 'Unassigned'}>
          <PersonMark person={item.assignee} />
        </Button>
      </PersonValue>
    </Stay>
  )
}

/**
 * Its tags, at most 3 then "+N", which open the project's tags: one ticked is on the work item, a click takes it off or
 * puts it on, and what was typed can be added as a new one. With none, a tag icon in the card's last row (`empty`).
 */
export function CardTags({ item, empty }: { item: WorkItem; empty?: boolean }) {
  const write = useCardWrite()
  const { found, error, search } = useListSearch(`tags:${item.project}`, (ask) => ado.tags(item.project, ask), { lazy: true })
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  const has = (tag: string) => item.tags.some((t) => same(t, tag))
  const typed = search.text.trim().replace(/;/g, ',')
  // The project's tag of that name first, whatever its case: "frontend" picks "Frontend" rather than adding another.
  const others = (found?.items ?? []).filter((t) => !has(t)).sort((a, b) => Number(same(b, typed)) - Number(same(a, typed)))
  const isNew = !!typed && !has(typed) && !(found?.items ?? []).some((t) => same(t, typed))
  const ours = item.tags.filter((t) => !typed || t.toLowerCase().includes(typed.toLowerCase()))
  const set = (picked: string[]) => {
    const tags = picked.map((t) => (t === NEW_TAG ? typed : t)).filter((t, i, all) => t && all.findIndex((x) => same(x, t)) === i)
    write(item, { tags }, () => ado.setTags(item, tags))
  }
  return (
    <Stay className={empty ? undefined : 'flex-wrap'}>
      <Picker
        multi
        options={[
          ...(isNew ? [{ value: NEW_TAG, label: `Add “${typed}”`, icon: <PlusIcon /> }] : []),
          ...ours.map((t) => ({ value: t, label: t })),
          ...others.map((t) => ({ value: t, label: t }))
        ]}
        value={item.tags}
        onChange={set}
        search={search}
        error={error}
        placeholder="Find or add a tag"
      >
        {empty ? (
          <Button size="icon-xs" variant="ghost" aria-label="Add tags" title="Tags" className={cn('text-muted-foreground', UNTIL_HOVER)}>
            <TagIcon />
          </Button>
        ) : (
          <button type="button" aria-label={`Tags: ${item.tags.join(', ')}`} className="-m-0.5 flex min-w-0 flex-wrap gap-1 rounded-md p-0.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
            {item.tags.slice(0, 3).map((t) => (
              <Badge key={t} variant="outline" className="max-w-full font-normal text-muted-foreground">
                <span className="truncate">{t}</span>
              </Badge>
            ))}
            {item.tags.length > 3 && <span className="text-muted-foreground tabular-nums">+{item.tags.length - 3}</span>}
          </button>
        )}
      </Picker>
    </Stay>
  )
}
