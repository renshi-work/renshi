import { enc, type Client, type Op } from './client'
import { editableMarkdown, isMarkdown, mentionedIds } from './markdown'
import { both, descendants, either, filtered, isIn, isNotIn, parentsOf, says, select, under, value } from './wiql'
import {
  AdoError,
  type BacklogGroup,
  type Category,
  type Change,
  type Comment,
  type DevLink,
  type DevStatus,
  type FieldInput,
  type FieldKind,
  type FieldValue,
  type ItemDetail,
  type ItemRef,
  type ItemType,
  type ChoiceAsk,
  type Found,
  type Page,
  type Person,
  type Planning,
  type Query,
  type RichText,
  type SavedQuery,
  type Scope,
  type Sprint,
  type State,
  type TextField,
  type TypeInfo,
  type WorkItem
} from './types'

/** Reading and writing work items: the pages (data.ts) and the background check (news.ts) share it. */

/** A list loads this many rows at first, the rest with "Load more". */
export const FIRST = 50
/** The saved queries a menu lists before Load all, or a search. */
const QUERIES = 15
/** What one WIQL question may find: past it, the list says so and the search narrows it. */
export const MOST = 1000
const BATCH = 200
const COMMENTS = '7.1-preview.4'

const MINUTE = 60_000

/** "Project\Iteration\Sprint 1" or "\Project\Iteration\Sprint 1" (a classification node's) → "Project\Sprint 1". */
export const pathOf = (path: string) => path.replace(/^\\+/, '').replace(/^([^\\]+)\\(?:Iteration|Area)(?=\\|$)/, '$1')

export const toPerson = (p: any): Person | null =>
  p && typeof p === 'object' && (p.uniqueName || p.id) ? { id: String(p.id ?? p.uniqueName), name: p.displayName ?? p.uniqueName, unique: p.uniqueName ?? p.displayName ?? '' } : null

const KINDS: [RegExp, ItemType['kind']][] = [
  [/bug|defect/i, 'bug'],
  [/epic/i, 'epic'],
  [/feature/i, 'feature'],
  [/story|backlog item|requirement/i, 'story'],
  [/task/i, 'task'],
  [/issue|impediment/i, 'issue'],
  [/test/i, 'test']
]
export const toType = (name: string): ItemType => ({ name, kind: KINDS.find(([test]) => test.test(name))?.[1] ?? 'other' })

const CATEGORIES: Category[] = ['Proposed', 'InProgress', 'Resolved', 'Completed', 'Removed']
const toCategory = (c: string): Category => CATEGORIES.find((x) => x.toLowerCase() === String(c).toLowerCase()) ?? 'InProgress'

const EFFORT = ['Microsoft.VSTS.Scheduling.StoryPoints', 'Microsoft.VSTS.Scheduling.Effort', 'Microsoft.VSTS.Scheduling.Size']
const ROW_FIELDS = [
  'System.Id',
  'System.Rev',
  'System.TeamProject',
  'System.Title',
  'System.WorkItemType',
  'System.State',
  'System.AssignedTo',
  'System.CreatedBy',
  'System.AreaPath',
  'System.IterationPath',
  'System.Tags',
  'System.Parent',
  'System.CreatedDate',
  'System.ChangedDate',
  'Microsoft.VSTS.Common.Priority',
  ...EFFORT
]

const REPRO = 'Microsoft.VSTS.TCM.ReproSteps'
const SYSTEM_INFO = 'Microsoft.VSTS.TCM.SystemInfo'
const CRITERIA = 'Microsoft.VSTS.Common.AcceptanceCriteria'
const DESCRIPTION = 'System.Description'
/** The rich text fields the item page shows: HTML, or Markdown where Azure DevOps' Markdown editor wrote them. */
const RICH = [DESCRIPTION, REPRO, CRITERIA, SYSTEM_INFO]

/** A field of the organization, as `/_apis/wit/fields` says it. */
interface FieldDef {
  name: string
  type: string
  readOnly: boolean
  identity: boolean
}

/** How the item page edits a field of this definition. */
function kindOf(def: FieldDef): FieldKind {
  if (def.readOnly || def.type === 'guid') return 'readOnly'
  if (def.identity || def.type === 'identity') return 'person'
  if (def.type === 'integer' || def.type === 'picklistInteger') return 'integer'
  if (def.type === 'double' || def.type === 'picklistDouble') return 'number'
  if (def.type === 'dateTime') return 'date'
  if (def.type === 'boolean') return 'boolean'
  if (def.type === 'plainText') return 'longText'
  return 'text'
}

const TEXT_NAMES: Record<string, string> = { [REPRO]: 'Repro steps', [SYSTEM_INFO]: 'System info', [CRITERIA]: 'Acceptance criteria', [DESCRIPTION]: 'Description' }
/**
 * The rich text fields of the page, in its order: a bug's repro steps come first; a story's description says what it is,
 * so it comes before its acceptance criteria. `main`: shown empty too, when the type has them.
 */
const TEXTS = {
  bug: { order: [REPRO, SYSTEM_INFO, CRITERIA, DESCRIPTION], main: [REPRO] },
  other: { order: [DESCRIPTION, CRITERIA, REPRO, SYSTEM_INFO], main: [DESCRIPTION, CRITERIA] }
}

