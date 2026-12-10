import type { Filters } from './types'

/** Jira's query language, written here only: nobody types or sees it. */

/** A value in quotes: whatever it holds, it stays a value. */
const value = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n\t]+/g, ' ')}"`

export const isIn = (field: string, values: (string | number)[]) => `${field} in (${values.map((v) => (typeof v === 'number' ? v : value(v))).join(', ')})`
export const isNotIn = (field: string, values: (string | number)[]) => isIn(field, values).replace(' in (', ' not in (')
export const both = (...clauses: (string | false | undefined)[]) => clauses.filter(Boolean).join(' AND ')
export const either = (...clauses: (string | false | undefined)[]) => {
  const some = clauses.filter(Boolean)
  return some.length > 1 ? `(${some.join(' OR ')})` : some.join('')
}

/** Jira refuses a query that restricts nothing. */
export const EVERYTHING = 'created >= "2000-01-01"'

/** A filter's values, the special ones ('me', 'none'…) by what Jira calls them. */
function facet(field: string, values: string[] | undefined, special: Record<string, string> = {}, plain: (v: string) => string | number = String) {
  if (!values?.length) return undefined
  const named = values.filter((v) => !(v in special)).map(plain)
  return either(...values.map((v) => special[v]), named.length > 0 && isIn(field, named))
}

const person = (field: string, values?: string[]) => facet(field, values, { me: `${field} = currentUser()`, none: `${field} is EMPTY` })

/** A ticket left over from a sprint that ended still names it, and is in none. */
const NO_SPRINT = '(sprint is EMPTY OR (statusCategory != Done AND sprint not in openSprints() AND sprint not in futureSprints()))'

/** The filters of a list; the space and the sprint are left to what shows them when it decides them itself. */
export function filtered(f: Filters, without: ('space' | 'sprint')[] = []): string {
  return both(
    !without.includes('space') && facet('project', f.space),
    facet('status', f.status),
    facet('issuetype', f.type),
    person('assignee', f.assignee),
    person('reporter', f.reporter),
    !without.includes('sprint') && facet('sprint', f.sprint?.filter((s) => /^(active|none|\d+)$/.test(s)), { active: 'sprint in openSprints()', none: NO_SPRINT }, Number),
    facet('parent', f.epic),
    facet('labels', f.label)
  )
}

export const isKey = (text: string) => /^[a-z][a-z0-9_]*-\d+$/i.test(text.trim())

/** The words of a search, without the signs Jira's text search would read as its own. */
export const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []

/** Each word or a word starting with it, in titles, descriptions and comments. */
export const says = (text: string) => both(...wordsOf(text).map((w) => `text ~ ${value(w.length > 1 ? `${w}*` : w)}`))

/** The order a filter saved in Jira ends with. */
export const orderOf = (jql: string) => /\border\s+by\s+((?:"[^"]*"|[^"])+)$/i.exec(jql)?.[1].trim()
