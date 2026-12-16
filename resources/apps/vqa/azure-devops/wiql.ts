import type { Filters } from './types'

/** Azure DevOps' query language (WIQL), written here only: nobody types or sees it. */

/** A value in quotes: whatever it holds, it stays a value. */
export const value = (text: string) => `'${text.replace(/'/g, "''").replace(/[\r\n\t]+/g, ' ')}'`

export const isIn = (field: string, values: (string | number)[]) => `[${field}] IN (${values.map((v) => (typeof v === 'number' ? v : value(v))).join(', ')})`
export const isNotIn = (field: string, values: (string | number)[]) => `[${field}] NOT IN (${values.map((v) => (typeof v === 'number' ? v : value(v))).join(', ')})`
export const both = (...clauses: (string | false | undefined)[]) => {
  const some = clauses.filter(Boolean) as string[]
  return some.length > 1 ? some.map((c) => `(${c})`).join(' AND ') : some.join('')
}
export const either = (...clauses: (string | false | undefined)[]) => {
  const some = clauses.filter(Boolean) as string[]
  return some.length > 1 ? `(${some.join(' OR ')})` : some.join('')
}
export const under = (field: string, paths: string[]) => either(...paths.map((p) => `[${field}] UNDER ${value(p)}`))

/** Ids to read, oldest change last. */
export const select = (where: string, order = '[System.ChangedDate] DESC') => `SELECT [System.Id] FROM WorkItems WHERE ${where || '[System.Id] > 0'} ORDER BY ${order}`

const person = (field: string, values: string[] | undefined) =>
  values?.length
    ? either(
        values.includes('me') && `[${field}] = @Me`,
        values.includes('none') && `[${field}] = ''`,
        values.some((v) => v !== 'me' && v !== 'none') &&
          isIn(
            field,
            values.filter((v) => v !== 'me' && v !== 'none')
          )
      )
    : undefined

/**
 * A list's filters. `current`: the current sprints' paths, what `@current` stands for (several teams, several sprints).
 * `family`: the ids under the parents picked (`descendants`). `done`: the states that mean done, what `@open` leaves out.
 */
export function filtered(f: Filters, current: string[] = [], family: number[] = [], done: string[] = []): string {
  const sprints = f.iteration?.flatMap((v) => (v === '@current' ? current : [v]))
  const states = f.state?.filter((v) => v !== '@open') ?? []
  return both(
    !!f.project?.length && isIn('System.TeamProject', f.project),
    !!f.type?.length && isIn('System.WorkItemType', f.type),
    !!f.state?.length &&
      either(states.length > 0 && isIn('System.State', states), f.state.includes('@open') && (done.length ? isNotIn('System.State', done) : '[System.Id] > 0')),
    // A parent with no child matches nothing.
    !!f.parent?.length && (family.length ? isIn('System.Id', family) : '[System.Id] < 0'),
    person('System.AssignedTo', f.assignee),
    person('System.CreatedBy', f.creator),
    !!f.area?.length && under('System.AreaPath', f.area),
    // `@current` with no sprint matches nothing.
    !!f.iteration?.length && (sprints?.length ? under('System.IterationPath', sprints) : '[System.Id] < 0'),
    !!f.tag?.length && either(...f.tag.map((t) => `[System.Tags] CONTAINS ${value(t)}`))
  )
}

/** The work items under these ones, children and theirs, down to the last: a tree query (which takes no ORDER BY). */
export const descendants = (ids: number[]) =>
  `SELECT [System.Id] FROM WorkItemLinks WHERE ([Source].[System.Id] IN (${ids.join(', ')})) AND ([System.Links.LinkType] = 'System.LinkTypes.Hierarchy-Forward') MODE (Recursive)`

/** The parents a list's filter picks, by id. */
export const parentsOf = (f: Filters) => (f.parent ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0)

/** The words of a search, without the signs WIQL's full-text search would read as its own. */
export const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []

/** `#123` or `123` typed in a search: the work item itself. */
export const itemId = (text: string) => {
  const found = /^#?(\d{1,9})$/.exec(text.trim())
  return found ? Number(found[1]) : undefined
}

/**
 * What a search matches: each word, or a word starting with it, in titles and descriptions. An id (`123`, `#123`) also
 * finds that work item, so every search takes a name or an id.
 */
export const says = (text: string) => {
  const id = itemId(text)
  const words = both(...wordsOf(text).map((w) => either(`[System.Title] CONTAINS WORDS ${value(`${w}*`)}`, `[System.Description] CONTAINS WORDS ${value(`${w}*`)}`)))
  return id ? either(`[System.Id] = ${id}`, words) : words
}