/** Fields the item page shows apart, or that say nothing to a reader. */
const SHOWN = new Set([
  ...ROW_FIELDS,
  'System.Description',
  'System.History',
  'System.Reason',
  'System.CommentCount',
  'System.ChangedBy',
  'System.AuthorizedAs',
  'System.AuthorizedDate',
  'System.RevisedDate',
  'System.Watermark',
  'System.BoardColumn',
  'System.BoardColumnDone',
  'System.BoardLane',
  'System.AreaId',
  'System.IterationId',
  'System.NodeName',
  'System.TeamProject',
  'System.PersonId',
  'Microsoft.VSTS.TCM.ReproSteps',
  'Microsoft.VSTS.TCM.SystemInfo',
  'Microsoft.VSTS.Common.AcceptanceCriteria',
  'Microsoft.VSTS.Common.Severity',
  'Microsoft.VSTS.Common.StackRank',
  'Microsoft.VSTS.Common.BacklogPriority',
  'Microsoft.VSTS.Common.StateChangeDate',
  'Microsoft.VSTS.Common.ActivatedDate',
  'Microsoft.VSTS.Common.ActivatedBy',
  'Microsoft.VSTS.Common.ResolvedDate',
  'Microsoft.VSTS.Common.ResolvedBy',
  'Microsoft.VSTS.Common.ClosedDate',
  'Microsoft.VSTS.Common.ClosedBy',
  'Microsoft.VSTS.TCM.Steps',
  'Microsoft.VSTS.TCM.Parameters',
  'Microsoft.VSTS.TCM.LocalDataSource'
])

/** The area and iteration paths cut into levels: what the Area and Iteration rows already say. */
const LEVELS = /^System\.(Area|Iteration)Level\d+$/

/** Changes History leaves out: Azure DevOps' own bookkeeping. */
const QUIET = /^(System\.(Rev|ChangedDate|ChangedBy|AuthorizedDate|AuthorizedAs|RevisedDate|Watermark|PersonId|AreaId|IterationId|NodeName|AreaLevel\d|IterationLevel\d|CommentCount|History|BoardColumnDone|TeamProject|Id)|Microsoft\.VSTS\.Common\.(StateChangeDate|StackRank|BacklogPriority|ActivatedDate|ResolvedDate|ClosedDate)|WEF_.*)$/

export type WorkItems = ReturnType<typeof workItems>

