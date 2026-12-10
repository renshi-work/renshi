import { useEffect, useRef, useState } from 'react'
import {
  AppToolbar,
  Button,
  ButtonGroup,
  Checkbox,
  cn,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  Spinner
} from '@renshi/ui'
import { useRefresh } from '@renshi/app'
import { differenceInCalendarDays, format, isSameMonth } from 'date-fns'
import { ListFilterIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { jira } from './data'
import { activeFacets, FACETS, facetsOf, isNamed, valueName } from './listing'
import { asJiraError, StatusMark } from './parts'
import { useApp } from './shared'
import type { Choice, Facet, Filters, Query, Sprint, SprintLoad, Tone } from './types'

/** How long the search waits for the next key. */
const PAUSE = 350
/** A list of choices longer than this gets a search. */
const LONG = 10

/** The one bar of every tab: search, the filters as chips, and Save once something changed. */
export function FilterBar({
  query,
  changed,
  narrow,
  waiting,
  jiraFilter,
  facet,
  setFacet,
  onText,
  onFilters,
  onEnter,
  onSave,
  onSaveAs
}: {
  query: Query
  changed: boolean
  narrow: boolean
  waiting: boolean
  /** The Jira filter the view runs, by name. */
  jiraFilter?: string
  /** The filter whose choices are open. */
  facet: Facet | null
  setFacet: (facet: Facet | null) => void
  onText: (text: string) => void
  onFilters: (filters: Filters) => void
  onEnter: (text: string) => void
  onSave: () => void
  /** With a name made of what the filters say. */
  onSaveAs: (name: string) => void
}) {
  // The field types into its own state, and the query follows once typing pauses.
  const [typed, setTyped] = useState(query.text)
  const sent = useRef(query.text)
  useEffect(() => {
    // Changed elsewhere: another tab, Back, Clear.
    if (query.text === sent.current) return
    sent.current = query.text
    setTyped(query.text)
  }, [query.text])
  const search = () => {
    if (typed.trim() === sent.current.trim()) return
    sent.current = typed.trim()
    onText(sent.current)
  }
  useEffect(() => {
    const timer = setTimeout(search, PAUSE)
    return () => clearTimeout(timer)
  })

  const facets = facetsOf(query)
  const active = activeFacets(query.filters)
  const { choices, names, error } = useChoices(query, facet)
  const label = (f: Facet, value: string) => valueName(f, value, names(f))
  const set = (f: Facet, values: string[]) => {
    const filters = { ...query.filters, [f]: values }
    // The sprints picked were those of the spaces before.
    if (f === 'space') filters.sprint = filters.sprint?.filter((v) => isNamed('sprint', v))
    onFilters(filters)
  }
  const name = () => {
    const said = active.filter((f) => f !== 'space').flatMap((f) => query.filters[f]!.map((v) => label(f, v)))
    const words = [typed.trim(), ...said].filter(Boolean).slice(0, 2)
    return (words.length ? words : (query.filters.space ?? [])).join(' · ') || 'New view'
  }

  return (
    <AppToolbar className="h-auto min-h-10 flex-wrap gap-1.5 py-1.5">
      <InputGroup className={cn('h-7', narrow ? 'w-auto min-w-28 flex-1' : 'w-48')}>
        <InputGroupAddon>{waiting ? <Spinner className="size-3.5" /> : <SearchIcon className="size-3.5" />}</InputGroupAddon>
        <InputGroupInput
          data-jira-search
          aria-label="Search"
          placeholder={narrow ? 'Search' : 'Search or paste a key'}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.blur()
            if (e.key !== 'Enter') return
            search()
            onEnter(typed)
          }}
        />
      </InputGroup>
      {jiraFilter && (
        <Button size="sm" variant="secondary" className="pointer-events-none font-normal" tabIndex={-1}>
          <ListFilterIcon data-icon="inline-start" />
          <span className="max-w-64 truncate">{jiraFilter}</span>
        </Button>
      )}
      {active.map((f) => {
        const labels = query.filters[f]!.map((v) => label(f, v))
        const text = labels.join(', ')
        return (
          <ButtonGroup key={f}>
            <Button size="sm" variant="secondary" className="gap-1.5 pr-1 font-normal" onClick={() => setFacet(f)}>
              <span className="text-muted-foreground">{FACETS[f]}</span>
              <span className={cn('truncate', narrow ? 'max-w-36' : 'max-w-64')}>{labels.length > 1 && text.length > 16 ? `${labels[0]} +${labels.length - 1}` : text}</span>
            </Button>
            <Button size="icon-sm" variant="secondary" className="w-6 text-muted-foreground" aria-label={`Remove ${FACETS[f]}`} onClick={() => set(f, [])}>
              <XIcon className="size-3" />
            </Button>
          </ButtonGroup>
        )
      })}
      <Popover open={!!facet} onOpenChange={(open) => setFacet(open ? (facets.includes('status') ? 'status' : facets[0]) : null)}>
        <PopoverTrigger asChild>
          <Button size="sm" variant="outline" className="font-normal text-muted-foreground">
            <PlusIcon data-icon="inline-start" />
            Filter
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" collisionPadding={8} className="w-104 max-w-(--radix-popover-content-available-width) flex-row gap-0 p-0">
          <div className="flex w-32 shrink-0 flex-col border-r p-1">
            {facets.map((f) => (
              <Button key={f} size="sm" variant="ghost" aria-pressed={f === facet} className={cn('justify-start font-normal', f === facet && 'bg-muted')} onClick={() => setFacet(f)}>
                {FACETS[f]}
                {!!query.filters[f]?.length && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{query.filters[f].length}</span>}
              </Button>
            ))}
          </div>
          {facet && (
            <Choices
              key={facet}
              facet={facet}
              choices={choices}
              error={error}
              picked={query.filters[facet] ?? []}
              onToggle={(value) => {
                const values = query.filters[facet] ?? []
                set(facet, values.includes(value) ? values.filter((v) => v !== value) : [...values, value])
              }}
            />
          )}
        </PopoverContent>
      </Popover>
      {changed && (
        <div className="ml-auto flex gap-1.5">
          <Button size="sm" variant="ghost" className="font-normal text-muted-foreground" onClick={() => onSaveAs(name())}>
            Save as new view
          </Button>
          <Button size="sm" variant="outline" onClick={onSave}>
            Save
          </Button>
        </div>
      )}
    </AppToolbar>
  )
}

