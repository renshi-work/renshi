import { createHash } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { RawError, RawListing } from './reporter'
import type { BrokenFile, TestCase } from './types'
import { firstLine, plain } from './words'

/**
 * The tests of a project, as its own Playwright lists them: they are never parsed here, so what is shown is what would
 * run. Files and ids are those Renshi gave them before Testing was an app.
 */

const CONFIG_NAMES = new Set(['ts', 'js', 'mjs', 'cjs', 'mts', 'cts'].map((ext) => `playwright.config.${ext}`))
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'vendor', 'coverage'])
const MAX_DEPTH = 4

/** The Playwright configs in a folder, the nearest to its root first; with `/`. */
export function findConfigs(folder: string): string[] {
  const configs: string[] = []
  const walk = (dir: string, depth: number) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) if (e.isFile() && CONFIG_NAMES.has(e.name)) configs.push(relative(folder, join(dir, e.name)).split(sep).join('/'))
    if (depth >= MAX_DEPTH) return
    for (const e of entries) if (e.isDirectory() && !SKIPPED_DIRS.has(e.name) && !e.name.startsWith('.')) walk(join(dir, e.name), depth + 1)
  }
  walk(folder, 0)
  return configs.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
}

/** The config chosen behind the gear while it exists, else the nearest to the root. */
export function pickConfig(configs: string[], chosen: string | undefined): string | undefined {
  const wanted = chosen?.split('\\').join('/')
  return wanted && configs.includes(wanted) ? wanted : configs[0]
}

/** A test's id: its file and titles, never its line. The reporter makes the same one. */
export const testCaseId = (file: string, describes: string[], title: string) =>
  createHash('sha256')
    .update(JSON.stringify([file.split('\\').join('/'), ...describes, title]))
    .digest('hex')
    .slice(0, 24)

/** What is kept of a listing. */
export interface Catalog {
  config: string
  listedAt: number
  version?: string
  /** Its config starts a web server: batches take turns. */
  servers: boolean
  /** Where its tests are, from the session's folder; '' for the folder itself. */
  testDirs: string[]
  tests: TestCase[]
  /** A short name of each test's code, to tell when it changed. */
  code: Record<string, string>
  broken: BrokenFile[]
}

/** One case per `test()`, its Playwright projects together, sorted by file and place. */
export function catalogOf(raw: RawListing, folder: string, config: string, listedAt = Date.now()): Catalog {
  const tests = new Map<string, TestCase & { column: number }>()
  const code: Record<string, string> = {}
  for (const t of raw.tests) {
    const seen = tests.get(t.id)
    if (t.code) code[t.id] = t.code
    if (seen) {
      if (t.project && !seen.projects.includes(t.project)) seen.projects.push(t.project)
      if (!t.skipped) delete seen.skipped
      continue
    }
    tests.set(t.id, {
      id: t.id,
      title: t.title,
      describes: t.describes,
      file: t.file,
      line: t.line,
      column: t.column,
      tags: [...new Set(t.tags.map((tag) => tag.replace(/^@/, '')))],
      projects: t.project ? [t.project] : [],
      ...(t.skipped && { skipped: true })
    })
  }
  const inFolder = (dir: string) => relative(folder, dir).split(sep).join('/')
  return {
    config,
    listedAt,
    version: raw.version,
    servers: raw.servers > 0,
    testDirs: [...new Set(raw.projects.map((p) => inFolder(p.testDir)))],
    tests: [...tests.values()]
      .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column)
      .map(({ column: _, ...test }) => test),
    code,
    broken: raw.errors.map((e) => brokenFile(e, folder)).filter((b): b is BrokenFile => !!b)
  }
}

/** The test file an error of the listing is about. `undefined` for one about no file ("No tests found"). */
export function brokenFile(error: RawError, folder: string): BrokenFile | undefined {
  const text = plain(`${error.message}\n${error.stack ?? ''}`)
  const root = folder.split(sep).join('/')
  const at = text
    .split(sep)
    .join('/')
    .split(`${root}/`)
    .slice(1)
    .map((rest) => /^([^\n:(]+\.[cm]?[jt]sx?)(?::(\d+)|[^\n]*?\((\d+):\d+\))?/.exec(rest))
    .find((m) => m && !m[1].includes('node_modules/'))
  const file = error.file ?? at?.[1]
  if (!file) return undefined
  const line = error.line ?? (at && at[1] === file ? Number(at[2] ?? at[3]) || undefined : undefined)
  // "SyntaxError: /…/a.spec.ts: Unexpected token (3:2)" → "Unexpected token".
  const message = firstLine(text)
    .replace(/^\S*\.[cm]?[jt]sx?: /, '')
    .replace(/ \(\d+:\d+\)$/, '')
  return { file, ...(line && { line }), message }
}

const titlePath = (t: { describes: string[]; title: string }) => [...t.describes, t.title].join(' › ')

/** The tests whose titles, file or tags hold every word of `query`; all of them without one. */
export function findTestCases(tests: TestCase[], query?: string): TestCase[] {
  const words = (query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  return tests.filter((t) => {
    const haystack = [titlePath(t), t.file, ...t.tags.map((tag) => `@${tag}`)].join(' ').toLowerCase()
    return words.every((w) => haystack.includes(w))
  })
}

/** Whether a changed file can change the list: the config, or a file beside the tests. */
export const touchesTests = (catalog: Pick<Catalog, 'config' | 'testDirs'>, path: string) =>
  path === catalog.config || catalog.testDirs.some((dir) => (dir === '' ? /(?:\.|\/)(?:spec|test)\.[cm]?[jt]sx?$/.test(path) : path.startsWith(`${dir}/`)))
