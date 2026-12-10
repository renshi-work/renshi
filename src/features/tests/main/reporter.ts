import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TestAttemptStatus, TestRunResult } from '../shared'

/**
 * Our reporter, loaded by Playwright from a file. It appends one JSON line per event to
 * $RENSHI_TEST_EVENTS (a file, not stdout, for the same reason as the listing). Plain CommonJS
 * without imports, so it loads with any Playwright version from 1.45.
 */
export const REPORTER = `const fs = require('fs')
const out = process.env.RENSHI_TEST_EVENTS
const write = (event) => { try { fs.appendFileSync(out, JSON.stringify(event) + '\\n') } catch {} }
const text = (v) => (v == null ? '' : String(v))
function describes(test) {
  const titles = []
  for (let s = test.parent; s && s.type === 'describe'; s = s.parent) titles.unshift(s.title)
  return titles
}
function ref(test) {
  const project = test.parent && typeof test.parent.project === 'function' ? test.parent.project() : undefined
  return { file: test.location.file, line: test.location.line, describes: describes(test), title: test.title, project: (project && project.name) || '' }
}
const error = (e) => ({ message: [text(e.message || e.value), text(e.snippet)].filter(Boolean).join('\\n\\n'), location: e.location })
class OcReporter {
  printsToStdio() { return false }
  onBegin(config, suite) { write({ type: 'begin', tests: suite.allTests().map(ref) }) }
  onTestBegin(test, result) { write({ type: 'test-begin', ...ref(test), retry: result.retry }) }
  onTestEnd(test, result) {
    write({
      type: 'test-end', ...ref(test), retry: result.retry, status: result.status, outcome: test.outcome(), duration: result.duration,
      errors: result.errors.map(error),
      attachments: result.attachments.filter((a) => a.path).map((a) => ({ name: a.name, contentType: a.contentType, path: a.path }))
    })
  }
  onError(e) { write({ type: 'error', ...error(e) }) }
  onEnd(result) { write({ type: 'end', status: result.status }) }
}
module.exports = OcReporter
`

/** A test as the reporter names it: absolute file, title path, Playwright project. */
export interface TestRef {
  file: string
  line: number
  describes: string[]
  title: string
  project: string
}

/** One line the reporter writes. */
export type ReporterEvent =
  | { type: 'begin'; tests: TestRef[] }
  | ({ type: 'test-begin'; retry: number } & TestRef)
  | ({
      type: 'test-end'
      retry: number
      status: TestAttemptStatus
      outcome: TestRunResult['outcome']
      duration: number
      errors: { message: string; location?: { file: string; line: number; column: number } }[]
      attachments: { name: string; contentType: string; path: string }[]
    } & TestRef)
  | { type: 'error'; message: string }
  | { type: 'end'; status: 'passed' | 'failed' | 'timedout' | 'interrupted' }

/** Writes our reporter where Playwright can load it, when it is not there yet or changed; returns its path. */
export function reporterPath(dir: string): string {
  const path = join(dir, 'renshi-reporter.cjs')
  let current = ''
  try {
    current = readFileSync(path, 'utf8')
  } catch {
    /* first use */
  }
  if (current !== REPORTER) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(path, REPORTER)
  }
  return path
}
