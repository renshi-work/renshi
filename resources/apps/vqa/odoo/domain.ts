import { bucketRange, taskNumber } from './listing'
import type { DeadlineBucket, Facet, Filters, Query, State } from './types'

/** Odoo's search domains for the app's queries: what each view and filter means in Odoo's terms. */

export type Term = [string, string, unknown]
export type Domain = (Term | '|' | '&' | '!')[]

/** Odoo 17+'s state values. */
export const ODOO_STATE: Record<State, string> = {
  in_progress: '01_in_progress',
  changes_requested: '02_changes_requested',
  approved: '03_approved',
  waiting: '04_waiting_normal',
  done: '1_done',
  canceled: '1_canceled'
}
const FROM_ODOO = Object.fromEntries(Object.entries(ODOO_STATE).map(([k, v]) => [v, k])) as Record<string, State>
export const toState = (value: unknown): State => FROM_ODOO[String(value)] ?? 'in_progress'

export const OPEN: Term = ['state', 'not in', [ODOO_STATE.done, ODOO_STATE.canceled]]

/** Every one of `terms` (Odoo ANDs a domain's terms). */
export const all = (...terms: (Domain | Term | false | '' | null | undefined)[]): Domain => terms.flatMap((t) => (!t ? [] : isTerm(t) ? [t] : t))
const isTerm = (t: Domain | Term): t is Term => t.length === 3 && typeof t[0] === 'string' && !['|', '&', '!'].includes(t[0] as string)

/** At least one of `domains`. */
export function any(...domains: Domain[]): Domain {
  const kept = domains.filter((d) => d.length)
  if (!kept.length) return []
  return [...(Array(kept.length - 1).fill('|') as '|'[]), ...kept.flatMap((d) => [...(Array(expressions(d) - 1).fill('&') as '&'[]), ...d])]
}
/** How many expressions a domain's top level holds (Odoo ANDs them): each term is one, each `|` or `&` joins two. */
const expressions = (d: Domain) => d.filter((t) => typeof t !== 'string').length - d.filter((t) => t === '|' || t === '&').length

/** What the domain needs to know of the person and the Odoo. */
export interface Asker {
  uid: number
  /** The deadline is a date and time (fields_get says; it was on 17, 18 and 19 alike). */
  deadlineTime: boolean
}

/** A day boundary as Odoo compares it: a date, or a UTC date and time ('YYYY-MM-DD HH:MM:SS'). */
function odooDay(at: Date, time: boolean): string {
  if (!time) return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
  return at.toISOString().slice(0, 19).replace('T', ' ')
}

export function deadlineTerms(bucket: DeadlineBucket, time: boolean, now = new Date()): Domain {
  if (bucket === 'none') return [['date_deadline', '=', false]]
  const [from, until] = bucketRange(bucket, now)
  return all(['date_deadline', '!=', false], from && ['date_deadline', '>=', odooDay(from, time)], until && ['date_deadline', '<', odooDay(until, time)])
}

const ids = (values: string[]) => values.map(Number).filter((n) => Number.isInteger(n) && n > 0)

function facetTerms(facet: Facet, values: string[], who: Asker): Domain {
  switch (facet) {
    case 'project':
      return [['project_id', 'in', ids(values)]]
    case 'stage':
      return [['stage_id.name', 'in', values]]
    case 'state':
      return [['state', 'in', values.map((v) => ODOO_STATE[v as State]).filter(Boolean)]]
    case 'assignee': {
      const people = ids(values.map((v) => (v === 'me' ? String(who.uid) : v)))
      return any(people.length ? [['user_ids', 'in', people]] : [], values.includes('none') ? [['user_ids', '=', false]] : [])
    }
    case 'customer':
      return [['partner_id', 'child_of', ids(values)]]
    case 'tag':
      return [['tag_ids', 'in', ids(values)]]
    case 'milestone':
      return any(ids(values).length ? [['milestone_id', 'in', ids(values)]] : [], values.includes('none') ? [['milestone_id', '=', false]] : [])
    case 'deadline':
      return any(...values.map((v) => deadlineTerms(v as DeadlineBucket, who.deadlineTime)))
    case 'company':
      return [['company_id', 'in', ids(values)]]
  }
}

export function filterTerms(filters: Filters, who: Asker): Domain {
  return all(...(Object.keys(filters) as Facet[]).filter((f) => filters[f]?.length).map((f) => facetTerms(f, filters[f]!, who)))
}

/** Words in the title or the description; a number also finds the task of that number. */
export function textTerms(text: string): Domain {
  const words = text.trim()
  if (!words) return []
  const n = taskNumber(words)
  return any(...[[['name', 'ilike', words]] as Domain, [['description', 'ilike', words]] as Domain, ...(n ? [[['id', '=', n]] as Domain] : [])])
}

/**
 * What a view lists. `scope`: the projects picked on the settings page (none = all); a project filter replaces it, and
 * a task's number searched looks past it ("#4812" finds the task wherever it is). My tasks also keeps the user's tasks
 * of no project (Odoo's private tasks).
 */
export function queryDomain(q: Query, scope: number[], who: Asker): Domain {
  const anywhere = q.filters.project?.length || !scope.length || taskNumber(q.text) !== undefined
  const where = anywhere ? [] : q.base === 'mine' ? any([['project_id', 'in', scope]], [['project_id', '=', false]]) : ([['project_id', 'in', scope]] as Domain)
  const base: Domain = {
    mine: all(['user_ids', 'in', [who.uid]], OPEN),
    board: [['project_id', '!=', false] as Term],
    deadlines: all(['date_deadline', '!=', false], OPEN),
    all: []
  }[q.base]
  return all(base, where, filterTerms(q.filters, who), textTerms(q.text))
}