export function workItems(client: Client) {
  const { get, post, patch } = client

  // ---- answers kept a while: what rarely changes ----

  const kept = new Map<string, { at: number; value: Promise<any> }>()
  function memo<T>(key: string, minutes: number, load: () => Promise<T>): Promise<T> {
    const old = kept.get(key)
    if (old && Date.now() - old.at < minutes * MINUTE) return old.value
    const value = load()
    kept.set(key, { at: Date.now(), value })
    value.catch(() => kept.get(key)?.value === value && kept.delete(key))
    return value
  }

  /** `fn` over each, four at a time. */
  async function each<T, R>(list: T[], fn: (t: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(list.length)
    let next = 0
    await Promise.all(
      Array.from({ length: Math.min(4, list.length) }, async () => {
        while (next < list.length) {
          const at = next++
          out[at] = await fn(list[at])
        }
      })
    )
    return out
  }

  /** The organization's fields: their labels, and which exist (a process may lack story points). */
  const fields = () =>
    memo('fields', 30, async () => {
      const all: any[] = (await get('/_apis/wit/fields')).value ?? []
      return new Map<string, FieldDef>(all.map((f) => [f.referenceName, { name: f.name, type: String(f.type ?? ''), readOnly: !!f.readOnly, identity: !!f.isIdentity }]))
    })

  /** A work item type's fields, by reference name, with the values a picklist may take (in the process' order). */
  const typeFields = (project: string, type: string) =>
    memo(`type-fields:${project}:${type}`, 10, async () => {
      const all: any[] = (await get(`/${enc(project)}/_apis/wit/workitemtypes/${enc(type)}/fields?$expand=allowedValues`)).value ?? []
      return new Map<string, { allowed: string[] }>(all.map((f) => [f.referenceName, { allowed: (f.allowedValues ?? []).filter((v: unknown) => typeof v === 'string' || typeof v === 'number').map(String) }]))
    })

  const types = (project: string) =>
    memo(`types:${project}`, 10, async (): Promise<TypeInfo[]> => {
      const all: any[] = (await get(`/${enc(project)}/_apis/wit/workitemtypes`)).value ?? []
      return all.map((t) => ({ ...toType(t.name), disabled: !!t.isDisabled, states: (t.states ?? []).map((s: any) => ({ name: s.name, category: toCategory(s.category) })) }))
    })

  const stateOf = (all: TypeInfo[], type: string, name: string): State => all.find((t) => t.name === type)?.states.find((s) => s.name === name) ?? { name, category: 'InProgress' }

  /** The process' order and effort fields. */
  const process = (project: string) =>
    memo(`process:${project}`, 30, async () => {
      const config = await get(`/${enc(project)}/_apis/work/processconfiguration`).catch(() => null)
      const tf = config?.typeFields ?? {}
      return { order: (tf.Order?.referenceName as string) ?? 'Microsoft.VSTS.Common.StackRank', effort: tf.Effort?.referenceName as string | undefined }
    })

  /**
   * The fields a type's form in Azure DevOps lets one edit: on its layout, shown, not read-only. The others (a date a
   * rule sets, a field left off the form) are read there, not edited. Undefined when Azure DevOps does not say (a
   * process the processes API does not know): then every field Azure DevOps does not set itself is edited.
   */
  const editable = (project: string, type: string): Promise<Set<string> | undefined> =>
    memo(`editable:${project}:${type}`, 10, async () => {
      const process = (await get(`/_apis/projects/${enc(project)}?includeCapabilities=true`)).capabilities?.processTemplate?.templateTypeId
      if (!process) return undefined
      const wits: any[] = (await get(`/_apis/work/processes/${enc(process)}/workitemtypes`)).value ?? []
      const wit = wits.find((t) => t.name === type)?.referenceName
      if (!wit) return undefined
      const layout = await get(`/_apis/work/processes/${enc(process)}/workitemtypes/${enc(wit)}/layout`)
      const shown = (x: any) => x.visible !== false
      const controls: any[] = [
        ...(layout.systemControls ?? []),
        ...(layout.pages ?? []).filter(shown).flatMap((p: any) => (p.sections ?? []).flatMap((s: any) => (s.groups ?? []).filter(shown).flatMap((g: any) => g.controls ?? [])))
      ]
      return new Set(controls.filter((c) => shown(c) && !c.readOnly && !c.isContribution && typeof c.id === 'string').map((c) => c.id as string))
    }).catch(() => undefined)

  /** The states that mean done (or removed) in these projects, by name. */
  async function doneStates(projects: string[], removedOnly = false): Promise<string[]> {
    const all = (await each(projects, types)).flat()
    return [...new Set(all.flatMap((t) => t.states.filter((s) => s.category === 'Removed' || (!removedOnly && s.category === 'Completed')).map((s) => s.name)))]
  }

  // ---- teams ----

  const teamPath = (s: Scope) => `/${enc(s.project)}/${enc(s.team)}`

  const teamSettings = (s: Scope) => memo(`settings:${s.project}:${s.team}`, 10, () => get(`${teamPath(s)}/_apis/work/teamsettings`))

  /** The team's areas, as a WIQL clause. */
  const teamAreas = (s: Scope) =>
    memo(`areas:${s.project}:${s.team}`, 10, async () => {
      const tf = await get(`${teamPath(s)}/_apis/work/teamsettings/teamfieldvalues`)
      const field: string = tf.field?.referenceName ?? 'System.AreaPath'
      const values: any[] = tf.values ?? []
      const clause = either(...values.map((v) => (field === 'System.AreaPath' && v.includeChildren ? under(field, [v.value]) : `[${field}] = ${value(v.value)}`)))
      return { clause, default: String(tf.defaultValue ?? values[0]?.value ?? s.project) }
    })

  const sprints = (s: Scope) =>
    memo(`sprints:${s.project}:${s.team}`, 5, async (): Promise<Sprint[]> => {
      const all: any[] = (await get(`${teamPath(s)}/_apis/work/teamsettings/iterations`)).value ?? []
      return all.map((i) => ({
        id: String(i.id),
        name: i.name,
        path: pathOf(i.path ?? i.name),
        start: i.attributes?.startDate ?? undefined,
        end: i.attributes?.finishDate ?? undefined,
        timeFrame: i.attributes?.timeFrame === 'current' ? 'current' : i.attributes?.timeFrame === 'future' ? 'future' : 'past',
        project: s.project,
        team: s.team
      }))
    })

  async function planning(s: Scope): Promise<Planning> {
    const [settings, areas, all] = await Promise.all([teamSettings(s), teamAreas(s), sprints(s)])
    // Under the project's name, as System.IterationPath says it, whatever form the settings give.
    const inProject = (node: any) => {
      const path = pathOf(node?.path || node?.name || s.project)
      return path === s.project || path.startsWith(`${s.project}\\`) ? path : `${s.project}\\${path}`
    }
    const backlog = inProject(settings.backlogIteration)
    const current = all.find((x) => x.timeFrame === 'current')
    const iteration = /current/i.test(settings.defaultIterationMacro ?? '') && current ? current.path : settings.defaultIteration ? inProject(settings.defaultIteration) : backlog
    return { project: s.project, team: s.team, sprints: all.filter((x) => x.timeFrame !== 'past'), backlog, area: pathOf(areas.default), iteration }
  }

  // ---- questions ----

  /** The ids WIQL finds, at most `top`. `team`: the team the question is asked as (its @CurrentIteration). */
  async function wiql(query: string, top = MOST, team?: Scope): Promise<number[]> {
    const found = await post(`${team ? teamPath(team) : ''}/_apis/wit/wiql?$top=${top}&timePrecision=true`, { query })
    return ids(found)
  }
  const ids = (found: any): number[] => [...new Set<number>([...(found?.workItems ?? []).map((w: any) => w.id), ...(found?.workItemRelations ?? []).flatMap((r: any) => (r.target ? [r.target.id] : []))])]

  /** A query saved in Azure DevOps, run by its id. */
  const savedQuery = async (q: { id: string; project: string }) => ids(await get(`/${enc(q.project)}/_apis/wit/wiql/${enc(q.id)}?$top=${MOST}`))

  /** These fields of these work items, in their order; those the user may not see are left out. */
  async function raw(list: number[], wanted: string[]): Promise<any[]> {
    if (!list.length) return []
    const known = await fields()
    const asked = wanted.filter((f) => known.has(f))
    const chunks = Array.from({ length: Math.ceil(list.length / BATCH) }, (_, n) => list.slice(n * BATCH, (n + 1) * BATCH))
    const found = (await each(chunks, async (chunk) => (await post('/_apis/wit/workitemsbatch', { ids: chunk, fields: asked, errorPolicy: 'omit' })).value ?? [])).flat()
    const byId = new Map(found.filter(Boolean).map((w: any) => [w.id, w]))
    return list.flatMap((id) => byId.get(id) ?? [])
  }

  async function toItems(found: any[]): Promise<WorkItem[]> {
    const projects = [...new Set(found.map((w) => String(w.fields['System.TeamProject'])))]
    const known = new Map(await each(projects, async (p) => [p, await types(p).catch(() => [])] as const))
    const efforts = new Map(await each(projects, async (p) => [p, (await process(p).catch(() => null))?.effort] as const))
    return found.map((w) => toItem(w, known.get(String(w.fields['System.TeamProject'])) ?? [], efforts.get(String(w.fields['System.TeamProject']))))
  }

  function toItem(w: any, known: TypeInfo[], effortField?: string): WorkItem {
    const f = w.fields
    const effort = [effortField, ...EFFORT].flatMap((ref) => (ref && typeof f[ref] === 'number' ? [f[ref] as number] : []))[0]
    return {
      id: w.id,
      rev: w.rev ?? f['System.Rev'],
      project: f['System.TeamProject'],
      title: f['System.Title'] ?? '',
      type: toType(f['System.WorkItemType']),
      state: stateOf(known, f['System.WorkItemType'], f['System.State']),
      assignee: toPerson(f['System.AssignedTo']),
      createdBy: toPerson(f['System.CreatedBy']),
      area: f['System.AreaPath'] ?? '',
      iteration: f['System.IterationPath'] ?? '',
      tags: tagsOf(f['System.Tags']),
      ...(typeof f['System.Parent'] === 'number' && { parent: f['System.Parent'] }),
      ...(effort !== undefined && { effort }),
      ...(typeof f['Microsoft.VSTS.Common.Priority'] === 'number' && { priority: f['Microsoft.VSTS.Common.Priority'] }),
      created: f['System.CreatedDate'],
      changed: f['System.ChangedDate']
    }
  }

  const load = async (list: number[]) => toItems(await raw(list, ROW_FIELDS))

  /** The first rows of what was found, the rest to load with `more`. */
  async function page(found: number[], size = FIRST): Promise<Page> {
    const rest = found.slice(size)
    return { items: await load(found.slice(0, size)), ...(rest.length && { next: rest.join(',') }) }
  }
  const more = (next: string, size = FIRST) => page(next.split(',').map(Number), size)

  /** The projects a query covers: those its filter names, else the scope's. */
  const projectsOf = (q: Query, scope: Scope[]) => (q.filters.project?.length ? q.filters.project : scope.map((s) => s.project))
  const scopeOf = (q: Query, scope: Scope[]) => (q.filters.project?.length ? scope.filter((s) => q.filters.project!.includes(s.project)) : scope)

  /**
   * The work items under these, at every depth, these left out. Kept a minute: each list and its count ask it. The
   * link query answers each link as a source and its target; the parents themselves come with no source.
   */
  const family = (parents: number[]) =>
    memo(`family:${[...parents].sort((a, b) => a - b).join()}`, 1, async (): Promise<number[]> => {
      if (!parents.length) return []
      const found = await post(`/_apis/wit/wiql?$top=${MOST}`, { query: descendants(parents) })
      return [...new Set<number>((found?.workItemRelations ?? []).flatMap((r: any) => (r.source && r.target ? [r.target.id] : [])))]
    })
  /**
   * What a list's Parent filter stands for. `stable`: the parents' own ids, so the question a view asks (the background
   * check's) stays the same when a child is added.
   */
  const familyOf = (q: Query, stable = false) => (stable ? Promise.resolve(parentsOf(q.filters)) : family(parentsOf(q.filters)))

  /** The current sprints' paths of the teams on screen: what `@current` stands for. */
  const currentPaths = async (scope: Scope[]) => (await each(scope, (s) => sprints(s).catch(() => []))).flat().filter((s) => s.timeFrame === 'current').map((s) => s.path)

  /** The WIQL of a list of filters (base `all`), or undefined when it covers no project. */
  async function searchWiql(q: Query, scope: Scope[], stable = false): Promise<string | undefined> {
    const projects = projectsOf(q, scope)
    if (!projects.length) return undefined
    const state = q.filters.state ?? []
    const [removed, done, current, kin] = await Promise.all([
      state.length ? [] : doneStates(projects, true),
      state.includes('@open') ? doneStates(projects) : [],
      q.filters.iteration?.includes('@current') ? currentPaths(scope) : [],
      familyOf(q, stable)
    ])
    return both(
      isIn('System.TeamProject', projects),
      removed.length > 0 && isNotIn('System.State', removed),
      filtered({ ...q.filters, project: undefined }, current, kin, done),
      says(q.text)
    )
  }

  /** A team's backlog: its requirements (and bugs, when the team tracks them so) nobody finished, in the team's order. */
  async function backlogWiql(q: Query, s: Scope, stable = false) {
    const [settings, areas, plan, { order }, hidden, kin] = await Promise.all([teamSettings(s), teamAreas(s), planning(s), process(s.project), doneStates([s.project]), familyOf(q, stable)])
    const bugs = settings.bugsBehavior === 'asRequirements'
    const where = both(
      `[System.TeamProject] = ${value(s.project)}`,
      either(`[System.WorkItemType] IN GROUP 'Microsoft.RequirementCategory'`, bugs && `[System.WorkItemType] IN GROUP 'Microsoft.BugCategory'`),
      hidden.length > 0 && isNotIn('System.State', hidden),
      areas.clause,
      under('System.IterationPath', [plan.backlog]),
      filtered({ ...q.filters, project: undefined, iteration: undefined }, [], kin),
      says(q.text)
    )
    return { where, order: `[${order}] ASC, [System.Id] ASC` }
  }

  /**
   * The ids a view holds, as its tab would list them (the background check's question). The question names the parents
   * picked, not what is under them: a child added since is news, not another question.
   */
  async function viewIds(q: Query, scope: Scope[]): Promise<{ question: string; ids: number[] }> {
    if (q.base === 'query') return { question: JSON.stringify(q.adoQuery ?? null), ids: q.adoQuery ? await savedQuery(q.adoQuery) : [] }
    if (q.base === 'backlog') {
      const asked = await each(scopeOf(q, scope), async (s) => {
        const [w, said] = await Promise.all([backlogWiql(q, s), backlogWiql(q, s, true)])
        return { question: said.where, ids: await wiql(select(w.where, w.order), MOST, s) }
      })
      return { question: asked.map((a) => a.question).join('\n'), ids: asked.flatMap((a) => a.ids) }
    }
    const [where, said] = await Promise.all([searchWiql(q, scope), searchWiql(q, scope, true)])
    return { question: said ?? '', ids: where ? await wiql(select(where), MOST) : [] }
  }

  // ---- one work item ----

  async function item(id: number): Promise<ItemDetail> {
    const w = await get(`/_apis/wit/workitems/${id}?$expand=all`)
    const [base] = await toItems([w])
    const f = w.fields
    const known = await fields()
    const rels: any[] = w.relations ?? []
    const idOf = (url: string) => Number(/\/workItems\/(\d+)$/i.exec(url)?.[1])
    const parentId = rels.filter((r) => r.rel === 'System.LinkTypes.Hierarchy-Reverse').map((r) => idOf(r.url))[0]
    const childIds = rels.filter((r) => r.rel === 'System.LinkTypes.Hierarchy-Forward').map((r) => idOf(r.url))
    const relatedLinks = rels.filter((r) => /^(System\.LinkTypes|Microsoft\.VSTS)\./.test(r.rel) && !r.rel.startsWith('System.LinkTypes.Hierarchy') && /\/workItems\/\d+$/i.test(r.url))
    const linked = await load([...new Set([parentId, ...childIds, ...relatedLinks.map((r) => idOf(r.url))].filter((n) => Number.isFinite(n)))]).catch(() => [])
    const ref = (n: number): ItemRef => {
      const found = linked.find((x) => x.id === n)
      return { id: n, ...(found && { title: found.title, item: found }) }
    }
    const org = (await client.me()).org
    const bug = base.type.kind === 'bug'
    const field = (ref: string) => (typeof f[ref] === 'string' && f[ref].trim() ? (f[ref] as string) : undefined)
    const markdown = RICH.filter((ref) => isMarkdown(w.multilineFieldsFormat, ref))
    const [names, own, effortRef, onForm] = await Promise.all([
      mentionNames(markdown.flatMap((ref) => mentionedIds(field(ref) ?? ''))),
      typeFields(base.project, base.type.name).catch(() => new Map<string, { allowed: string[] }>()),
      process(base.project).then((p) => p.effort).catch(() => undefined),
      editable(base.project, base.type.name)
    ])
    const rich = (ref: string): RichText | undefined => {
      const said = field(ref)
      return said === undefined ? undefined : markdown.includes(ref) ? { markdown: editableMarkdown(said, names) } : { html: said }
    }
    // A type Azure DevOps did not describe (no answer) shows what it holds and its main fields.
    const has = (ref: string) => !own.size || own.has(ref)
    const { order, main } = TEXTS[bug ? 'bug' : 'other']
    const texts: TextField[] = order.flatMap((ref) => {
      const text = rich(ref)
      return text || (main.includes(ref) && has(ref)) ? [{ ref, name: TEXT_NAMES[ref], ...(text && { text }), format: markdown.includes(ref) ? ('markdown' as const) : ('html' as const) }] : []
    })
    const effort = [effortRef, ...EFFORT].find((ref) => ref && (own.size ? own.has(ref) : typeof f[ref] === 'number'))

    const shown: FieldValue[] = Object.entries<any>(f).flatMap(([ref, v]): FieldValue[] => {
      if (SHOWN.has(ref) || LEVELS.test(ref) || ref.startsWith('WEF_') || v === null || v === '' || v === undefined) return []
      const def = known.get(ref)
      if (!def || def.type === 'html' || def.type === 'history' || def.type === 'treePath') return []
      const kind = onForm && !onForm.has(ref) ? 'readOnly' : kindOf(def)
      const person = toPerson(v)
      if (person && typeof v === 'object') return [{ ref, name: def.name, value: person.name, person, kind, raw: person.unique }]
      if (typeof v === 'object') return []
      const text = def.type === 'dateTime' ? new Date(v).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' }) : String(v)
      return [{ ref, name: def.name, value: text, kind, raw: String(v) }]
    })
    const allowed = Object.fromEntries([...own].filter(([, t]) => t.allowed.length > 0).map(([ref, t]) => [ref, t.allowed]))
    return {
      ...base,
      url: w._links?.html?.href ?? `https://dev.azure.com/${enc(org)}/${enc(base.project)}/_workitems/edit/${id}`,
      texts,
      ...(f['Microsoft.VSTS.Common.Severity'] && { severity: String(f['Microsoft.VSTS.Common.Severity']) }),
      allowed,
      ...(effort && { effortField: { ref: effort, name: known.get(effort)?.name ?? 'Effort' } }),
      fields: shown,
      ...(Number.isFinite(parentId) && { parentRef: ref(parentId) }),
      children: childIds.filter(Number.isFinite).map(ref),
      related: relatedLinks.map((r) => ({ ...ref(idOf(r.url)), label: r.attributes?.name ?? 'Related' })),
      dev: rels.filter((r) => r.rel === 'ArtifactLink').map((r) => devLink(r, org, base.project)),
      attachments: rels
        .filter((r) => r.rel === 'AttachedFile')
        .map((r) => ({ id: String(r.url).split('/').pop() ?? r.url, name: r.attributes?.name ?? 'File', size: r.attributes?.resourceSize, url: r.url })),
      comments: Number(f['System.CommentCount'] ?? 0)
    }
  }

  /** What a development link points at, and its status: a pull request's, a commit's message. */
  async function development(links: DevLink[]): Promise<Record<string, DevStatus>> {
    const out: Record<string, DevStatus> = {}
    await each(links, async (l) => {
      const [project, repo, id] = gitParts(l.artifact)
      if (!project || !repo || !id) return
      if (l.kind === 'pr') {
        const pr = await get(`/${enc(project)}/_apis/git/repositories/${enc(repo)}/pullrequests/${enc(id)}`).catch(() => null)
        if (pr) out[l.artifact] = { title: pr.title, status: pr.isDraft && pr.status === 'active' ? 'draft' : pr.status }
      } else if (l.kind === 'commit') {
        const commit = await get(`/${enc(project)}/_apis/git/repositories/${enc(repo)}/commits/${enc(id)}`).catch(() => null)
        if (commit) out[l.artifact] = { title: String(commit.comment ?? '').split('\n')[0] }
      }
    })
    return out
  }

  async function comments(item: WorkItem, next?: string): Promise<{ comments: Comment[]; next?: string }> {
    // A Markdown comment comes as Azure DevOps draws it too (`renderedText`), its mentions as HTML's.
    const page = await get(`/${enc(item.project)}/_apis/wit/workItems/${item.id}/comments?$top=50&order=desc&$expand=renderedText${next ? `&continuationToken=${enc(next)}` : ''}`, {
      version: COMMENTS
    })
    const list: any[] = page.comments ?? []
    return {
      comments: list.filter((c) => !c.isDeleted).map((c) => ({ id: c.id, who: toPerson(c.createdBy), at: c.createdDate, ...(c.modifiedDate && c.modifiedDate !== c.createdDate && { edited: c.modifiedDate }), html: (c.format === 'markdown' && c.renderedText) || c.text || '' })),
      ...(page.continuationToken && { next: String(page.continuationToken) })
    }
  }

  async function history(item: WorkItem): Promise<Change[]> {
    const known = await fields()
    const updates: any[] = []
    for (let skip = 0; skip < 2000; skip += 200) {
      const page: any[] = (await get(`/${enc(item.project)}/_apis/wit/workItems/${item.id}/updates?$top=200&$skip=${skip}`)).value ?? []
      updates.push(...page)
      if (page.length < 200) break
    }
    const said = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : typeof v === 'object' ? (toPerson(v)?.name ?? undefined) : String(v))
    return updates.flatMap((u) => {
      const at = u.fields?.['System.ChangedDate']?.newValue ?? u.revisedDate
      const who = toPerson(u.revisedBy)
      return Object.entries<any>(u.fields ?? {}).flatMap(([ref, change]): Change[] => {
        if (QUIET.test(ref)) return []
        const def = known.get(ref)
        const plain = def?.type !== 'html'
        const [from, to] = [change.oldValue, change.newValue].map((v) => (v && typeof v === 'object' ? toPerson(v) : null))
        return [{ id: u.id * 1000 + Object.keys(u.fields).indexOf(ref), who, at, field: def?.name ?? ref, ...(plain && { from: said(change.oldValue), to: said(change.newValue) }), ...((from || to) && { persons: { from, to } }) }]
      })
    })
  }

  // ---- people ----

  /**
   * Every user of the organization (Graph, on Microsoft Entra ID or Microsoft accounts), kept half an hour: what a search
   * looks in by any word. Azure DevOps' own searches match the start of a display name only, and companies often write
   * it last name first ("AGARWAL Vinamra" is not found by "vin"). Up to 20 pages (several thousand people); throws
   * when the token may not read Graph. Their `id` is Graph's (`GRAPH` + descriptor) until `realId` asks for theirs.
   */
  const orgPeople = () =>
    memo('org-people', 30, async (): Promise<Person[]> => {
      const people: Person[] = []
      let next: string | undefined
      for (let page = 0; page < 20; page++) {
        const r = await client.page(`/_apis/graph/users?subjectTypes=aad,msa${next ? `&continuationToken=${enc(next)}` : ''}`, { host: 'vssps', version: '7.1-preview.1' })
        for (const u of (r.body?.value ?? []) as any[]) if (u.descriptor && u.principalName) people.push({ id: GRAPH + u.descriptor, name: String(u.displayName || u.principalName), unique: String(u.principalName) })
        next = r.next
        if (!next) break
      }
      return people
    })

  /** A person with their id in the organization, which a mention names: Graph's people get theirs asked. */
  async function realId(p: Person): Promise<Person> {
    if (!p.id.startsWith(GRAPH)) return p
    const key = await memo(`id:${p.id}`, 60, () => get(`/_apis/graph/storagekeys/${enc(p.id.slice(GRAPH.length))}`, { host: 'vssps', version: '7.1-preview.1' }))
    if (!key?.value) throw new AdoError('missing', `Azure DevOps did not find ${p.name}`)
    return { ...p, id: String(key.value) }
  }

  /** The names of the people Markdown mentions (`@<id>`), by lower-case id; those not found are left out. */
  async function mentionNames(ids: string[]): Promise<Map<string, string>> {
    const asked = [...new Set(ids)]
    if (!asked.length) return new Map()
    const found: any[] = (await get(`/_apis/identities?identityIds=${asked.map(enc).join(',')}&queryMembership=None`, { host: 'vssps' }).catch(() => null))?.value ?? []
    return new Map(found.filter((i) => i?.id && (i.customDisplayName || i.providerDisplayName)).map((i) => [String(i.id).toLowerCase(), String(i.customDisplayName || i.providerDisplayName)]))
  }

  /**
   * Those of IdentityPicker's directory people who are in the organization, with their id there (what a mention names):
   * by their descriptors in one question, else by their address, ten at most. The others never joined: left out.
   */
  async function joined(people: any[]): Promise<Person[]> {
    if (!people.length) return []
    const descriptors = people.map((i) => i.subjectDescriptor).filter(Boolean) as string[]
    const byDescriptor = descriptors.length
      ? imsPeople((await get(`/_apis/identities?subjectDescriptors=${descriptors.map(enc).join(',')}&queryMembership=None`, { host: 'vssps' }).catch(() => null))?.value)
      : []
    const address = (i: any) => String(i.signInAddress || i.mail).toLowerCase()
    const left = people.filter((i) => !byDescriptor.some((p) => p.unique.toLowerCase() === address(i))).slice(0, 10)
    const byAddress = await each(left, async (i) => imsPeople((await get(`/_apis/identities?searchFilter=General&filterValue=${enc(address(i))}&queryMembership=None`, { host: 'vssps' }).catch(() => null))?.value))
    return [...byDescriptor, ...byAddress.flat()]
  }

  // ---- writes ----

  /** Every change of a work item is a JSON Patch; Azure DevOps' rule errors come back in its words. */
  const write = (id: number, ops: Op[]) => patch(`/_apis/wit/workitems/${id}`, ops)

  return {
    memo,
    each,
    fields,
    types,
    process,
    doneStates,
    teamSettings,
    teamAreas,
    sprints,
    planning,
    wiql,
    savedQuery,
    raw,
    toItems,
    load,
    page,
    more,
    projectsOf,
    scopeOf,
    currentPaths,
    family,
    familyOf,
    searchWiql,
    backlogWiql,
    viewIds,
    item,
    development,
    comments,
    history,
    write,

    /** The team backlog of each team on screen: its current sprint, its coming ones, then the rest, in the team's order. */
    async backlog(q: Query, scope: Scope[]): Promise<BacklogGroup[]> {
      const groups = await each(scopeOf(q, scope), async (s): Promise<BacklogGroup[]> => {
        const [{ where, order }, plan] = await Promise.all([backlogWiql(q, s), planning(s)])
        const found = await wiql(select(where, order), MOST, s)
        const all = await raw(found, ['System.IterationPath'])
        const at = new Map(all.map((w) => [w.id as number, String(w.fields['System.IterationPath'])]))
        const shown = plan.sprints.filter((x) => x.timeFrame === 'current' || x.timeFrame === 'future')
        const sections = [...shown.map((sprint) => ({ sprint, ids: found.filter((id) => at.get(id) === sprint.path) })), { sprint: undefined, ids: found.filter((id) => !shown.some((x) => x.path === at.get(id))) }]
        return each(sections, async ({ sprint, ids: inIt }) => ({
          id: `${s.project}:${s.team}:${sprint?.id ?? 'rest'}`,
          project: s.project,
          team: s.team,
          ...(sprint && { sprint }),
          ...(await page(inIt, 100)),
          total: inIt.length
        }))
      })
      return groups.flat()
    },

    async setState(item: WorkItem, state: string) {
      await write(item.id, [{ op: 'add', path: '/fields/System.State', value: state }])
    },
    async assign(item: WorkItem, person: Person | null) {
      await write(item.id, [{ op: 'add', path: '/fields/System.AssignedTo', value: person?.unique ?? '' }])
    },
    async setTags(item: WorkItem, tags: string[]) {
      await write(item.id, [{ op: 'add', path: '/fields/System.Tags', value: tags.join('; ') }])
    },
    /** Fields by reference name (null empties one); a rich text field in `markdown` stays Markdown. */
    async update(item: WorkItem, values: Record<string, FieldInput>, markdown: string[] = []) {
      const ops: Op[] = Object.entries(values).flatMap(([ref, value]): Op[] => [
        value === null ? { op: 'remove', path: `/fields/${ref}` } : { op: 'add', path: `/fields/${ref}`, value },
        ...(markdown.includes(ref) && value !== null ? [{ op: 'add' as const, path: `/multilineFieldsFormat/${ref}`, value: 'Markdown' }] : [])
      ])
      await write(item.id, ops)
    },
    /** Its parent link replaced, at the revision it was read at (another change in between: Azure DevOps refuses). */
    async setParent(item: WorkItem, parent: number | null) {
      const w = await get(`/_apis/wit/workitems/${item.id}?$expand=relations`)
      const rels: any[] = w.relations ?? []
      const at = rels.findIndex((r) => r.rel === 'System.LinkTypes.Hierarchy-Reverse')
      const org = (await client.me()).org
      await write(item.id, [
        { op: 'test', path: '/rev', value: w.rev },
        ...(at >= 0 ? [{ op: 'remove' as const, path: `/relations/${at}` }] : []),
        ...(parent ? [{ op: 'add' as const, path: '/relations/-', value: { rel: 'System.LinkTypes.Hierarchy-Reverse', url: `https://dev.azure.com/${enc(org)}/_apis/wit/workItems/${parent}` } }] : [])
      ])
    },
    async setIteration(item: WorkItem, path: string) {
      await write(item.id, [{ op: 'add', path: '/fields/System.IterationPath', value: path }])
    },
    /** Between two others in the team's order (Azure DevOps works out the rank). */
    async rank(item: WorkItem, s: Scope, between: { previous?: number; next?: number }) {
      await patch(`${teamPath(s)}/_apis/work/workitemsorder`, { ids: [item.id], parentId: 0, previousId: between.previous ?? 0, nextId: between.next ?? 0, iterationPath: '' }, { version: '7.1-preview.1' })
    },
    async comment(item: WorkItem, html: string) {
      await post(`/${enc(item.project)}/_apis/wit/workItems/${item.id}/comments`, { text: html }, { version: COMMENTS })
    },
    async create(project: string, type: string, ops: Op[]): Promise<number> {
      const made = await patch(`/${enc(project)}/_apis/wit/workitems/${enc(`$${type}`)}`, ops)
      if (typeof made?.id !== 'number') throw new AdoError('other', 'Azure DevOps did not say which work item it made')
      return made.id
    },

    async people(project: string): Promise<Person[]> {
      return memo(`people:${project}`, 10, async () => {
        const teams: any[] = (await get(`/_apis/projects/${enc(project)}/teams?$top=100`)).value ?? []
        return membersOf(await each(teams.slice(0, 20), (t) => teamMembers(client, project, t.id, 500)))
      })
    },
    /** The first `top` members of each team: who a person filter lists before anything is typed. */
    orgPeople,
    realId,
    teamPeople: (teams: Scope[], top: number): Promise<Person[]> =>
      memo(`team-people:${top}:${JSON.stringify(teams)}`, 10, async () => membersOf(await each(teams, (s) => teamMembers(client, s.project, s.team, top)))),
    /**
     * People of the organization matching `text`. Azure DevOps' own pages ask IdentityPicker: its people of the
     * organization match by the start of their name ("AGARWAL Vinamra" by "ag"), those of the company's directory also by
     * first name, surname or address ("vin"), but come without their id in the organization, looked up here. The
     * documented identities search mostly matches a whole name or address. Both are asked; it fails only when both do.
     */
    async findPeople(text: string): Promise<Person[]> {
      const picker = post(
        '/_apis/IdentityPicker/Identities',
        {
          query: text,
          identityTypes: ['user'],
          operationScopes: ['ims', 'source'],
          options: { MinResults: 40, MaxResults: 40 },
          properties: ['DisplayName', 'SignInAddress', 'Mail', 'Active', 'SubjectDescriptor']
        },
        { version: '7.1-preview.1' }
      ).then(async (r): Promise<Person[]> => {
        const all = ((r?.results ?? []) as any[]).flatMap((q) => q.identities ?? []).filter((i: any) => i.active !== false && (i.signInAddress || i.mail))
        const members = all.filter((i: any) => i.localId).map((i: any) => ({ id: String(i.localId), name: String(i.displayName ?? ''), unique: String(i.signInAddress || i.mail) }))
        return [...members, ...(await joined(all.filter((i: any) => !i.localId)))]
      })
      const identities = get(`/_apis/identities?searchFilter=General&filterValue=${enc(text)}&queryMembership=None`, { host: 'vssps' }).then((r) => imsPeople(r?.value))
      const [a, b] = await Promise.allSettled([picker, identities])
      if (a.status === 'rejected' && b.status === 'rejected') throw a.reason
      const found = [a, b].flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
      return [...new Map(found.filter((p) => p.name && p.unique).map((p) => [p.unique.toLowerCase(), p])).values()]
    },

    /**
     * The saved queries of the projects (My Queries, Shared Queries, by their top folder): the first ones, those whose
     * name has `ask.text` (Azure DevOps' search), or (`ask.all`) every one two folders deep, or every match.
     */
    async savedQueries(scope: Scope[], ask: ChoiceAsk = {}): Promise<Found<SavedQuery>> {
      const projects = [...new Set(scope.map((s) => s.project))]
      const text = ask.text?.trim()
      if (text) {
        const found = await each(projects, async (project) => {
          const r = await get(`/${enc(project)}/_apis/wit/queries?$filter=${enc(text)}&$top=${ask.all ? 200 : QUERIES}&$expand=minimal`).catch(() => null)
          const items: SavedQuery[] = (r?.value ?? []).filter((q: any) => !q.isFolder && q.id).map((q: any) => toSavedQuery(q, project))
          return { items, more: !!r?.hasMore }
        })
        return { items: found.flatMap((f) => f.items), complete: !found.some((f) => f.more) }
      }
      const found = await each(projects, async (project) => {
        const roots: any[] = (await get(`/${enc(project)}/_apis/wit/queries?$depth=2&$expand=minimal`).catch(() => null))?.value ?? []
        const flat = (node: any, top: string): SavedQuery[] => (node.isFolder ? (node.children ?? []).flatMap((c: any) => flat(c, top || node.name)) : node.id ? [toSavedQuery(node, project, top)] : [])
        return roots.flatMap((r) => flat(r, ''))
      })
      const all = found.flat()
      return { items: ask.all ? all : all.slice(0, QUERIES), complete: !!ask.all || all.length <= QUERIES, total: all.length }
    }
  }
}

