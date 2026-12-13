import { useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { Button, Calendar, Popover, PopoverContent, PopoverTrigger, toast } from '@renshi/ui'
import { format } from 'date-fns'
import { PencilIcon } from 'lucide-react'
import { ado, fits } from './data'
import { InlineText } from './edit'
import { itemPath } from './items'
import { Picker, PersonMark, sayRefused, TypeMark, usePersonName, when } from './parts'
import { useSearch } from './search'
import { undoable, useApp } from './shared'
import { StateButton, useLoaded } from './states'
import { AdoError, type FieldInput, type FieldValue, type ItemDetail, type Person } from './types'

/**
 * The item page's sidebar: the work item's fields, each edited where it reads. A pick from a menu is saved at once (a
 * toast offers Undo); typed text is saved by itself (edit.tsx).
 */

const PRIORITY = 'Microsoft.VSTS.Common.Priority'
const SEVERITY = 'Microsoft.VSTS.Common.Severity'
/** Azure DevOps' priorities, when the type does not list its own. */
const PRIORITIES = ['1', '2', '3', '4']
/** The row of a menu that empties the field. */
const NONE = '\u0000none'

/** A value of the sidebar: its words, as a button that opens what it may become. */
const VALUE = '-mx-2 max-w-full min-w-0 justify-start px-2 font-normal text-sm'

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
    /** A pick from a menu: said on a toast with Undo; a refusal in Azure DevOps' words. */
    pick: (said: string, change: Change, undo: Change) =>
      void apply(change).then(
        () => undoable(said, () => apply(undo)),
        (error: unknown) => {
          const e = sayRefused(error)
          toast.error(e.message, { description: e.description })
        }
      )
  }
}

/** The work item's other fields with `ref` changed. */
const withField = (item: ItemDetail, ref: string, value: Partial<FieldValue>) => item.fields.map((f) => (f.ref === ref ? { ...f, ...value } : f))

/** Typed text as a number of the field, or why not. Blank empties it. */
function numberOf(text: string, name: string, integer: boolean): number | null {
  if (!text.trim()) return null
  const n = Number(text.trim().replace(',', '.'))
  if (!Number.isFinite(n) || (integer && !Number.isInteger(n))) throw new AdoError('other', `${name} takes ${integer ? 'a whole number' : 'a number'}`)
  return n
}

type Row = { name: string; value: ReactNode }

