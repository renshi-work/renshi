import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  AppToolbar,
  ButtonGroup,
  Checkbox,
  cn,
  Command,
  CommandInput,
  CommandItem,
  CommandList,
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
import { ListFilterIcon, ListOrderedIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { ado } from './data'
import { activeFacets, FACETS, facetsOf, isNamed, SEARCHED_FACETS, valueName } from './listing'
import { MoreRow, SearchEmpty, ToneMark, TypeMark, usePersonName } from './parts'
import { useListSearch } from './list-search'
import { useApp } from './shared'
import type { Choice, ChoiceAsk, Facet, Filters, Found, Query, Scope } from './types'
import { Button, CommandGroup, CommandShortcut } from './ui'

/** Whether two filters' values are the same, in whatever order; none and no filter are the same. */
const sameValues = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((v) => b.includes(v))

/** How long the search waits for the next key. */
const PAUSE = 350
/** A list of choices longer than this gets a search. */
const LONG = 10

/**
 * The one bar of every tab. A view's own filters are its own, out of sight: the bar has the search, the filters added
 * on top of them as chips (the Filter menu narrows within the view's values of a filter it has), and Save once one
 * changed (a search alone is not saved). Editing the view (`editing`, the tabs' Edit view), the bar is its filters, all
 * of them, to change, then Save or Cancel.
 */
export function FilterBar({
  view,
  query,
  changed,
  editing,
  narrow,
  waiting,
  source,
  facet,
  setFacet,
  onText,
  onFilters,
  onEnter,
  onSave,
  onSaveAs,
  onDone
}: {
  /** What the view keeps. */
  view: Query
  query: Query
  changed: boolean
  editing: boolean
  narrow: boolean
  waiting: boolean
  /** What the view lists that its filters do not say, shown while editing (not a filter): the backlog, a saved query by name. */
  source?: string
  /** The filter whose choices are open. */
  facet: Facet | null
  setFacet: (facet: Facet | null) => void
  onText: (text: string) => void
  onFilters: (filters: Filters) => void
  onEnter: (text: string) => void
  onSave: () => void
  /** With a name made of what the filters say. */
  onSaveAs: (name: string) => void
  /** Editing ends: Save (`true`) or Cancel. */
  onDone: (save: boolean) => void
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
  const kept = view.filters
  /** The filters on the bar: editing, all of them; else those added on top of the view's (where a value changed). */
  const added = (f: Facet) => (editing || !sameValues(query.filters[f], kept[f]) ? (query.filters[f] ?? []) : [])
  const active = activeFacets(query.filters).filter((f) => added(f).length)
  const names = useNames(query)
  const show = useChoiceLabel()
  const label = (f: Facet, value: string) => show(names(f)?.find((c) => c.value === value) ?? { value, label: valueName(f, value, names(f)) })
  // Out of editing, a filter none is added to is the view's.
  const set = (f: Facet, picked: string[]) => {
    const values = editing || picked.length ? picked : (kept[f] ?? [])
    const filters = { ...query.filters, [f]: values }
    // The areas and sprints picked were those of the projects before.
    if (f === 'project' && values.length) {
      filters.area = filters.area?.filter((v) => values.some((p) => v === p || v.startsWith(`${p}\\`)))
      filters.iteration = filters.iteration?.filter((v) => isNamed('iteration', v) || values.some((p) => v === p || v.startsWith(`${p}\\`)))
    }
    onFilters(filters)
  }
  const name = () => {
    const said = activeFacets(query.filters)
      .filter((f) => f !== 'project')
      .flatMap((f) => query.filters[f]!.map((v) => label(f, v)))
    const words = said.slice(0, 2)
    return (words.length ? words : (query.filters.project ?? [])).join(' · ') || 'New view'
  }

  const chips = active.map((f) => ({ facet: f, labels: added(f).map((v) => label(f, v)) }))
  const fit = useChipsFit(JSON.stringify([narrow, editing, source, chips]), chips.length)
  const hidden = chips.slice(fit.count)

  return (
    <AppToolbar className="scrollbar-none gap-1.5 overflow-x-auto border-b-0">
      {editing && source && (
        <span className="flex shrink-0 items-center gap-1.5 pr-1.5 text-muted-foreground">
          {view.adoQuery ? <ListFilterIcon className="size-3.5" /> : <ListOrderedIcon className="size-3.5" />}
          <span className="max-w-64 truncate">{source}</span>
        </span>
      )}
      {!editing && (
        <InputGroup ref={fit.search} className={cn('h-7', narrow ? (fit.count ? 'w-28 shrink-0' : 'min-w-28 flex-1') : 'w-48 shrink-0')}>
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
      )}
      {/* Its padding keeps the chips' focus rings out of its clip. */}
      {!!chips.length && (
        <div ref={fit.chips} className="-m-1 flex min-w-0 gap-1.5 overflow-hidden p-1">
          {chips.slice(0, fit.count).map(({ facet: f, labels }) => {
            const text = labels.join(', ')
            // Several long names: the first one, shorter, and how many more, which its truncation never hides.
            const more = labels.length > 1 && text.length > 16 ? labels.length - 1 : 0
            return (
              <ButtonGroup key={f} className="shrink-0">
                <Button size="sm" variant="secondary" className="gap-1.5 font-normal" title={more ? text : undefined} onClick={() => setFacet(f)}>
                  <span className="text-muted-foreground">{FACETS[f]}</span>
                  <span className={cn('truncate', more ? (narrow ? 'max-w-24' : 'max-w-40') : narrow ? 'max-w-36' : 'max-w-64')}>{more ? labels[0] : text}</span>
                  {!!more && <span className="text-muted-foreground tabular-nums">+{more}</span>}
                </Button>
                <Button size="icon-sm" variant="secondary" className="w-6 text-muted-foreground" aria-label={editing ? `Remove ${FACETS[f]}` : `Remove the ${FACETS[f]} added`} onClick={() => set(f, [])}>
                  <XIcon className="size-3" />
                </Button>
              </ButtonGroup>
            )
          })}
          {/* The chips that do not fit, opening the first of them. */}
          {(!!hidden.length || fit.measuring) && (
            <Button
              size="sm"
              variant="secondary"
              className="font-normal tabular-nums"
              aria-label={`${hidden.length} more filters`}
              title={hidden.map((c) => `${FACETS[c.facet]}: ${c.labels.join(', ')}`).join('\n')}
              onClick={() => hidden.length && setFacet(hidden[0].facet)}
            >
              +{fit.measuring ? chips.length : hidden.length}
            </Button>
          )}
        </div>
      )}
      <Popover open={!!facet} onOpenChange={(open) => setFacet(open ? (facets.includes('state') ? 'state' : facets[0]) : null)}>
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
                {!!added(f).length && <span className="ml-auto text-muted-foreground tabular-nums">{added(f).length}</span>}
              </Button>
            ))}
          </div>
          {facet && (
            <Choices
              key={facet}
              facet={facet}
              query={query}
              picked={added(facet)}
              within={editing || !kept[facet]?.length ? undefined : kept[facet]}
              onToggle={(value) => {
                const values = added(facet)
                set(facet, values.includes(value) ? values.filter((v) => v !== value) : [...values, value])
              }}
            />
          )}
        </PopoverContent>
      </Popover>
      {/* The room more chips would take. A narrow bar's search takes it when none fits. */}
      {!(narrow && !fit.count && !editing) && <div ref={fit.room} className="flex-1" />}
      {editing ? (
        <div className="flex shrink-0 gap-1.5">
          <Button size="sm" variant="ghost" className="font-normal text-muted-foreground" onClick={() => onDone(false)}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => onDone(true)} disabled={!changed}>
            Save
          </Button>
        </div>
      ) : (
        changed && (
          <div className="flex shrink-0 gap-1.5">
            <Button size="sm" variant="ghost" className="font-normal text-muted-foreground" onClick={() => onSaveAs(name())}>
              Save as new view
            </Button>
            <Button size="sm" variant="outline" onClick={onSave}>
              Save
            </Button>
          </div>
        )
      )}
    </AppToolbar>
  )
}

