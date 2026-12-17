import type { AppSession, OldTestBatch } from '@renshi/app-sdk/server'
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import type { Problem } from './types'

/** What the logic needs from around it: Renshi gives it in `server.ts`, the tests with a folder and real commands. */
export interface Host {
  db: NodeSQLiteDatabase
  /** The app's own folder: its `programs/`. */
  dir: string
  dataDir: string
  /** The config chosen behind the gear for a project. */
  chosenConfig(project: string): string | undefined
  /**
   * The batches of before Testing was an app, which Renshi keeps (`session.oldTestBatches`). New ones are numbered after
   * them. `output`: the number of the one whose output comes too.
   */
  oldBatches(session: AppSession, output?: number): Promise<OldTestBatch[]>
}

/** Why tests could not be listed or run; the message is for the person and the agent alike. */
export class CannotRun extends Error {
  constructor(readonly problem: Problem) {
    super([problem.headline, problem.line].filter(Boolean).join('. ').replace(/\.\. /, '. '))
    this.name = 'CannotRun'
  }
}

/** What an error of `session.run` means: refused by the person, or a program that could not start. */
export function runProblem(error: unknown): Problem {
  const message = error instanceof Error ? error.message : String(error)
  if ((error as { code?: string } | undefined)?.code === 'denied' || /\b(?:denied|declined|not allowed)\b/i.test(message)) {
    return { kind: 'denied', headline: 'You did not allow it', line: 'No test ran.', message }
  }
  return { kind: 'other', headline: 'The tests could not start', line: message, message }
}
