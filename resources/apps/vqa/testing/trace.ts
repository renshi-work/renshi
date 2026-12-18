import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SessionCommand } from '@renshi/app-sdk/server'
import { atLeast, type Installed } from './playwright'
import type { BrowserFacts } from './types'

/**
 * What the trace of a failed try says: the errors of the browser's console, the requests that failed, and the page at the
 * end of each step. Read with the project's own `playwright trace` (from 1.59; its `--json` came with 1.66, so its tables are
 * read before that), by `programs/trace-reader.cjs`, run by Renshi: `node trace-reader.cjs <cli> <version> <batch folder> <n>`, and by our reporter
 * for a batch an agent started, whose reads must not ask anything. It writes `results/<n>/trace.json`.
 */

export interface TraceFacts extends BrowserFacts {
  /** The page at the end of a step, by its place in the try's own steps. */
  pictures: Record<string, string>
}

/** `playwright trace` exists. */
export const readsTraces = (version: string) => atLeast(version, 1, 59)

export function readTraceCommand(p: Installed, o: { reader: string; dir: string; n: number; key: string }): SessionCommand {
  return {
    command: 'node',
    args: [o.reader, p.cli, p.version, o.dir, String(o.n)],
    key: o.key,
    title: 'Read what the browser said'
  }
}

/** What was read of a try's trace, if it was. */
export function traceFacts(dir: string, n: number): TraceFacts | undefined {
  try {
    const facts = JSON.parse(readFileSync(join(dir, 'results', String(n), 'trace.json'), 'utf8')) as TraceFacts
    return { ...facts, console: facts.console.slice(0, 100), requests: facts.requests.slice(0, 100) }
  } catch {
    return undefined
  }
}
