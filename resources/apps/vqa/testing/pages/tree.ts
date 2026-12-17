/**
 * The nested list of Test cases and of a batch, without a screen: folders, files, `describe` groups and tests, as deep as
 * the project goes; what a search and the filters keep; what is folded. Pure, for 1,000 tests: the pages draw only the rows
 * on screen (`rowsOf`).
 */
import type { Mark, TestCase } from '../types'
import { sharedFolder } from '../words'

/** What the tree needs of a test: a case of the list, or a result of a batch. */
export type Leaf = Pick<TestCase, 'id' | 'title' | 'describes' | 'file'> & Partial<Pick<TestCase, 'tags' | 'skipped' | 'line'>>

export interface TreeNode<T extends Leaf = Leaf> {
  /** Stays the same while the tests do: `d:` a folder, `f:` a file, `g:` a group, `t:` a test. */
  key: string
  kind: 'folder' | 'file' | 'group' | 'test'
  /** A level with a single level under it is shown as one: `login / login.spec.ts`. The last part is its own name. */
  label: string[]
  depth: number
  /** Only for a test. */
  test?: T
  children: TreeNode<T>[]
  /** The tests under it (itself for a test), in the order of the code. */
  ids: string[]
  /** For a folder or a file: its path from the session's folder, for Show in Files. */
  path?: string
}

const SEP = '\u0001'

/** The tree of these tests, the folder they all share left out ("tests"). */
export function treeOf<T extends Leaf>(tests: T[], every: Leaf[] = tests): TreeNode<T>[] {
  const root = sharedFolder(every.length ? every : tests)
  const top: TreeNode<T> = { key: '', kind: 'folder', label: [], depth: -1, children: [], ids: [] }
  const index = new Map<string, TreeNode<T>>()
  const child = (parent: TreeNode<T>, key: string, kind: TreeNode['kind'], name: string, path?: string) => {
    let node = index.get(key)
    if (!node) {
      node = { key, kind, label: [name], depth: parent.depth + 1, children: [], ids: [], ...(path !== undefined && { path }) }
      index.set(key, node)
      parent.children.push(node)
    }
    return node
  }
  for (const test of tests) {
    const parts = test.file.split('/')
    const file = parts.pop()!
    let at = top
    at.ids.push(test.id)
    for (let i = root.length; i < parts.length; i++) {
      const path = parts.slice(0, i + 1).join('/')
      at = child(at, `d:${path}`, 'folder', parts[i], path)
      at.ids.push(test.id)
    }
    at = child(at, `f:${test.file}`, 'file', file, test.file)
    at.ids.push(test.id)
    test.describes.forEach((name, i) => {
      at = child(at, `g:${[test.file, ...test.describes.slice(0, i + 1)].join(SEP)}`, 'group', name)
      at.ids.push(test.id)
    })
    at.children.push({ key: `t:${test.id}`, kind: 'test', label: [test.title], depth: at.depth + 1, test, children: [], ids: [test.id] })
  }
  return top.children.map((node) => squeezed(node, 0))
}

/** A level with one level under it becomes one row, and the depths follow. */
function squeezed<T extends Leaf>(node: TreeNode<T>, depth: number): TreeNode<T> {
  let now = node
  let label = node.label
  while (now.kind !== 'test' && now.children.length === 1 && now.children[0].kind !== 'test') {
    now = now.children[0]
    label = [...label, ...now.label]
  }
  return { ...now, label, depth, children: now.children.map((c) => squeezed(c, depth + 1)) }
}

/** Every node, depth first. */
export function* walk<T extends Leaf>(nodes: TreeNode<T>[]): Generator<TreeNode<T>> {
  for (const node of nodes) {
    yield node
    yield* walk(node.children)
  }
}

// ---- folding ----

/** From this many tests, levels start folded, but where something failed or runs. */
export const FOLD_FROM = 50

/** Whether a level starts folded: in a long list, unless something under it failed or runs. */
export function foldedAtFirst(node: TreeNode, total: number, marks: Record<string, Pick<Mark, 'verdict'> | undefined>): boolean {
  if (node.kind === 'test' || total < FOLD_FROM) return false
  return !node.ids.some((id) => ['failed', 'running'].includes(marks[id]?.verdict ?? ''))
}

/** A row on screen. */
export interface Row<T extends Leaf = Leaf> {
  node: TreeNode<T>
  folded: boolean
}

/** The rows a person sees: what is under a folded level is left out. `fold` holds what the person changed, by key. */
export function rowsOf<T extends Leaf>(nodes: TreeNode<T>[], fold: Record<string, boolean>, startsFolded: (node: TreeNode<T>) => boolean): Row<T>[] {
  const rows: Row<T>[] = []
  const add = (list: TreeNode<T>[]) => {
    for (const node of list) {
      const folded = node.kind !== 'test' && (fold[node.key] ?? startsFolded(node))
      rows.push({ node, folded })
      if (!folded) add(node.children)
    }
  }
  add(nodes)
  return rows
}