/** The fields, each label beside or above its value: state, who has it and the planning first, then the rest of what it holds. */
export function Details({ write }: { write: Write }) {
  const { item } = write
  const show = usePersonName()
  // A field emptied here keeps its row while the page is open: Azure DevOps leaves it out once it holds nothing.
  const seen = useRef(new Map<string, FieldValue>())
  for (const f of item.fields) seen.current.set(f.ref, f)
  const others = [...seen.current.values()]
    .filter((f) => f.ref !== item.effortField?.ref)
    .map((f) => item.fields.find((x) => x.ref === f.ref) ?? { ...f, value: '', raw: '', person: undefined })

  const choice = (ref: string, name: string, value: string | undefined, options: string[], toValue: (v: string) => FieldInput, shown: (v: FieldInput) => Partial<ItemDetail>) => (
    <ChoiceValue
      name={name}
      value={value}
      options={options}
      onPick={(v) => {
        const to = v === null ? null : toValue(v)
        const was = value === undefined ? null : toValue(value)
        write.pick(v === null ? `${name} emptied` : `${name} is now ${v}`, write.fields({ [ref]: to }, shown(to)), write.fields({ [ref]: was }, shown(was)))
      }}
    />
  )

  const rows = ([
    { name: 'State', value: <StateButton item={item} flat /> },
    { name: 'Assigned to', value: <Assignee write={write} /> },
    (item.priority !== undefined || item.allowed[PRIORITY]) && {
      name: 'Priority',
      value: choice(PRIORITY, 'Priority', item.priority?.toString(), item.allowed[PRIORITY] ?? PRIORITIES, Number, (v) => ({ priority: typeof v === 'number' ? v : undefined }))
    },
    (item.severity !== undefined || item.allowed[SEVERITY]) && {
      name: 'Severity',
      value: choice(SEVERITY, 'Severity', item.severity, item.allowed[SEVERITY] ?? [], String, (v) => ({ severity: v === null ? undefined : String(v) }))
    },
    item.effortField && {
      name: item.effortField.name,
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
    { name: 'Iteration', value: <PathValue write={write} kind="iteration" /> },
    { name: 'Parent', value: <ParentValue write={write} /> },
    item.createdBy && { name: 'Created by', value: <Who person={item.createdBy} /> },
    { name: 'Created', value: <When date={item.created} /> },
    { name: 'Updated', value: <When date={item.changed} /> },
    ...others.map((f) => ({ name: f.name, value: <FieldEditor write={write} field={f} show={show} /> }))
  ] as (Row | false | null | undefined)[]).filter((r): r is Row => !!r)

  return (
    // Side by side once the values have room beside their labels; narrower (the sidebar), each value under its label.
    <dl className="@container flex flex-col">
      {rows.map((r) => (
        <div key={r.name} className="flex flex-col py-1 @sm:min-h-8 @sm:flex-row @sm:items-start @sm:gap-3 @sm:py-0.5">
          <dt className="wrap-break-word text-muted-foreground @sm:w-26 @sm:shrink-0 @sm:pt-1.5">{r.name}</dt>
          <dd className="flex min-h-7 min-w-0 flex-1 flex-col justify-center">{r.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** One of the other fields, edited as its kind says. */
function FieldEditor({ write, field: f, show }: { write: Write; field: FieldValue; show: (p: Person) => string }) {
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
          const was = f.person ?? null
          const shown = (p: Person | null) => ({ fields: withField(item, f.ref, { person: p ?? undefined, value: p?.name ?? '', raw: p?.unique ?? '' }) })
          write.pick(to ? `${f.name} is now ${show(to)}` : `${f.name} emptied`, write.fields({ [f.ref]: to?.unique ?? null }, shown(to)), write.fields({ [f.ref]: was?.unique ?? null }, shown(was)))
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
        onPick={(v) =>
          write.pick(
            v === null ? `${f.name} emptied` : `${f.name} is now ${v}`,
            write.fields({ [f.ref]: v === null ? null : toValue(v) }, shown(v)),
            write.fields({ [f.ref]: current === undefined ? null : toValue(current) }, shown(current ?? null))
          )
        }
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

/** One of a list of values, or none. */
function ChoiceValue({ name, value, options, onPick }: { name: string; value: string | undefined; options: string[]; onPick: (value: string | null) => void }) {
  return (
    <Picker
      options={[...options.map((o) => ({ value: o, label: o })), ...(value !== undefined ? [{ value: NONE, label: 'None' }] : [])]}
      value={value === undefined ? [] : [value]}
      onChange={([v]) => v !== undefined && v !== value && onPick(v === NONE ? null : v)}
      placeholder={`${name}…`}
    >
      <Button size="sm" variant="ghost" className={VALUE}>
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
    write.pick(to ? `${f.name} is now ${format(to, 'MMM d, yyyy')}` : `${f.name} emptied`, write.fields({ [f.ref]: iso }, shown(iso)), write.fields({ [f.ref]: f.raw || null }, shown(f.raw || null)))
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
            <Button size="xs" variant="ghost" className="text-sm" onClick={() => pick(undefined)}>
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
  const { me } = useApp()
  const show = usePersonName()
  return (
    <PersonValue
      project={item.project}
      person={item.assignee}
      empty="Unassigned"
      onPick={(to) => {
        const was = item.assignee
        const said = to ? `#${item.id} assigned to ${to.id === me?.id ? 'you' : show(to)}` : `#${item.id} is unassigned`
        write.pick(said, { run: () => ado.assign(item, to), shown: { assignee: to } }, { run: () => ado.assign(item, was), shown: { assignee: was } })
      }}
    />
  )
}

/** A person of the project, or no one: me first, then who it is now (both while they match what was typed), then Azure DevOps' answer. */
function PersonValue({ project, person, empty, onPick }: { project: string; person: Person | null; empty: string; onPick: (person: Person | null) => void }) {
  const { me, scope = [] } = useApp()
  const show = usePersonName()
  const { found, error, search } = useSearch(`people:${project}:${JSON.stringify(scope)}`, (ask) => ado.people(project, scope, ask), { lazy: true })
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
      <Button size="sm" variant="ghost" className={VALUE}>
        <PersonMark person={person} />
        <span className={person ? 'truncate' : 'truncate text-muted-foreground'} title={person?.name}>
          {person ? show(person) : empty}
        </span>
      </Button>
    </Picker>
  )
}

/** Its area or iteration: one of the project's, asked when the menu opens. */
function PathValue({ write, kind }: { write: Write; kind: 'area' | 'iteration' }) {
  const { item } = write
  const [wanted, setWanted] = useState(false)
  const paths = useLoaded(() => ado.paths(item.project, kind), `${kind}:${item.project}`, wanted)
  const value = kind === 'area' ? item.area : item.iteration
  const ref = kind === 'area' ? 'System.AreaPath' : 'System.IterationPath'
  const name = kind === 'area' ? 'Area' : 'Iteration'
  const shown = (path: string) => (kind === 'area' ? { area: path } : { iteration: path })
  return (
    <Picker
      options={(paths?.value ?? []).map((c) => ({ value: c.value, label: c.value }))}
      value={[value]}
      onOpen={() => setWanted(true)}
      error={paths?.error?.message ?? (!paths ? 'Loading…' : undefined)}
      onChange={([to]) => to && to !== value && write.pick(`#${item.id} ${name.toLowerCase()} is now ${to}`, write.fields({ [ref]: to }, shown(to)), write.fields({ [ref]: value }, shown(value)))}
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
  const navigate = useNavigate()
  const { found, error, search } = useSearch(`parents:${item.project}`, (ask) => ado.choices('parent', { base: 'all', text: '', filters: { project: [item.project] } }, scope, ask), { lazy: true })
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
    write.pick(id ? `#${item.id} is now under #${id}` : `#${item.id} has no parent now`, to(id, title), to(parent?.id ?? null, parent?.title))
  }
  return (
    <div className="group/parent flex min-w-0 items-center gap-1">
      {parent && (
        <Button size="sm" variant="ghost" className={`${VALUE} shrink hover:underline`} title={parent.title} onClick={() => void navigate(itemPath(parent.id))}>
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