function Choices({ facet, choices, error, picked, onToggle }: { facet: Facet; choices?: Choice[]; error?: string; picked: string[]; onToggle: (value: string) => void }) {
  return (
    <Command className="h-auto min-w-0 flex-1">
      {/* Short lists only need its arrow keys. */}
      <div className={cn(!(choices && choices.length > LONG) && 'sr-only')}>
        <CommandInput autoFocus placeholder={FACETS[facet]} />
      </div>
      <CommandList className="max-h-72">
        {error ? (
          <p className="p-2 text-sm text-muted-foreground">{error}</p>
        ) : !choices ? (
          <div className="flex flex-col gap-3 p-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-24" />
          </div>
        ) : (
          <>
            <CommandEmpty>No match</CommandEmpty>
            {choices.map((c) => (
              <CommandItem key={c.value} value={c.value} keywords={[c.label, c.hint ?? '']} onSelect={() => onToggle(c.value)}>
                <Checkbox checked={picked.includes(c.value)} tabIndex={-1} aria-hidden className="pointer-events-none" />
                {c.tone && <StatusMark status={{ tone: c.tone }} />}
                <span className="truncate">{c.label}</span>
                {/* A space is its key then its name; elsewhere the hint is a fact about the choice. */}
                {facet === 'space' && <span className="truncate text-muted-foreground">{c.hint}</span>}
                <CommandShortcut className="shrink-0 tracking-normal">{facet !== 'space' && c.hint}</CommandShortcut>
              </CommandItem>
            ))}
          </>
        )}
      </CommandList>
    </Command>
  )
}

/** Jira's choices, kept while the app runs (they depend on the spaces on screen), and the names of every value met. */
const loaded = new Map<string, Choice[]>()
const known = new Map<Facet, Map<string, Choice>>()

