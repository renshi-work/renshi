import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { Catalog } from './catalog'
import type { BatchRow, BatchStatus, Counts, Problem, Verdict } from './types'

/** The batches of every session. What a try left (steps, output, pictures) is in the session's files, under `dir`. */
export const batches = sqliteTable(
  'batches',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id').notNull(),
    number: integer('number').notNull(),
    name: text('name').notNull(),
    status: text('status').$type<BatchStatus>().notNull(),
    environmentId: text('environment_id'),
    environmentName: text('environment_name'),
    startedBy: text('started_by').$type<BatchRow['startedBy']>().notNull(),
    createdAt: integer('created_at').notNull(),
    startedAt: integer('started_at'),
    finishedAt: integer('finished_at'),
    config: text('config').notNull(),
    command: text('command').notNull(),
    /** Its config starts the project's server: it waits for the others of its kind. */
    servers: integer('servers', { mode: 'boolean' }).notNull(),
    /** The number of the batch it waits for. */
    waitsFor: integer('waits_for'),
    counts: text('counts', { mode: 'json' }).$type<Counts>().notNull(),
    problem: text('problem', { mode: 'json' }).$type<Problem>(),
    /** The folder when it started (`session.mark`). */
    mark: text('mark'),
    /** Its tests opened a site on another computer. */
    elsewhere: integer('elsewhere', { mode: 'boolean' }).notNull(),
    /** Where its tests are: what counts as a change when the site is elsewhere. */
    testDirs: text('test_dirs', { mode: 'json' }).$type<string[]>().notNull(),
    dir: text('dir').notNull(),
    /** Renshi's id of the command, for `onJobsLost`. */
    jobId: text('job_id')
  },
  (t) => [index('batches_session').on(t.sessionId, t.number)]
)

/** One try of a test in one Playwright project. */
export interface TryRow {
  /** Its number in the batch: `results/<n>.json`. */
  n: number
  project: string
  retry: number
  verdict: Verdict
  durationMs?: number
  /** It failed and Playwright tries it again. */
  again?: boolean
  headline?: string
  group?: string
}

/** A test in a batch. */
export const results = sqliteTable(
  'results',
  {
    batchId: text('batch_id').notNull(),
    caseId: text('case_id').notNull(),
    /** Its place in the list. */
    position: integer('position').notNull(),
    title: text('title').notNull(),
    describes: text('describes', { mode: 'json' }).$type<string[]>().notNull(),
    file: text('file').notNull(),
    line: integer('line').notNull(),
    verdict: text('verdict').$type<Verdict>().notNull(),
    headline: text('headline'),
    only: text('only', { mode: 'json' }).$type<string[]>(),
    group: text('group_key'),
    durationMs: integer('duration_ms'),
    tries: text('tries', { mode: 'json' }).$type<TryRow[]>().notNull(),
    /** A short name of the test's code when it ran. */
    code: text('code')
  },
  (t) => [primaryKey({ columns: [t.batchId, t.caseId] }), index('results_case').on(t.caseId)]
)

/** The tests as last listed, one per session, environment and config. */
export const catalogs = sqliteTable(
  'catalogs',
  {
    sessionId: text('session_id').notNull(),
    environment: text('environment').notNull(),
    config: text('config').notNull(),
    listedAt: integer('listed_at').notNull(),
    /** The folder when they were listed. */
    mark: text('mark'),
    data: text('data', { mode: 'json' }).$type<Catalog>(),
    problem: text('problem', { mode: 'json' }).$type<Problem>()
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.environment, t.config] })]
)

/** What Testing keeps of a session. */
export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  /** The environment picked beside Run. */
  environment: text('environment'),
  /** The tests there were when it first listed them: the others are new. */
  known: text('known', { mode: 'json' }).$type<string[]>()
})
