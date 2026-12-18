import { useRef, useState, type ReactNode } from 'react'
import { Calendar, Popover, PopoverContent, PopoverTrigger, toast } from '@renshi/ui'
import { format } from 'date-fns'
import { PencilIcon, PlusIcon, XIcon } from 'lucide-react'
import { ado, fits } from './data'
import { InlineText } from './edit'
import { Picker, PersonMark, PRIORITIES, PriorityMark, sayRefused, SEVERITIES, SeverityMark, TypeMark, usePersonName, when } from './parts'
import { useListSearch } from './list-search'
import { useApp, useGoToItem } from './shared'
import { StateButton, useLoaded } from './states'
import { AdoError, PATH_KINDS, PRIORITY, SEVERITY, type FieldInput, type FieldValue, type ItemDetail, type PathKind, type Person } from './types'
import { Badge, Button } from './ui'

/**
 * The item page's sidebar: the work item's fields, each edited where it reads. A pick from a menu is saved at once,
 * typed text by itself (edit.tsx); neither says so, only a refusal is said, on a toast.
 */

/** The row of a menu that empties the field. */
const NONE = '\u0000none'

/** A value of the sidebar: its words, as a button that opens what it may become. */
const VALUE = '-mx-2 max-w-full min-w-0 justify-start px-2 font-normal'

/** A change of the work item: what Azure DevOps is asked, and what every page shows meanwhile. */
export interface Change {
  run: () => Promise<void>
  shown: Partial<ItemDetail>
}

export type Write = ReturnType<typeof useWrite>

/**
 * Writes to the work item on the page: shown at once on every page (`patch`), then asked of Azure DevOps; the page
 * loads the work item again after, for what Azure DevOps made of it. A refusal puts back what was shown, and is thrown.
 */
export function useWrite(item: ItemDetail, reload: () => void) {
  const { patch } = useApp()
  const apply = async ({ run, shown }: Change) => {
    const was = Object.fromEntries(Object.keys(shown).map((k) => [k, item[k as keyof ItemDetail]])) as Partial<ItemDetail>
    patch(item.id, shown)
    try {
      await run()
    } catch (error) {
      patch(item.id, was)
      throw error
    }
    reload()
  }
  return {
    item,
    apply,
    /** Fields by reference name (null empties one). */
    fields: (values: Record<string, FieldInput>, shown: Partial<ItemDetail>, markdown?: string[]): Change => ({ run: () => ado.update(item, values, markdown), shown }),
    /** A pick from a menu: shown at once and saved quietly; a refusal is said on a toast, in Azure DevOps' words. */
    pick: (change: Change) =>
      void apply(change).catch((error: unknown) => {
        const e = sayRefused(error)
        toast.error(e.message, { description: e.description })
      })
  }
}

/** The work item's other fields with `ref` changed. */
const withField = (item: ItemDetail, ref: string, value: Partial<FieldValue>) => item.fields.map((f) => (f.ref === ref ? { ...f, ...value } : f))

/** Typed text as a number of the field, or why not. Blank empties it. */
export function numberOf(text: string, name: string, integer: boolean): number | null {
  if (!text.trim()) return null
  const n = Number(text.trim().replace(',', '.'))
  if (!Number.isFinite(n) || (integer && !Number.isInteger(n))) throw new AdoError('other', `${name} takes ${integer ? 'a whole number' : 'a number'}`)
  return n
}

/** A field's row; `top` when it stays under the title in one column. */
type Row = { name: string; value: ReactNode; top?: boolean }

/**
 * Which fields: every one (the sidebar), or, when the page is one column, those read first (`top`: the state, who has it,
 * how much it matters and weighs, its sprint and tags) and the rest (`rest`, under the activity).
 */
export type DetailsPart = 'all' | 'top' | 'rest'