/** The choices of the open filter, and the names of those picked: a person or a sprint is only an id in the path. */
function useChoices(query: Query, open: Facet | null) {
  const { spaces = [] } = useApp()
  const refresh = useRefresh()
  const [, update] = useState(0)
  const [failed, setFailed] = useState<Record<string, string>>({})
  const keyOf = (f: Facet) => JSON.stringify([f, query.base, query.jiraFilter, query.filters.space, spaces, refresh])
  const unnamed = activeFacets(query.filters).filter((f) => query.filters[f]!.some((v) => !isNamed(f, v) && !known.get(f)?.has(v)))
  const wanted = [...new Set([...(open ? [open] : []), ...unnamed])].filter((f) => !loaded.has(keyOf(f)))

  useEffect(() => {
    for (const f of wanted) {
      const key = keyOf(f)
      jira.choices(f, query, spaces).then(
        (list) => {
          loaded.set(key, list)
          known.set(f, new Map([...(known.get(f) ?? []), ...list.map((c) => [c.value, c] as const)]))
          update((n) => n + 1)
        },
        (e: unknown) => setFailed((all) => ({ ...all, [key]: asJiraError(e).message }))
      )
    }
    // Each question is asked once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted.map(keyOf).join()])

  return {
    choices: open ? loaded.get(keyOf(open)) : undefined,
    error: open ? failed[keyOf(open)] : undefined,
    names: (f: Facet) => known.has(f) ? [...known.get(f)!.values()] : undefined
  }
}

/** The sprints on screen: the active ones, or those the Sprint filter picks among them (a pick that has ended no longer counts). */
function sprintsShown(load: SprintLoad, filters: Filters): Sprint[] {
  const picked = load.sprints.filter((s) => filters.sprint?.includes(String(s.id)))
  return picked.length ? picked : load.sprints
}

function dates({ start, end }: Sprint) {
  if (!start || !end) return undefined
  const [from, to] = [new Date(start), new Date(end)]
  return `${format(from, 'MMM d')} – ${format(to, isSameMonth(from, to) ? 'd' : 'MMM d')}`
}
function left({ end }: Sprint) {
  if (!end) return undefined
  const days = differenceInCalendarDays(new Date(end), new Date())
  return days < 0 ? `ended ${format(new Date(end), 'MMM d')}` : days === 0 ? 'last day' : `${days} day${days === 1 ? '' : 's'} left`
}

const TONES: [Tone, string][] = [
  ['done', 'bg-success'],
  ['doing', 'bg-info'],
  ['todo', 'bg-muted-foreground/60']
]

/** How far each sprint on screen is. */
export function SprintBar({ load, filters, narrow }: { load: SprintLoad; filters: Filters; narrow: boolean }) {
  const sprints = sprintsShown(load, filters)
  if (!sprints.length) return null
  const several = sprints.length > 1
  const spaces = new Set(sprints.map((s) => s.space)).size > 1
  return (
    <AppToolbar className="scrollbar-none gap-6 overflow-x-auto text-xs">
      {sprints.map((s) => {
        const counts = load.progress[s.id] ?? { todo: 0, doing: 0, done: 0 }
        const all = counts.todo + counts.doing + counts.done
        const facts = [!several && dates(s), left(s)].filter(Boolean).join(' · ')
        return (
          <div key={s.id} className="flex min-w-fit flex-1 items-center gap-2.5 whitespace-nowrap">
            <span className="font-medium">
              {spaces && <span className="font-normal text-muted-foreground">{s.space} </span>}
              {s.name}
            </span>
            {!narrow && sprints.length < 3 && <span className="text-muted-foreground">{facts}</span>}
            <span className="flex h-1.5 min-w-16 flex-1 gap-px overflow-hidden rounded-full">
              {TONES.map(([tone, color]) => (
                <span key={tone} className={cn('min-w-0', color)} style={{ flexGrow: counts[tone] }} />
              ))}
            </span>
            <span className="text-muted-foreground tabular-nums" aria-label={`${counts.done} of ${all} done`}>
              {several || narrow ? `${counts.done}/${all}` : `${counts.done} of ${all} done`}
            </span>
          </div>
        )
      })}
    </AppToolbar>
  )
}