/**
 * How many of the filters' chips fit on the bar's one line, the first ones; a "+N" chip stands for the others. New
 * chips (`key`) are first all laid out, the "+N" with them, to measure each; then the room the chips can take (their
 * own, what is left at the end of the bar, what a narrow bar's search took beyond its least) says how many fit, again
 * at each resize.
 */
function useChipsFit(key: string, total: number) {
  const search = useRef<HTMLDivElement>(null)
  const chips = useRef<HTMLDivElement>(null)
  const room = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState({ key: '', count: 0 })
  const measuring = fit.key !== key
  const count = measuring ? total : fit.count
  // Each chip's width, the "+N" chip's and the gap between them; the search's width beside a chip.
  const sizes = useRef({ chips: [] as number[], more: 0, gap: 0, search: 0 })
  useLayoutEffect(() => {
    const el = chips.current
    if (!el) return
    const width = (e: Element | null) => e?.getBoundingClientRect().width ?? 0
    const check = () => {
      const s = sizes.current
      if (measuring) {
        const items = [...el.children]
        s.chips = items.slice(0, -1).map(width)
        s.more = width(items.at(-1)!)
        s.gap = parseFloat(getComputedStyle(el).columnGap) || 0
      }
      if (count) s.search = width(search.current)
      const style = getComputedStyle(el)
      const free = width(room.current) + width(el) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + width(search.current) - s.search
      const row = (n: number) => s.chips.slice(0, n).reduce((sum, w) => sum + w + s.gap, 0)
      let n = total
      if (row(total) - s.gap > free) for (n = total - 1; n > 0 && row(n) + s.more > free; n--);
      setFit((was) => (was.key === key && was.count === n ? was : { key, count: n }))
    }
    check()
    const observer = new ResizeObserver(check)
    for (const e of [chips.current, room.current, search.current]) if (e) observer.observe(e)
    return () => observer.disconnect()
  }, [key, count, measuring, total])
  return { count, measuring, search, chips, room }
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

/** A path's depth among a filter's choices (areas, sprints): 1rem a level, deeper ones as far as the eighth. */
const PATH_INDENTS = ['ps-2', 'ps-6', 'ps-10', 'ps-14', 'ps-18', 'ps-22', 'ps-26', 'ps-30']

/** A filter's choices; `within`: those only (the view's values of it, which a filter added on top narrows). */
function Choices({ facet, query, picked, within, onToggle }: { facet: Facet; query: Query; picked: string[]; within?: string[]; onToggle: (value: string) => void }) {
  const { scope, keyOf } = useChoiceKey(query)
  const show = useChoiceLabel()
  // People and tags: searched in Azure DevOps once typing pauses, the first ones listed until Load all. The others: loaded once, searched here.
  const searched = !within && SEARCHED_FACETS.includes(facet)
  const { found, error, search } = useListSearch(keyOf(facet), (ask) => askChoices(facet, query, scope, ask), { typed: searched })
  const choices = found?.items
  const typed = search.text
  const named = (v: string): Choice => choices?.find((c) => c.value === v) ?? namesOf(facet)?.find((c) => c.value === v) ?? { value: v, label: valueName(facet, v, namesOf(facet)) }
  // What was picked when the list opened comes first while nothing is typed, even when it is not among the first ones,
  // so none is out of sight. A row checked or unchecked meanwhile stays where it is, under the pointer.
  const [first] = useState(picked)
  const all = within ? within.map((v) => ({ ...named(v), depth: undefined })) : choices
  const top = typed.trim() ? [] : first.filter((v) => !within || within.includes(v))
  const listed: (Choice & { top?: boolean })[] | undefined = all && [...top.map((v) => ({ ...named(v), top: true })), ...all.filter((c) => !top.includes(c.value))]
  const shown = listed?.map((c) => ({ ...c, label: show(c) }))
  // A tree indents its rows; a search loses the parents, and so do the rows on top, so they say them under their name.
  const tree = !within && !!choices?.some((c) => c.depth !== undefined)
  // Short lists only need its arrow keys.
  const field = searched || !!(listed && listed.length > LONG)
  return (
    <Command shouldFilter={!searched} className="h-auto min-w-0 flex-1" filter={tree ? inTree : undefined}>
      <div className={cn(!field && 'sr-only')}>
        <CommandInput autoFocus placeholder={facet === 'parent' ? 'Search titles or type an ID' : searched ? `Search ${FACETS[facet].toLowerCase()}` : FACETS[facet]} value={typed} onValueChange={search.setText} />
      </div>
      <CommandList className="max-h-72">
        {!shown && !(error && !within) ? (
          <div className="flex flex-col gap-3 p-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-24" />
          </div>
        ) : (
          <>
            <SearchEmpty search={searched ? search : undefined} error={within ? undefined : error} count={shown?.length ?? 0} />
            {/* The rows line up with the filters beside them, a gap under the search field. */}
            <CommandGroup className={cn('p-0', field && 'pt-1')}>
              {shown?.map((c) => (
                <CommandItem
                  key={c.value}
                  value={c.value}
                  keywords={[c.label, c.hint ?? '']}
                  title={c.depth !== undefined ? c.value : undefined}
                  className={c.depth && !typed && !c.top ? PATH_INDENTS[Math.min(c.depth, PATH_INDENTS.length - 1)] : undefined}
                  onSelect={() => onToggle(c.value)}
                >
                  <Checkbox checked={picked.includes(c.value)} tabIndex={-1} aria-hidden className="pointer-events-none" />
                  {c.tone && <ToneMark tone={c.tone} />}
                  {c.type && <TypeMark type={c.type} />}
                  {c.depth && (typed || c.top) ? (
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{c.label}</span>
                      <span className="break-words text-muted-foreground">{c.value.split('\\').slice(0, -1).join('\\')}</span>
                    </span>
                  ) : (
                    <span className="truncate">{c.label}</span>
                  )}
                  <CommandShortcut className="shrink-0 tracking-normal">{c.hint}</CommandShortcut>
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