/** The fields, each label beside or above its value: state, who has it and the planning first, then the rest of what it holds. */
export function Details({ write, part = 'all' }: { write: Write; part?: DetailsPart }) {
  const { item } = write
  // A field emptied here keeps its row while the page is open: Azure DevOps leaves it out once it holds nothing.
  const seen = useRef(new Map<string, FieldValue>())
  for (const f of item.fields) seen.current.set(f.ref, f)
  const others = [...seen.current.values()]
    .filter((f) => f.ref !== item.effortField?.ref)
    .map((f) => item.fields.find((x) => x.ref === f.ref) ?? { ...f, value: '', raw: '', person: undefined })

  const choice = (
    ref: string,
    name: string,
    value: string | undefined,
    options: string[],
    toValue: (v: string) => FieldInput,
    shown: (v: FieldInput) => Partial<ItemDetail>,
    icon?: (v: string) => ReactNode
  ) => (
    <ChoiceValue
      name={name}
      value={value}
      options={options}
      icon={icon}
      onPick={(v) => {
        const to = v === null ? null : toValue(v)
        write.pick(write.fields({ [ref]: to }, shown(to)))
      }}
    />
  )

  const priorities = item.allowed[PRIORITY] ?? PRIORITIES
  const severities = item.allowed[SEVERITY] ?? SEVERITIES
  const rows = ([
    { name: 'State', value: <StateButton item={item} flat />, top: true },
    { name: 'Assigned to', value: <Assignee write={write} />, top: true },
    (item.priority !== undefined || item.allowed[PRIORITY]) && {
      name: 'Priority',
      top: true,
      value: choice(PRIORITY, 'Priority', item.priority?.toString(), priorities, Number, (v) => ({ priority: typeof v === 'number' ? v : undefined }), (v) => <PriorityMark value={v} values={priorities} />)
    },
    (item.severity !== undefined || item.allowed[SEVERITY]) && {
      name: 'Severity',
      top: true,
      value: choice(SEVERITY, 'Severity', item.severity, severities, String, (v) => ({ severity: v === null ? undefined : String(v) }), (v) => <SeverityMark value={v} values={severities} />)
    },
    item.effortField && {
      name: item.effortField.name,
      top: true,
      value: (
        <InlineText
          label={item.effortField.name}
          value={item.effort?.toString() ?? ''}
          numeric
          placeholder="None"
          onSave={async (text) => {
            const { ref, name } = item.effortField!
            const n = numberOf(text, name, false)
            await write.apply(write.fields({ [ref]: n }, { effort: n ?? undefined }))
          }}
        />
      )
    },
    { name: 'Area', value: <PathValue write={write} kind="area" /> },
    { name: 'Iteration', value: <PathValue write={write} kind="iteration" />, top: true },
    { name: 'Parent', value: <ParentValue write={write} /> },
    { name: 'Tags', value: <Tags item={item} />, top: true },
    item.createdBy && { name: 'Created by', value: <Who person={item.createdBy} /> },
    { name: 'Created', value: <When date={item.created} /> },
    { name: 'Updated', value: <When date={item.changed} /> },
    ...others.map((f) => ({ name: f.name, value: <FieldEditor write={write} field={f} /> }))
  ] as (Row | false | null | undefined)[]).filter((r): r is Row => !!r && (part === 'all' || !!r.top === (part === 'top')))

  return (
    // Side by side once the values have room beside their labels, the labels' column as wide as the longest one (a
    // label longer than 12rem wraps); narrower (the sidebar), each value under its label.
    <div className="@container">
      <dl className="flex flex-col @sm:grid @sm:grid-cols-[max-content_minmax(0,1fr)] @sm:gap-x-3">
        {rows.map((r) => (
          <div key={r.name} className="flex flex-col py-1 @sm:contents">
            <dt className="wrap-break-word text-muted-foreground @sm:max-w-48 @sm:pt-2 @sm:pb-0.5">{r.name}</dt>
            <dd className="flex min-h-7 min-w-0 flex-col justify-center @sm:py-0.5">{r.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** The row that adds what was typed as a new tag. */
const NEW_TAG = '\u0000new'

/** The tags as chips: × takes one off, + adds one of the project's, or a new one. */
function Tags({ item }: { item: ItemDetail }) {
  const { patch } = useApp()
  const { found, error, search } = useListSearch(`tags:${item.project}`, (ask) => ado.tags(item.project, ask), { lazy: true })
  const set = (tags: string[]) => {
    const was = item.tags
    patch(item.id, { tags })
    ado.setTags(item, tags).catch((error: unknown) => {
      patch(item.id, { tags: was })
      const e = sayRefused(error)
      toast.error(e.message, { description: e.description })
    })
  }
  const typed = search.text.trim().replace(/;/g, ',')
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  const has = (tag: string) => item.tags.some((t) => same(t, tag))
  const add = (tag: string) => {
    if (tag && !has(tag)) set([...item.tags, tag])
  }
  // The project's tag of that name first, whatever its case: "frontend" picks "Frontend" rather than adding another.
  const existing = (found?.items ?? []).filter((t) => !has(t)).sort((a, b) => Number(same(b, typed)) - Number(same(a, typed)))
  const isNew = !!typed && !has(typed) && !(found?.items ?? []).some((t) => same(t, typed))
  const none = item.tags.length === 0
  return (
    <div className="flex flex-wrap items-center gap-1 py-1">
      {item.tags.map((t) => (
        <Badge key={t} variant="secondary" className="gap-0.5 pr-0.5 font-normal">
          {t}
          <Button size="icon-xs" variant="ghost" aria-label={`Remove ${t}`} className="size-4" onClick={() => set(item.tags.filter((x) => x !== t))}>
            <XIcon className="size-3" />
          </Button>
        </Badge>
      ))}
      <Picker
        options={[...(isNew ? [{ value: NEW_TAG, label: `Add “${typed}”`, icon: <PlusIcon /> }] : []), ...existing.map((t) => ({ value: t, label: t }))]}
        value={[]}
        onChange={([v]) => v && add(v === NEW_TAG ? typed : v)}
        search={search}
        error={error}
        placeholder="Find or add a tag"
      >
        {none ? (
          // Where the other fields say "None": the same place, the same words' color.
          <Button size="sm" variant="ghost" className={`${VALUE} -my-1 text-muted-foreground`}>
            Add tag
          </Button>
        ) : (
          <Button size="icon-xs" variant="ghost" aria-label="Add a tag" className="text-muted-foreground">
            <PlusIcon />
          </Button>
        )}
      </Picker>
    </div>
  )
}

/** One of the other fields, edited as its kind says. */
function FieldEditor({ write, field: f }: { write: Write; field: FieldValue }) {
  const { item } = write
  const allowed = item.allowed[f.ref]
  if (f.kind === 'readOnly') return <span className="wrap-anywhere whitespace-pre-line">{f.person ? <Who person={f.person} /> : f.value}</span>
  const numeric = f.kind === 'integer' || f.kind === 'number'
  if (f.kind === 'person')
    return (
      <PersonValue
        project={item.project}
        person={f.person ?? null}
        empty="No one"
        onPick={(to) => {
          const shown = { fields: withField(item, f.ref, { person: to ?? undefined, value: to?.name ?? '', raw: to?.unique ?? '' }) }
          write.pick(write.fields({ [f.ref]: to?.unique ?? null }, shown))
        }}
      />
    )
  if (allowed || f.kind === 'boolean') {
    const options = allowed ?? ['True', 'False']
    const toValue = (v: string): FieldInput => (f.kind === 'boolean' ? v.toLowerCase() === 'true' : numeric ? Number(v) : v)
    const current = f.raw === '' ? undefined : f.kind === 'boolean' ? (f.raw === 'true' ? 'True' : 'False') : f.raw
    const shown = (v: string | null) => ({ fields: withField(item, f.ref, { value: v ?? '', raw: v === null ? '' : String(toValue(v)) }) })
    return (
      <ChoiceValue
        name={f.name}
        value={current}
        options={options}
        onPick={(v) => write.pick(write.fields({ [f.ref]: v === null ? null : toValue(v) }, shown(v)))}
      />
    )
  }
  if (f.kind === 'date') return <DateValue write={write} field={f} />
  return (
    <InlineText
      label={f.name}
      value={f.raw}
      multiline={f.kind === 'longText'}
      numeric={numeric}
      placeholder="None"
      onSave={async (text) => {
        const value = numeric ? numberOf(text, f.name, f.kind === 'integer') : text.trim() ? text : null
        await write.apply(write.fields({ [f.ref]: value }, { fields: withField(item, f.ref, { value: value === null ? '' : String(value), raw: value === null ? '' : String(value) }) }))
      }}
    />
  )
}

/** One of a list of values, or none; `icon`, a value's mark, in the menu and before the value. */
function ChoiceValue({
  name,
  value,
  options,
  icon,
  onPick
}: {
  name: string
  value: string | undefined
  options: string[]
  icon?: (value: string) => ReactNode
  onPick: (value: string | null) => void
}) {
  return (
    <Picker
      options={[...options.map((o) => ({ value: o, label: o, icon: icon?.(o) })), ...(value !== undefined ? [{ value: NONE, label: 'None' }] : [])]}
      value={value === undefined ? [] : [value]}
      onChange={([v]) => v !== undefined && v !== value && onPick(v === NONE ? null : v)}
      placeholder={`${name}…`}
    >
      <Button size="sm" variant="ghost" className={VALUE}>
        {value !== undefined && icon?.(value)}
        <span className={value === undefined ? 'truncate text-muted-foreground' : 'truncate'}>{value ?? 'None'}</span>
      </Button>
    </Picker>
  )
}

/** A date: a calendar, and Clear. */
function DateValue({ write, field: f }: { write: Write; field: FieldValue }) {
  const { item } = write
  const [open, setOpen] = useState(false)
  const day = f.raw ? new Date(f.raw) : undefined
  const shown = (iso: string | null) => ({
    fields: withField(item, f.ref, { raw: iso ?? '', value: iso ? new Date(iso).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' }) : '' })
  })
  const pick = (to: Date | undefined) => {
    setOpen(false)
    const iso = to ? to.toISOString() : null
    write.pick(write.fields({ [f.ref]: iso }, shown(iso)))
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" className={VALUE}>
          <span className={day ? 'truncate' : 'truncate text-muted-foreground'}>{day ? f.value : 'None'}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar mode="single" selected={day} defaultMonth={day} onSelect={pick} />
        {day && (
          <div className="flex justify-end border-t p-2">
            <Button size="xs" variant="ghost" onClick={() => pick(undefined)}>
              Clear
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

/** Who has it: me first, then the project's people. */
function Assignee({ write }: { write: Write }) {
  const { item } = write
  return (
    <PersonValue
      project={item.project}
      person={item.assignee}
      empty="Unassigned"
      onPick={(to) => write.pick({ run: () => ado.assign(item, to), shown: { assignee: to } })}
    />
  )
}

/**
 * A person of the project, or no one: me first, then who it is now (both while they match what was typed), then Azure
 * DevOps' answer. `children`: what opens it, else their name as a value of the sidebar.
 */
export function PersonValue({
  project,
  person,
  empty,
  onPick,
  children
}: {
  project: string
  person: Person | null
  empty: string
  onPick: (person: Person | null) => void
  children?: ReactNode
}) {
  const { me, scope = [] } = useApp()
  const show = usePersonName()
  const { found, error, search } = useListSearch(`people:${project}:${JSON.stringify(scope)}`, (ask) => ado.people(project, scope, ask), { lazy: true })
  const typed = search.text.trim()
  const ours = [...(me ? [me] : []), ...(person ? [person] : [])].filter((p) => fits(typed, p.name, p.unique))
  const all = [...ours, ...(found?.items ?? []).filter((p) => !ours.some((o) => o.unique.toLowerCase() === p.unique.toLowerCase()))]
  const pick = (unique: string) => {
    const to = unique === NONE ? null : (all.find((p) => p.unique === unique) ?? null)
    if ((to?.unique.toLowerCase() ?? null) !== (person?.unique.toLowerCase() ?? null)) onPick(to)
  }
  return (
    <Picker
      options={[
        ...all.map((p) => ({ value: p.unique, label: p.id === me?.id ? `${show(p)} (me)` : show(p), icon: <PersonMark person={p} /> })),
        ...(fits(typed, empty, 'No one') ? [{ value: NONE, label: empty, icon: <PersonMark person={null} /> }] : [])
      ]}
      value={person ? [person.unique] : [NONE]}
      onChange={([v]) => v && pick(v)}
      search={search}
      error={error}
      placeholder="Pick someone…"
    >
      {children ?? (
        <Button size="sm" variant="ghost" className={VALUE}>
          <PersonMark person={person} />
          <span className={person ? 'truncate' : 'truncate text-muted-foreground'} title={person?.name}>
            {person ? show(person) : empty}
          </span>
        </Button>
      )}
    </Picker>
  )
}

/** Its area or iteration: one of the project's, asked when the menu opens. A sprint shows by its name and dates. */
function PathValue({ write, kind }: { write: Write; kind: PathKind }) {
  const { item } = write
  const [wanted, setWanted] = useState(false)
  const paths = useLoaded(() => ado.paths(item.project, kind), `${kind}:${item.project}`, wanted)
  const value = item[kind]
  const { name, ref } = PATH_KINDS[kind]
  return (
    <Picker
      options={(paths?.value ?? []).map((c) => ({ value: c.value, label: kind === 'area' ? c.value : c.label, hint: c.hint }))}
      value={[value]}
      onOpen={() => setWanted(true)}
      error={paths?.error?.message ?? (!paths ? 'Loading…' : undefined)}
      onChange={([to]) => to && to !== value && write.pick(write.fields({ [ref]: to }, { [kind]: to }))}
      placeholder={`${name}…`}
    >
      <Button size="sm" variant="ghost" className={VALUE} title={value}>
        <span className="truncate">{value}</span>
      </Button>
    </Picker>
  )
}

/** Its parent: a work item of the project found by its words or id, or none. Its title opens it; the pencil beside it changes it. */
function ParentValue({ write }: { write: Write }) {
  const { item } = write
  const { scope = [] } = useApp()
  const go = useGoToItem()
  const { found, error, search } = useListSearch(`parents:${item.project}`, (ask) => ado.choices('parent', { base: 'all', text: '', filters: { project: [item.project] } }, scope, ask), { lazy: true })
  const parent = item.parentRef
  const options = [
    ...(found?.items ?? []).filter((c) => c.value !== String(item.id)).map((c) => ({ value: c.value, label: `${c.label} · ${c.hint ?? c.value}`, icon: c.type && <TypeMark type={c.type} /> })),
    ...(parent && fits(search.text, 'No parent') ? [{ value: NONE, label: 'No parent' }] : [])
  ]
  const to = (id: number | null, title?: string): Change => ({ run: () => ado.setParent(item, id), shown: { parentRef: id ? { id, title } : undefined, parent: id ?? undefined } })
  const pick = (v: string) => {
    const id = v === NONE ? null : Number(v)
    if (id === (parent?.id ?? null)) return
    const title = found?.items.find((c) => c.value === v)?.label
    write.pick(to(id, title))
  }
  return (
    <div className="group/parent flex min-w-0 items-center gap-1">
      {parent && (
        <Button size="sm" variant="ghost" className={`${VALUE} shrink hover:underline`} title={parent.title} onClick={() => go(parent.id)}>
          {parent.item && <TypeMark type={parent.item.type} />}
          <span className="truncate">{parent.title ?? `#${parent.id}`}</span>
        </Button>
      )}
      <Picker options={options} value={parent ? [String(parent.id)] : []} onChange={([v]) => v && pick(v)} search={search} error={error} placeholder="Find a work item by its words or id" align="end">
        {parent ? (
          // Out of the title's way until the row is hovered.
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Change parent"
            title="Change parent"
            className="ml-auto text-muted-foreground opacity-0 group-hover/parent:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
          >
            <PencilIcon />
          </Button>
        ) : (
          <Button size="sm" variant="ghost" className={VALUE}>
            <span className="truncate text-muted-foreground">None</span>
          </Button>
        )}
      </Picker>
    </div>
  )
}

/** A date Azure DevOps keeps, read only: short, the full date and time on hover. */
function When({ date }: { date: string }) {
  const d = new Date(date)
  return <span title={Number.isNaN(d.getTime()) ? undefined : format(d, 'PPPp')}>{when(date)}</span>
}

export function Who({ person }: { person: Person }) {
  const show = usePersonName()
  return (
    <span className="inline-flex min-w-0 items-center gap-2" title={person.name}>
      <PersonMark person={person} />
      <span className="truncate">{show(person)}</span>
    </span>
  )
}
