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
import { PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { odoo } from './data'
import { activeFacets, FACETS, facetsOf, isNamed, valueName } from './listing'
import { asOdooError, StateMark } from './parts'
import { useOdoo } from './shared'
import type { Choice, Facet, Filters, Query, State } from './types'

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
  const { me } = useOdoo()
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

  const facets = facetsOf(query, me?.companies.length ?? 1)
  const active = activeFacets(query.filters)
  const { choices, names, error } = useChoices(query, facet)
  const label = (f: Facet, value: string) => valueName(f, value, names(f))
  const set = (f: Facet, values: string[]) => {
    const filters = { ...query.filters, [f]: values }
    // The milestones picked were those of the projects before.
    if (f === 'project') filters.milestone = filters.milestone?.filter((v) => isNamed('milestone', v))
    onFilters(filters)
  }
  const name = () => {
    const said = active.flatMap((f) => query.filters[f]!.map((v) => label(f, v)))
    return [typed.trim(), ...said].filter(Boolean).slice(0, 2).join(' · ') || 'New view'
  }

  return (
    <AppToolbar className="h-auto min-h-10 flex-wrap gap-1.5 py-1.5">
      <InputGroup className={cn('h-7', narrow ? 'w-auto min-w-28 flex-1' : 'w-56')}>
        <InputGroupAddon>{waiting ? <Spinner className="size-3.5" /> : <SearchIcon className="size-3.5" />}</InputGroupAddon>
        <InputGroupInput
          data-odoo-search
          aria-label="Search"
          placeholder={narrow ? 'Search' : query.base === 'all' ? 'Search every task, or #4812' : 'Search or #number'}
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
      {active.map((f) => {
        const labels = query.filters[f]!.map((v) => label(f, v))
        const text = labels.join(', ')
        return (
          <ButtonGroup key={f}>
            <Button size="sm" variant="secondary" className="gap-1.5 pr-1 font-normal" onClick={() => setFacet(f)}>
              <span className="text-muted-foreground">{FACETS[f]}</span>
              <span className={cn('truncate', narrow ? 'max-w-36' : 'max-w-64')}>{labels.length > 2 ? `${labels.length} chosen` : text}</span>
            </Button>
            <Button size="icon-sm" variant="secondary" className="w-6 text-muted-foreground" aria-label={`Remove ${FACETS[f]}`} onClick={() => set(f, [])}>
              <XIcon className="size-3" />
            </Button>
          </ButtonGroup>
        )
      })}
      <Popover open={!!facet} onOpenChange={(open) => setFacet(open ? facets[0] : null)}>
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
            {choices.map((c) => {
              const label = valueName(facet, c.value, choices)
              return (
                <CommandItem key={c.value} value={c.value} keywords={[label, c.hint ?? '']} onSelect={() => onToggle(c.value)}>
                  <Checkbox checked={picked.includes(c.value)} tabIndex={-1} aria-hidden className="pointer-events-none" />
                  {facet === 'state' && <StateMark state={c.value as State} />}
                  <span className="truncate">{label}</span>
                  <CommandShortcut className="max-w-40 shrink-0 truncate tracking-normal">{c.hint}</CommandShortcut>
                </CommandItem>
              )
            })}
          </>
        )}
      </CommandList>
    </Command>
  )
}

/** Odoo's choices, kept while the app runs (they depend on the projects on screen), and the names of every value met. */
const loaded = new Map<string, Choice[]>()
const known = new Map<Facet, Map<string, Choice>>()

/** The choices of the open filter, and the names of those picked: a project or a person is only an id in the path. */
function useChoices(query: Query, open: Facet | null) {
  const { scope = [] } = useOdoo()
  const refresh = useRefresh()
  const [, update] = useState(0)
  const [failed, setFailed] = useState<Record<string, string>>({})
  const keyOf = (f: Facet) => JSON.stringify([f, f === 'stage' || f === 'milestone' ? query.filters.project : null, scope, refresh])
  const unnamed = activeFacets(query.filters).filter((f) => query.filters[f]!.some((v) => !isNamed(f, v) && !known.get(f)?.has(v)))
  const wanted = [...new Set([...(open ? [open] : []), ...unnamed])].filter((f) => !loaded.has(keyOf(f)))

  useEffect(() => {
    for (const f of wanted) {
      const key = keyOf(f)
      odoo.choices(f, query, scope).then(
        (list) => {
          loaded.set(key, list)
          known.set(f, new Map([...(known.get(f) ?? []), ...list.map((c) => [c.value, c] as const)]))
          update((n) => n + 1)
        },
        (e: unknown) => setFailed((all) => ({ ...all, [key]: asOdooError(e).message }))
      )
    }
    // Each question is asked once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted.map(keyOf).join()])

  return {
    choices: open ? loaded.get(keyOf(open)) : undefined,
    error: open ? failed[keyOf(open)] : undefined,
    names: (f: Facet) => (known.has(f) ? [...known.get(f)!.values()] : undefined)
  }
}
