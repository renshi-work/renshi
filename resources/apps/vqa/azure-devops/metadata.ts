import { enc, type Client } from './client'
import { either, under, value } from './wiql'
import { PATH_KINDS, type Category, type PathKind, type Person, type Planning, type Scope, type Sprint, type State, type ItemType, type TypeInfo } from './types'

/**
 * What a project and its teams are made of, and what rarely changes: fields, types and states, the process, teams'
 * areas, sprints and backlog, the classification trees. Kept a while, so every list and item page asks it once.
 */

const MINUTE = 60_000

/**
 * A classification node's path ("\Project\Iteration\Sprint 1") as work items say it ("Project\Sprint 1"): Azure DevOps
 * puts the tree's own segment second, only there. Any other path (a work item's, a team's sprint) is as it is.
 */
export function pathOf(path: string): string {
  if (!path.startsWith('\\')) return path
  const [project, , ...rest] = path.replace(/^\\+/, '').split('\\')
  return [project, ...rest].join('\\')
}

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

export const stateOf = (all: TypeInfo[], type: string, name: string): State => all.find((t) => t.name === type)?.states.find((s) => s.name === name) ?? { name, category: 'InProgress' }

/** A field of the organization, as `/_apis/wit/fields` says it. */
export interface FieldDef {
  name: string
  type: string
  readOnly: boolean
  identity: boolean
}

/** `fn` over each, four at a time. */
export async function each<T, R>(list: T[], fn: (t: T) => Promise<R>): Promise<R[]> {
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

export const teamPath = (s: Scope) => `/${enc(s.project)}/${enc(s.team)}`

/** A path under the project's name, as `System.IterationPath` says it, whatever form it came in. */
const inProject = (s: Scope, path: string) => (path === s.project || path.startsWith(`${s.project}\\`) ? path : `${s.project}\\${path}`)

export type Metadata = ReturnType<typeof metadata>

export function metadata(client: Client) {
  const { get } = client

  // ---- answers kept a while ----

  const kept = new Map<string, { at: number; value: Promise<any> }>()
  function memo<T>(key: string, minutes: number, load: () => Promise<T>): Promise<T> {
    const old = kept.get(key)
    if (old && Date.now() - old.at < minutes * MINUTE) return old.value
    const value = load()
    kept.set(key, { at: Date.now(), value })
    value.catch(() => kept.get(key)?.value === value && kept.delete(key))
    return value
  }

  // ---- fields, types, the process ----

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
      const [all, categories]: any[][] = await Promise.all([
        get(`/${enc(project)}/_apis/wit/workitemtypes`).then((r) => r.value ?? []),
        get(`/${enc(project)}/_apis/wit/workitemtypecategories`).then((r) => r.value ?? [], () => [])
      ])
      const hidden = new Set<string>((categories.find((c) => c.referenceName === 'Microsoft.HiddenCategory')?.workItemTypes ?? []).map((t: any) => t.name))
      return all.map((t) => ({
        ...toType(t.name),
        disabled: !!t.isDisabled,
        hidden: hidden.has(t.name),
        states: (t.states ?? []).map((s: any) => ({ name: s.name, category: toCategory(s.category) })),
        ...(t.transitions && { transitions: Object.fromEntries(Object.entries(t.transitions as Record<string, any[]>).map(([from, to]) => [from, (to ?? []).map((x) => x.to)])) })
      }))
    })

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

  /** A project's areas or iterations as Azure DevOps keeps them: the root node, its children six levels down. */
  const classification = (project: string, kind: PathKind) => memo(`${kind}-tree:${project}`, 5, () => get(`/${enc(project)}/_apis/wit/classificationnodes/${PATH_KINDS[kind].tree}?$depth=6`))

  // ---- teams ----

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

  /**
   * The path of an iteration the team settings name (its backlog's, its default): their own `path` when they give it,
   * else the node of that id in the project's iterations (a backlog under a folder: its name alone would lose the folder).
   */
  async function iterationPath(s: Scope, node: any): Promise<string | undefined> {
    if (!node) return undefined
    if (node.path) return inProject(s, pathOf(String(node.path)))
    const find = (n: any): any => (!n ? undefined : n.identifier === node.id ? n : (n.children ?? []).map(find).find(Boolean))
    const found = node.id ? find(await classification(s.project, 'iteration').catch(() => null)) : undefined
    return found?.path ? pathOf(String(found.path)) : node.name ? inProject(s, String(node.name)) : undefined
  }

  async function planning(s: Scope): Promise<Planning> {
    const [settings, areas, all] = await Promise.all([teamSettings(s), teamAreas(s), sprints(s)])
    const backlog = (await iterationPath(s, settings.backlogIteration)) ?? s.project
    const current = all.find((x) => x.timeFrame === 'current')
    const iteration = /current/i.test(settings.defaultIterationMacro ?? '') && current ? current.path : ((await iterationPath(s, settings.defaultIteration)) ?? backlog)
    return { project: s.project, team: s.team, sprints: all.filter((x) => x.timeFrame !== 'past'), backlog, area: pathOf(areas.default), iteration }
  }

  /** The current sprints' paths of the teams on screen: what `@current` stands for. */
  const currentPaths = async (scope: Scope[]) => (await each(scope, (s) => sprints(s).catch(() => []))).flat().filter((s) => s.timeFrame === 'current').map((s) => s.path)

  return { memo, each, fields, typeFields, types, process, editable, doneStates, classification, teamSettings, teamAreas, sprints, planning, currentPaths }
}
