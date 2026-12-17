import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import type { SessionCommand } from '@renshi/app-sdk/server'
import type { TestCase } from './types'

/** The project's own Playwright: where it is, its version, and the commands Testing has Renshi run with it. */
export interface Installed {
  /** Its program, run with `node`: no `.cmd` shim, so no quoting and no short line limit on Windows. */
  cli: string
  version: string
}

/** Found from the config's folder up, as Node finds a package. */
export function installedPlaywright(folder: string, config: string): Installed | undefined {
  let dir = dirname(resolve(folder, config))
  for (;;) {
    for (const name of [join('@playwright', 'test'), 'playwright']) {
      const home = join(dir, 'node_modules', name)
      try {
        const { version } = JSON.parse(readFileSync(join(home, 'package.json'), 'utf8')) as { version: string }
        const cli = join(home, 'cli.js')
        if (existsSync(cli)) return { cli, version }
      } catch {
        /* not in this folder */
      }
    }
    const parent = dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

/** `version` is `major.minor` or later. */
export function atLeast(version: string, major: number, minor: number): boolean {
  const [a = 0, b = 0] = version.split('.').map(Number)
  return a > major || (a === major && b >= minor)
}

/** The same for listing and running, so both see the same tests. */
const ENV = { CI: '1', FORCE_COLOR: '0', PLAYWRIGHT_HTML_OPEN: 'never' }

export function listCommand(p: Installed, o: { config: string; reporter: string; out: string; log: string; environment?: string; filter?: string }): SessionCommand {
  return {
    command: 'node',
    args: [p.cli, 'test', '--list', `--config=${o.config}`, `--reporter=${o.reporter}`, ...(o.filter ? [o.filter] : [])],
    env: { ...ENV, RENSHI_TESTING_LIST: o.out },
    environment: o.environment,
    log: o.log,
    title: 'List the tests'
  }
}

export function runCommand(p: Installed, o: { config: string; reporter: string; dir: string; filters: string[]; environment?: string; title: string; key: string; traceReader?: string }): SessionCommand {
  return {
    command: 'node',
    args: [p.cli, 'test', `--config=${o.config}`, `--reporter=list,${o.reporter}`, `--output=${join(o.dir, 'output')}`, '--trace=retain-on-failure', ...o.filters],
    env: { ...ENV, RENSHI_TESTING_DIR: o.dir, ...(o.traceReader && { RENSHI_TESTING_TRACES: JSON.stringify([o.traceReader, p.cli, p.version]) }) },
    environment: o.environment,
    log: join(o.dir, 'output.log'),
    key: o.key,
    title: o.title
  }
}

/** Playwright's trace viewer on a kept trace: it stays open until the person closes it. */
export function showTraceCommand(p: Installed, trace: string): SessionCommand {
  return { command: 'node', args: [p.cli, 'show-trace', trace], detached: true, title: 'Open the trace' }
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
/** A file as Playwright's filters have it; on Windows either slash matches a separator. */
const pattern = (folder: string, file: string, separator: string) =>
  [folder, ...file.split('/')].join(separator).split(separator === '\\' ? '\\' : /(?!)/).map(escapeRegex).join('[\\\\/]')

/** Every file but these. One that cannot be read keeps Playwright from listing or running any test. */
export const filterWithout = (folder: string, files: string[], separator: string = sep) => `^(?!(?:${files.map((f) => pattern(folder, f, separator)).join('|')})$)`

/**
 * The filters that run exactly `picked`: a whole file when all its tests are picked, else one line each. None when every
 * test is picked, but what leaves out the files that cannot be read (`broken`).
 */
export function filtersFor(folder: string, picked: TestCase[], every: TestCase[], broken: string[], separator: string = sep): string[] {
  if (picked.length === every.length) return broken.length ? [filterWithout(folder, broken, separator)] : []
  const byFile = (tests: TestCase[]) => {
    const files = new Map<string, TestCase[]>()
    for (const test of tests) files.set(test.file, [...(files.get(test.file) ?? []), test])
    return files
  }
  const all = byFile(every)
  return [...byFile(picked)].flatMap(([file, tests]) => {
    const filter = `^${pattern(folder, file, separator)}$`
    return tests.length === all.get(file)?.length ? [filter] : [...new Set(tests.map((t) => `${filter}:${t.line}`))]
  })
}

/** What a person types in a terminal for the same tests. */
export function shownCommand(config: string, picked: TestCase[], every: TestCase[]): string {
  const files = new Map<string, number>()
  for (const t of every) files.set(t.file, (files.get(t.file) ?? 0) + 1)
  const whole = (file: string) => picked.filter((t) => t.file === file).length === files.get(file)
  const places = picked.length === every.length ? [] : [...new Set(picked.map((t) => (whole(t.file) ? t.file : `${t.file}:${t.line}`)))]
  const quote = (word: string) => (/^[\w./:@-]+$/.test(word) ? word : `"${word}"`)
  return ['npx playwright test', ...places.map(quote), '--config', quote(config)].join(' ')
}