/** A saved query as Azure DevOps lists it: its path (`Shared Queries/Team A/Backlog`) says its folders; else `top`, the folder it was found in. */
function toSavedQuery(q: any, project: string, top = ''): SavedQuery {
  const parts = String(q.path ?? '').split('/')
  const place = parts.slice(1, -1).join(' / ')
  return { id: String(q.id), name: String(q.name), project, folder: parts.length > 1 ? parts[0] : top, ...(place && { place }) }
}

/** Graph's people's ids until their own is asked (`realId`). */
const GRAPH = 'graph:'

/** Identities as the documented search answers them (vssps' `_apis/identities`): people only, still active. */
const imsPeople = (identities: unknown): Person[] =>
  ((Array.isArray(identities) ? identities : []) as any[])
    .filter((i) => !i.isContainer && i.isActive !== false)
    .map((i) => ({ id: String(i.id), name: String(i.customDisplayName || i.providerDisplayName || ''), unique: String(i.properties?.Account?.$value ?? '') }))

/** A team's members, by the team's name or id. */
const teamMembers = (client: Client, project: string, team: string, top: number): Promise<any[]> =>
  client
    .get(`/_apis/projects/${enc(project)}/teams/${enc(team)}/members?$top=${top}`)
    .then((r) => r?.value ?? [])
    .catch(() => [])

