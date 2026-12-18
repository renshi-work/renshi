import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { AppSession } from '@renshi/app-sdk/server'
import { and, eq } from 'drizzle-orm'
import { catalogOf, findConfigs, pickConfig, touchesTests, type Catalog } from './catalog'
import { CannotRun, runProblem, type Host } from './host'
import { filterWithout, installedPlaywright, listCommand, type Installed } from './playwright'
import { programPath } from './programs'
import type { RawListing } from './reporter'
import { catalogs, sessions } from './schema'
import type { BrokenFile, Problem } from './types'
import { plain, startProblem } from './words'

const read = (file: string) => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

/** The end of a command's output, without colours nor the places inside packages (Playwright's own, by the hundred). */
export const tailOf = (file: string, lines = 60) =>
  plain(read(file) ?? '')
    .trimEnd()
    .split('\n')
    .filter((line) => !/^\s+at .*(?:node_modules|node:)/.test(line))
    .slice(-lines)
    .join('\n')

/** The tests of each session, per environment and config: listed by Playwright when asked, then kept. */
export function listings(host: Host) {
  const { db, dataDir, chosenConfig } = host
  const running = new Map<string, Promise<Catalog>>()

  const configOf = (session: AppSession) => pickConfig(findConfigs(session.folder), chosenConfig(session.project))

  /** The environment batches run against: the one named while it exists, else the one picked beside Run, else the session's. */
  function environmentOf(session: AppSession, wanted?: string | null) {
    const all = session.environments
    const picked = db.select().from(sessions).where(eq(sessions.id, session.id)).get()?.environment
    return all.find((e) => e.id === wanted) ?? all.find((e) => e.id === picked) ?? all.find((e) => e.session) ?? all[0]
  }

  function pickEnvironment(session: AppSession, id: string) {
    db.insert(sessions).values({ id: session.id, environment: id }).onConflictDoUpdate({ target: sessions.id, set: { environment: id } }).run()
  }

  const where = (session: AppSession, environment: string | undefined, config: string) =>
    and(eq(catalogs.sessionId, session.id), eq(catalogs.environment, environment ?? ''), eq(catalogs.config, config))

  /** What was listed last, or why it could not be. */
  const kept = (session: AppSession, environment: string | undefined, config: string) => db.select().from(catalogs).where(where(session, environment, config)).get()

  /** Whether a test file or the config changed since the tests were listed. */
  async function stale(session: AppSession, row: NonNullable<ReturnType<typeof kept>>): Promise<boolean> {
    if (!row.mark) return false
    const changed = await session.changedSince(row.mark)
    if (!changed) return true
    return changed.some((c) => (row.data ? touchesTests(row.data, c.path) : true))
  }

  /** `environment` is only named to Renshi when it is not the session's own: another one is asked for. */
  const named = (session: AppSession, environment: string | undefined) => (session.environments.find((e) => e.id === environment)?.session ? undefined : environment)

  async function ask(session: AppSession, environment: string | undefined, config: string): Promise<Catalog> {
    const playwright = installedPlaywright(session.folder, config)
    if (!playwright) {
      throw new CannotRun({ kind: 'not-installed', headline: 'Playwright is not installed in this folder', line: 'Install the dependencies of the project, then try again.', file: config })
    }
    const folder = join(dataDir, 'listings')
    mkdirSync(folder, { recursive: true })
    const root = realpathSync(session.folder)
    const broken: BrokenFile[] = []
    // A file that cannot be read keeps Playwright from listing any test: asked again without it, the others come.
    for (let round = 0; ; round++) {
      const listing = await once(session, environment, config, playwright, folder, broken.length ? filterWithout(root, broken.map((b) => b.file)) : undefined)
      const catalog = catalogOf(listing, root, config)
      const found = catalog.broken.filter((b) => !broken.some((known) => known.file === b.file))
      broken.push(...found)
      if (catalog.tests.length) return { ...catalog, broken }
      if (!found.length || round === 3) {
        if (broken.length) return { ...catalog, broken }
        throw new CannotRun(startProblem(listing.errors.map((e) => e.message).join('\n\n') || 'No tests found', config))
      }
    }
  }

  /** One `playwright test --list`. */
  async function once(session: AppSession, environment: string | undefined, config: string, playwright: Installed, folder: string, filter?: string): Promise<RawListing> {
    const id = randomUUID()
    const [out, log] = [join(folder, `${id}.json`), join(folder, `${id}.log`)]
    try {
      const job = await session.run(listCommand(playwright, { config, reporter: programPath(host, 'reporter.cjs'), out, log, environment: named(session, environment), filter })).catch((error) => {
        throw new CannotRun(runProblem(error))
      })
      const end = await job.done
      const raw = read(out)
      if (!raw) throw new CannotRun(startProblem(tailOf(log) || end.error || `Playwright ended with code ${end.code} and said nothing`, config))
      return JSON.parse(raw) as RawListing
    } finally {
      rmSync(out, { force: true })
      rmSync(log, { force: true })
    }
  }

  function keep(session: AppSession, environment: string | undefined, config: string, mark: string | undefined, result: { data?: Catalog; problem?: Problem }) {
    const row = { listedAt: Date.now(), mark: mark ?? null, data: result.data ?? null, problem: result.problem ?? null }
    // A list that cannot be made now does not lose the last one: the tests stay on screen under the reason.
    const set = result.data ? row : { listedAt: row.listedAt, mark: row.mark, problem: row.problem }
    db.insert(catalogs).values({ sessionId: session.id, environment: environment ?? '', config, ...row }).onConflictDoUpdate({ target: [catalogs.sessionId, catalogs.environment, catalogs.config], set }).run()
    if (!result.data) return
    const known = result.data.tests.map((t) => t.id)
    const mine = db.select().from(sessions).where(eq(sessions.id, session.id)).get()
    if (!mine?.known) db.insert(sessions).values({ id: session.id, known }).onConflictDoUpdate({ target: sessions.id, set: { known } }).run()
  }

  /** Lists the tests now. Rejects with a `CannotRun` saying why they cannot be. */
  function list(session: AppSession, environment?: string, config = configOf(session)): Promise<Catalog> {
    if (!config) return Promise.reject(new CannotRun({ kind: 'no-config', headline: 'This project has no Playwright tests yet' }))
    const key = JSON.stringify([session.id, environment, config])
    const now = running.get(key)
    if (now) return now
    const work = (async () => {
      const mark = await session.mark().catch(() => undefined)
      try {
        const data = await ask(session, environment, config)
        keep(session, environment, config, mark, { data })
        return data
      } catch (error) {
        if (error instanceof CannotRun && error.problem.kind !== 'denied') keep(session, environment, config, mark, { problem: error.problem })
        throw error
      }
    })().finally(() => running.delete(key))
    running.set(key, work)
    return work
  }

  /** The tests as they are now: the kept list while nothing it depends on changed, else a new one. */
  async function current(session: AppSession, environment?: string, config = configOf(session)): Promise<Catalog> {
    const row = config ? kept(session, environment, config) : undefined
    return row?.data && !row.problem && !(await stale(session, row)) ? row.data : list(session, environment, config)
  }

  const listing = (session: AppSession, environment: string | undefined, config: string) => running.has(JSON.stringify([session.id, environment, config]))

  function forget(sessionId: string) {
    db.delete(catalogs).where(eq(catalogs.sessionId, sessionId)).run()
    db.delete(sessions).where(eq(sessions.id, sessionId)).run()
  }

  return { forget, configOf, environmentOf, pickEnvironment, named, kept, stale, list, current, listing }
}
export type Listings = ReturnType<typeof listings>
