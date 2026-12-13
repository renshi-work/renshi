import { useEffect, useRef, useState } from 'react'
import {
  AppToolbar,
  Button,
  ButtonGroup,
  Checkbox,
  cn,
  Command,
  CommandGroup,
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
import { ListFilterIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { ado } from './data'
import { activeFacets, FACETS, facetsOf, isNamed, SEARCHED_FACETS, sprintDates, sprintLeft, valueName } from './listing'
import { MoreRow, SearchEmpty, ToneMark, TypeMark, usePersonName } from './parts'
import { useSearch } from './search'
import { useApp } from './shared'
import type { Choice, ChoiceAsk, Facet, Filters, Found, Query, Scope, Sprint, SprintLoad, Tone } from './types'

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
  adoQuery,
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
  /** The saved query the view runs, by name. */
  adoQuery?: string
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
  const names = useNames(query)
  const show = useChoiceLabel()
  const label = (f: Facet, value: string) => show(names(f)?.find((c) => c.value === value) ?? { value, label: valueName(f, value, names(f)) })
  const set = (f: Facet, values: string[]) => {
    const filters = { ...query.filters, [f]: values }
    // The areas and sprints picked were those of the projects before.
    if (f === 'project' && values.length) {
      filters.area = filters.area?.filter((v) => values.some((p) => v === p || v.startsWith(`${p}\\`)))
      filters.iteration = filters.iteration?.filter((v) => isNamed('iteration', v) || values.some((p) => v === p || v.startsWith(`${p}\\`)))
    }
    onFilters(filters)
  }
  const name = () => {
    const said = active.filter((f) => f !== 'project').flatMap((f) => query.filters[f]!.map((v) => label(f, v)))
    const words = [typed.trim(), ...said].filter(Boolean).slice(0, 2)
    return (words.length ? words : (query.filters.project ?? [])).join(' · ') || 'New view'
  }

  return (
    <AppToolbar className="h-auto min-h-10 flex-wrap gap-1.5 border-b-0 py-1.5">
      <InputGroup className={cn('h-7', narrow ? 'w-auto min-w-28 flex-1' : 'w-48')}>
        <InputGroupAddon>{waiting ? <Spinner className="size-3.5" /> : <SearchIcon className="size-3.5" />}</InputGroupAddon>
        <InputGroupInput
          data-ado-search
          aria-label="Search"
          placeholder={narrow ? 'Search' : 'Search or type an ID'}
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
      {adoQuery && (
        <Button size="sm" variant="secondary" className="pointer-events-none font-normal text-sm" tabIndex={-1}>
          <ListFilterIcon data-icon="inline-start" />
          <span className="max-w-64 truncate">{adoQuery}</span>
        </Button>
      )}
      {active.map((f) => {
        const labels = query.filters[f]!.map((v) => label(f, v))
        const text = labels.join(', ')
        return (
          <ButtonGroup key={f}>
            <Button size="sm" variant="secondary" className="gap-1.5 font-normal text-sm" onClick={() => setFacet(f)}>
              <span className="text-muted-foreground">{FACETS[f]}</span>
              <span className={cn('truncate', narrow ? 'max-w-36' : 'max-w-64')}>{labels.length > 1 && text.length > 16 ? `${labels[0]} +${labels.length - 1}` : text}</span>
            </Button>
            <Button size="icon-sm" variant="secondary" className="w-6 text-muted-foreground" aria-label={`Remove ${FACETS[f]}`} onClick={() => set(f, [])}>
              <XIcon className="size-3" />
            </Button>
          </ButtonGroup>
        )
      })}
      <Popover open={!!facet} onOpenChange={(open) => setFacet(open ? (facets.includes('state') ? 'state' : facets[0]) : null)}>
        <PopoverTrigger asChild>
          <Button size="sm" variant="outline" className="font-normal text-muted-foreground text-sm">
            <PlusIcon data-icon="inline-start" />
            Filter
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" collisionPadding={8} className="w-104 max-w-(--radix-popover-content-available-width) flex-row gap-0 p-0">
          <div className="flex w-32 shrink-0 flex-col border-r p-1">
            {facets.map((f) => (
              <Button key={f} size="sm" variant="ghost" aria-pressed={f === facet} className={cn('text-sm justify-start font-normal', f === facet && 'bg-muted')} onClick={() => setFacet(f)}>
                {FACETS[f]}
                {!!query.filters[f]?.length && <span className="ml-auto text-muted-foreground tabular-nums">{query.filters[f].length}</span>}
              </Button>
            ))}
          </div>
          {facet && (
            <Choices
              key={facet}
              facet={facet}
              query={query}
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
          <Button size="sm" variant="ghost" className="font-normal text-muted-foreground text-sm" onClick={() => onSaveAs(name())}>
            Save as new view
          </Button>
          <Button size="sm" variant="outline" onClick={onSave} className="text-sm">
            Save
          </Button>
        </div>
      )}
    </AppToolbar>
  )
}

/**
 * A tree's search: every word somewhere in the path, those found in the row's own name first. cmdk's own matches letters
 * in order anywhere, which a long path almost always has.
 */
const inTree = (value: string, search: string, keywords?: string[]) => {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const name = (keywords?.[0] ?? '').toLowerCase()
  if (!words.every((w) => value.toLowerCase().includes(w))) return 0
  return words.every((w) => name.includes(w)) ? 1 : 0.5
}

function Choices({ facet, query, picked, onToggle }: { facet: Facet; query: Query; picked: string[]; onToggle: (value: string) => void }) {
  const { scope, keyOf } = useChoiceKey(query)
  const show = useChoiceLabel()
  // People and tags: searched in Azure DevOps once typing pauses, the first ones listed until Load all. The others: loaded once, searched here.
  const searched = SEARCHED_FACETS.includes(facet)
  const { found, error, search } = useSearch(keyOf(facet), (ask) => askChoices(facet, query, scope, ask), { typed: searched })
  const choices = found?.items
  const typed = search.text
  // What is picked stays at the top while nothing is typed, even when it is not among the first ones.
  const listed: Choice[] | undefined =
    searched && choices && !typed.trim()
      ? [...picked.filter((v) => !choices.some((c) => c.value === v)).map((v) => namesOf(facet)?.find((c) => c.value === v) ?? { value: v, label: valueName(facet, v, namesOf(facet)) }), ...choices]
      : choices
  const shown = listed?.map((c) => ({ ...c, label: show(c) }))
  // A tree indents its rows; a search loses the parents, so its rows say them under their name.
  const tree = !!choices?.some((c) => c.depth !== undefined)
  // Short lists only need its arrow keys.
  const field = searched || !!(choices && choices.length > LONG)
  return (
    <Command shouldFilter={!searched} className="h-auto min-w-0 flex-1" filter={tree ? inTree : undefined}>
      <div className={cn(!field && 'sr-only')}>
        <CommandInput autoFocus placeholder={facet === 'parent' ? 'Search titles or type an ID' : searched ? `Search ${FACETS[facet].toLowerCase()}` : FACETS[facet]} value={typed} onValueChange={search.setText} />
      </div>
      <CommandList className="max-h-72">
        {!shown && !error ? (
          <div className="flex flex-col gap-3 p-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-24" />
          </div>
        ) : (
          <>
            <SearchEmpty search={searched ? search : undefined} error={error} count={shown?.length ?? 0} />
            {/* The rows line up with the filters beside them, a gap under the search field. */}
            <CommandGroup className={cn('p-0', field && 'pt-1')}>
              {shown?.map((c) => (
                <CommandItem
                  key={c.value}
                  value={c.value}
                  keywords={[c.label, c.hint ?? '']}
                  title={c.depth !== undefined ? c.value : undefined}
                  style={c.depth && !typed ? { paddingInlineStart: `${0.5 + c.depth}rem` } : undefined}
                  onSelect={() => onToggle(c.value)}
                >
                  <Checkbox checked={picked.includes(c.value)} tabIndex={-1} aria-hidden className="pointer-events-none" />
                  {c.tone && <ToneMark tone={c.tone} />}
                  {c.type && <TypeMark type={c.type} />}
                  {c.depth && typed ? (
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{c.label}</span>
                      <span className="break-words text-muted-foreground">{c.value.split('\\').slice(0, -1).join('\\')}</span>
                    </span>
                  ) : (
                    <span className="truncate">{c.label}</span>
                  )}
                  <CommandShortcut className="shrink-0 tracking-normal text-sm">{c.hint}</CommandShortcut>
                </CommandItem>
              ))}
              {searched && <MoreRow search={search} count={shown?.length ?? 0} />}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </Command>
  )
}

/** A choice's label as it reads: people's names as the settings say. */
function useChoiceLabel() {
  const show = usePersonName()
  return (choice: Choice) => (choice.person ? show(choice.person) : choice.label)
}

/** The names of every value met, by filter: a person is only a unique name in the path. */
const known = new Map<Facet, Map<string, Choice>>()
/** Questions on their way, so a name is asked once. */
const asking = new Set<string>()
const namesOf = (f: Facet) => (known.has(f) ? [...known.get(f)!.values()] : undefined)

/** Azure DevOps' choices; what it answers names the values it lists. */
function askChoices(facet: Facet, query: Query, scope: Scope[], ask: ChoiceAsk): Promise<Found<Choice>> {
  return ado.choices(facet, query, scope, ask).then((found) => {
    known.set(facet, new Map([...(known.get(facet) ?? []), ...found.items.map((c) => [c.value, c] as const)]))
    return found
  })
}

/** A filter's choices depend on the projects on screen: kept while the app runs, asked again on Refresh. */
function useChoiceKey(query: Query) {
  const { scope = [] } = useApp()
  const refresh = useRefresh()
  return { scope, keyOf: (f: Facet, ask: ChoiceAsk = {}) => JSON.stringify([f, query.base, query.adoQuery?.id, query.filters.project, scope, refresh, ask.text ?? '']) }
}

/** The names of the values picked: a person is looked up by its unique name, an area or a sprint in its filter's list. */
function useNames(query: Query) {
  const { scope, keyOf } = useChoiceKey(query)
  const [, update] = useState(0)
  const unnamed = activeFacets(query.filters).flatMap((f) => query.filters[f]!.filter((v) => !isNamed(f, v) && !known.get(f)?.has(v)).map((v) => [f, v] as const))
  const asks = unnamed.map(([f, v]) => ({ f, ask: SEARCHED_FACETS.includes(f) ? { text: v } : {} }))
  useEffect(() => {
    for (const { f, ask } of asks) {
      const key = keyOf(f, ask)
      if (asking.has(key)) continue
      asking.add(key)
      askChoices(f, query, scope, ask)
        .then(
          () => update((n) => n + 1),
          () => undefined
        )
        .finally(() => asking.delete(key))
    }
    // Each question is asked once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asks.map(({ f, ask }) => keyOf(f, ask)).join()])
  return namesOf
}

const TONES: [Tone, string][] = [
  ['done', 'bg-success'],
  ['doing', 'bg-info'],
  ['todo', 'bg-muted-foreground/60']
]

/** How far each sprint on screen is. */
export function SprintBar({ load, narrow }: { load: SprintLoad; narrow: boolean }) {
  const { sprints } = load
  if (!sprints.length) return null
  const several = sprints.length > 1
  return (
    <AppToolbar className="scrollbar-none gap-6 overflow-x-auto">
      {sprints.map((s: Sprint) => {
        const counts = load.progress[s.path] ?? { todo: 0, doing: 0, done: 0 }
        const all = counts.todo + counts.doing + counts.done
        const facts = [!several && sprintDates(s), sprintLeft(s)].filter(Boolean).join(' · ')
        return (
          <div key={`${s.project}:${s.team}:${s.id}`} className="flex min-w-fit flex-1 items-center gap-2.5 whitespace-nowrap">
            <span className="font-medium">
              {several && <span className="font-normal text-muted-foreground">{s.team} </span>}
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