/** Teams' members as people, each once, by name. Groups left out. */
function membersOf(teams: any[][]): Person[] {
  const byId = new Map<string, Person>()
  for (const m of teams.flat()) {
    const p = !m.identity?.isContainer && toPerson(m.identity)
    if (p) byId.set(p.id, p)
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

const tagsOf = (tags: unknown) =>
  typeof tags === 'string'
    ? tags
        .split(';')
        .map((t) => t.trim())
        .filter(Boolean)
    : []

/** A git artifact's project, repository and the rest (a pull request's id, a commit, a branch). */
function gitParts(artifact: string): string[] {
  const at = /^vstfs:\/\/\/Git\/\w+\/(.+)$/i.exec(artifact)
  if (!at) return []
  const parts = decodeURIComponent(at[1]).split('/')
  return [parts[0], parts[1], parts.slice(2).join('/')]
}

function devLink(r: any, org: string, project: string): DevLink {
  const artifact = String(r.url)
  const label = String(r.attributes?.name ?? 'Link')
  const base = `https://dev.azure.com/${encodeURIComponent(org)}`
  const [p, repo, rest] = gitParts(artifact)
  if (/\/Git\/PullRequestId\//i.test(artifact)) return { kind: 'pr', label, artifact, name: `Pull request ${rest}`, ...(org && { url: `${base}/${p}/_git/${repo}/pullrequest/${rest}` }) }
  if (/\/Git\/Commit\//i.test(artifact)) return { kind: 'commit', label, artifact, name: rest.slice(0, 8), ...(org && { url: `${base}/${p}/_git/${repo}/commit/${rest}` }) }
  if (/\/Git\/Ref\//i.test(artifact)) {
    const branch = rest.replace(/^GB/, '')
    return { kind: 'branch', label, artifact, name: branch, ...(org && { url: `${base}/${p}/_git/${repo}?version=GB${encodeURIComponent(branch)}` }) }
  }
  const build = /\/Build\/Build\/(\d+)$/i.exec(artifact)
  if (build) return { kind: 'build', label, artifact, name: `Build ${build[1]}`, ...(org && { url: `${base}/${encodeURIComponent(project)}/_build/results?buildId=${build[1]}` }) }
  return { kind: 'other', label, artifact, name: label }
}