/** "Fold everything": every level folded. */
export const foldAll = (nodes: TreeNode[]): Record<string, boolean> => Object.fromEntries([...walk(nodes)].filter((n) => n.kind !== 'test').map((n) => [n.key, true]))

// ---- search and filters ----

/** What + Filter offers. Values add up within a filter, filters narrow. */
export interface Filters {
  result: ResultValue[]
  folder: string[]
  tag: string[]
}
export const NO_FILTERS: Filters = { result: [], folder: [], tag: [] }
export type FilterName = keyof Filters

/** A test's result as the filter and the signs know it. */
export type ResultValue = 'failed' | 'flaky' | 'passed' | 'before' | 'skipped' | 'not-run'
export const RESULT_VALUES: { value: ResultValue; label: string }[] = [
  { value: 'failed', label: 'Failed' },
  { value: 'flaky', label: 'Passed on a second try' },
  { value: 'passed', label: 'Passed' },
  { value: 'before', label: 'Passed before a change' },
  { value: 'skipped', label: 'Skipped' },
  { value: 'not-run', label: 'Not run' }
]

/** The result a test shows now: its mark, else skipped when the code says so, else not run. */
export function resultOf(test: Pick<Leaf, 'skipped'>, mark?: Pick<Mark, 'verdict' | 'before'>): ResultValue {
  switch (mark?.verdict) {
    case 'passed':
      return mark.before ? 'before' : 'passed'
    case 'flaky':
      return mark.before ? 'before' : 'flaky'
    case 'failed':
      return 'failed'
    case 'skipped':
      return 'skipped'
    default:
      return test.skipped ? 'skipped' : 'not-run'
  }
}

const folderOf = (test: Leaf, root: string[]) => test.file.split('/').slice(root.length, -1)

/** The words of a search, each to be found in a test's groups and title, its file or its tags. */
export function matches(test: Leaf, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const haystack = [...test.describes, test.title, test.file, ...(test.tags ?? []).map((t) => `@${t}`)].join(' ').toLowerCase()
  return words.every((w) => haystack.includes(w))
}

/** The tests a search and the filters keep, in their order. */
export function kept<T extends Leaf>(tests: T[], query: string, filters: Filters, marks: Record<string, Mark | undefined>): T[] {
  const root = sharedFolder(tests)
  return tests.filter((t) => {
    if (!matches(t, query)) return false
    if (filters.result.length && !filters.result.includes(resultOf(t, marks[t.id]))) return false
    if (filters.folder.length) {
      const folder = folderOf(t, root).join('/')
      if (!filters.folder.some((f) => folder === f || folder.startsWith(`${f}/`))) return false
    }
    if (filters.tag.length && !filters.tag.some((tag) => (t.tags ?? []).includes(tag))) return false
    return true
  })
}

/** A filter's values, each with how many tests have it: the folders with their path ("checkout / payment"), the tags. */
export function filterValues(filter: FilterName, tests: Leaf[], marks: Record<string, Mark | undefined>): { value: string; label: string; count: number }[] {
  if (filter === 'result') {
    const counts = new Map<string, number>()
    for (const t of tests) counts.set(resultOf(t, marks[t.id]), (counts.get(resultOf(t, marks[t.id])) ?? 0) + 1)
    return RESULT_VALUES.map(({ value, label }) => ({ value, label, count: counts.get(value) ?? 0 }))
  }
  const counts = new Map<string, number>()
  if (filter === 'folder') {
    const root = sharedFolder(tests)
    for (const t of tests) {
      const parts = folderOf(t, root)
      for (let i = 1; i <= parts.length; i++) counts.set(parts.slice(0, i).join('/'), (counts.get(parts.slice(0, i).join('/')) ?? 0) + 1)
    }
    return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([value, count]) => ({ value, label: value.split('/').join(' / '), count }))
  }
  for (const t of tests) for (const tag of t.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([value, count]) => ({ value, label: `@${value}`, count }))
}

/** A filter's chip: "Tag @discount +1". */
export function chipValue(filter: FilterName, values: string[]): string {
  const first = filter === 'result' ? (RESULT_VALUES.find((r) => r.value === values[0])?.label ?? values[0]) : filter === 'tag' ? `@${values[0]}` : values[0].split('/').join(' / ')
  return values.length > 1 ? `${first} +${values.length - 1}` : first
}

export const FILTER_LABELS: Record<FilterName, string> = { result: 'Result', folder: 'Folder', tag: 'Tag' }

/** What a batch started from one filter alone is called: "Tag @discount". Else the batch names itself from its tests. */
export function filterName(query: string, filters: Filters): string | undefined {
  const used = (Object.keys(filters) as FilterName[]).filter((f) => filters[f].length)
  if (query.trim() || used.length !== 1 || filters[used[0]].length !== 1) return undefined
  return `${FILTER_LABELS[used[0]]} ${chipValue(used[0], filters[used[0]])}`
}

/** Ticks of a level: all ticked, some, or none. */
export function tickState(ids: string[], ticked: ReadonlySet<string>): boolean | 'indeterminate' {
  let some = 0
  for (const id of ids) if (ticked.has(id)) some++
  return some === 0 ? false : some === ids.length ? true : 'indeterminate'
}
