import { createHash } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { FILES_FOLDERS } from '../../../shared/core/legacy-names'
import type { ProjectTests, TestCase, TestCatalog } from '../shared'

/**
 * Finding Playwright in a project and reading what `playwright test --list --reporter=json` lists. Tests are never
 * parsed here: Playwright itself lists them, so what the app shows is exactly what Playwright would run.
 */

const CONFIG_NAMES = ['ts', 'js', 'mjs', 'cjs', 'mts', 'cts'].map((ext) => `playwright.config.${ext}`)
const SKIPPED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  'vendor',
  ...FILES_FOLDERS,
  '.context',
  '.playwright-mcp',
  'coverage',
  'target',
  '__pycache__',
  'Pods',
  'bower_components'
])
/** A Python virtual environment (whatever its name: `venv`, `env`…) holds this file: its packages are not looked in. */
const VENV_MARKER = 'pyvenv.cfg'
/** How many folders down a config is looked for (`envs/dev/app/tests/e2e/playwright.config.ts` is 5). */
const MAX_DEPTH = 6
/** How many folders one look reads at most (it runs at every turn's end): a huge tree is only partly searched. */
export const MAX_FOLDERS = 3000

/**
 * Finds Playwright config files in a folder (a project's, a session's), shallowest first. Folders are read level by
 * level, so when `maxFolders` runs out it is the deepest that go unread, never a shallow config beside a big folder.
 */
export async function detectTests(projectPath: string, maxFolders = MAX_FOLDERS): Promise<ProjectTests | undefined> {
  const configs: string[] = []
  let level = [projectPath]
  let visited = 0
  for (let depth = 0; level.length && depth <= MAX_DEPTH; depth++) {
    const next: string[] = []
    for (const dir of level) {
      if (visited++ >= maxFolders) break
      let entries
      try {
        entries = await readdir(dir, { withFileTypes: true })
      } catch {
        continue
      }
      if (entries.some((e) => e.isFile() && e.name === VENV_MARKER)) continue
      for (const e of entries) if (e.isFile() && CONFIG_NAMES.includes(e.name)) configs.push(relative(projectPath, join(dir, e.name)))
      for (const e of entries) {
        if (e.isDirectory() && !SKIPPED_DIRS.has(e.name) && !e.name.startsWith('.')) next.push(join(dir, e.name))
      }
    }
    level = next.sort()
  }
  if (!configs.length) return undefined
  configs.sort((a, b) => a.split(sep).length - b.split(sep).length || a.localeCompare(b))
  return { framework: 'playwright', configs }
}

/** The config a project's sessions use: the one chosen in settings when it still exists, else the shallowest. */
export function pickConfig(tests: ProjectTests | undefined, chosen: string | undefined): string | undefined {
  if (chosen && tests?.configs.includes(chosen)) return chosen
  return tests?.configs[0]
}

// eslint-disable-next-line no-control-regex -- terminal color codes start with ESC
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g
export const stripAnsi = (text: string) => text.replace(ANSI, '')

/** Stable id of a test case: its file and title path, never its line. */
export function testCaseId(file: string, describes: string[], title: string): string {
  return createHash('sha256')
    .update(JSON.stringify([file.split(sep).join('/'), ...describes, title]))
    .digest('hex')
    .slice(0, 24)
}

interface JsonSpec {
  title: string
  file: string
  line: number
  column: number
  tags?: string[]
  tests: { projectName?: string; expectedStatus?: string }[]
}
interface JsonSuite {
  title: string
  file: string
  specs?: JsonSpec[]
  suites?: JsonSuite[]
}
/** What Playwright's JSON reporter writes for `--list` (only what we read). */
export interface JsonReport {
  config?: { rootDir?: string; projects?: { name?: string }[] }
  suites?: JsonSuite[]
  errors?: { message?: string; stack?: string }[]
}

/**
 * The catalog of a `--list` report: one case per `test()` (its Playwright projects collapsed), paths relative to `cwd`,
 * sorted by file and position.
 */
export function catalogOf(report: JsonReport, cwd: string, config: string, listedAt = Date.now()): TestCatalog {
  const rootDir = report.config?.rootDir ?? dirname(resolve(cwd, config))
  const rel = (file: string) => relative(cwd, isAbsolute(file) ? file : join(rootDir, file))
  const tests = new Map<string, TestCase>()
  const visit = (suite: JsonSuite, describes: string[]) => {
    for (const spec of suite.specs ?? []) {
      const file = rel(spec.file)
      const id = testCaseId(file, describes, spec.title)
      const projects = [...new Set(spec.tests.map((t) => t.projectName ?? '').filter(Boolean))]
      const skipped = spec.tests.length > 0 && spec.tests.every((t) => t.expectedStatus === 'skipped')
      const existing = tests.get(id)
      if (existing) {
        existing.projects = [...new Set([...existing.projects, ...projects])]
        existing.skipped = existing.skipped && skipped
        continue
      }
      tests.set(id, {
        id,
        title: spec.title,
        describes,
        file,
        line: spec.line,
        column: spec.column,
        tags: (spec.tags ?? []).map((t) => t.replace(/^@/, '')),
        projects,
        skipped: skipped || undefined
      })
    }
    for (const child of suite.suites ?? []) visit(child, [...describes, child.title])
  }
  // Top-level suites are files: their title is the path, not a describe.
  for (const file of report.suites ?? []) visit(file, [])
  const projects = [...new Set((report.config?.projects ?? []).map((p) => p.name ?? '').filter(Boolean))]
  const errors = (report.errors ?? []).map((e) => stripAnsi(e.message || e.stack || 'Unknown error').trim())
  const sorted = [...tests.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column)
  return { config, tests: sorted, projects, listedAt, errors }
}

const titlePath = (t: { describes: string[]; title: string }) => [...t.describes, t.title].join(' › ')

/** The test cases whose title path, file or tags hold every word of `query` (all of them without one). */
export function findTestCases(catalog: TestCatalog, query?: string): TestCase[] {
  const words = (query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return catalog.tests
  return catalog.tests.filter((t) => {
    const haystack = [titlePath(t), t.file, ...t.tags.map((tag) => `@${tag}`)].join(' ').toLowerCase()
    return words.every((w) => haystack.includes(w))
  })
}
