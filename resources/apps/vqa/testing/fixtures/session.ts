import { execFileSync, spawn } from 'node:child_process'
import { createWriteStream, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import type { AppSession, JobEnd, SessionCommand } from '@renshi/app-sdk/server'
import { drizzle } from 'drizzle-orm/node-sqlite'
import type { Host } from '../host'

/** A session as Renshi gives one, for the tests: a real folder in git, real commands, and no Renshi. */
export interface FakeSession extends AppSession {
  environments: { id: string; name: string; session?: boolean }[]
  /** What each environment gives a command, as Renshi would. */
  values: Record<string, Record<string, string>>
  /** Every command asked for. */
  asked: SessionCommand[]
  /** Set to refuse the next command, as the person does. */
  deny?: boolean
  write(files: Record<string, string>): void
  dispose(): Promise<void>
}

export function fakeSession(files: Record<string, string>): FakeSession {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'testing-')))
  const folder = join(home, 'project')
  const filesDir = join(home, 'files')
  for (const dir of [folder, filesDir]) mkdirSync(dir, { recursive: true })
  const git = (args: string[], env: Record<string, string> = {}) => execFileSync('git', args, { cwd: folder, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  git(['init', '-q'])
  const jobs = new Set<{ stop: () => void; done: Promise<JobEnd> }>()
  let count = 0
  const session: FakeSession = {
    id: 'session-1',
    title: 'A session',
    project: folder,
    folder,
    filesDir,
    environments: [],
    values: {},
    asked: [],
    write(all) {
      for (const [name, text] of Object.entries(all)) {
        mkdirSync(dirname(join(folder, name)), { recursive: true })
        writeFileSync(join(folder, name), text)
      }
    },
    async run(command) {
      session.asked.push(command)
      if (session.deny) {
        session.deny = false
        throw Object.assign(new Error('The user declined to run this command.'), { code: 'denied' })
      }
      const id = `job-${++count}`
      const environment = command.environment ?? session.environments.find((e) => e.session)?.id ?? ''
      if (command.log) mkdirSync(dirname(command.log), { recursive: true })
      const log = command.log ? createWriteStream(command.log) : undefined
      const child = spawn(command.command === 'node' ? process.execPath : command.command, command.args ?? [], {
        cwd: folder,
        detached: true,
        env: { ...process.env, ...session.values[environment], ...command.env },
        stdio: ['ignore', 'pipe', 'pipe']
      })
      if (log) {
        child.stdout.pipe(log, { end: false })
        child.stderr.pipe(log, { end: false })
      }
      let stopped = false
      const kill = (signal: NodeJS.Signals) => {
        try {
          process.kill(-child.pid!, signal)
        } catch {
          /* it ended */
        }
      }
      const done = new Promise<JobEnd>((resolve) => {
        child.on('error', (error) => resolve({ code: null, error: error.message }))
        child.on('close', (code) => {
          const end = () => resolve({ code, ...(stopped && { stopped }) })
          if (log) log.end(end)
          else end()
        })
      })
      const job = {
        id,
        done,
        stop() {
          stopped = true
          kill('SIGINT')
          setTimeout(() => kill('SIGKILL'), 5000).unref()
        }
      }
      jobs.add(job)
      void done.then(() => jobs.delete(job))
      return job
    },
    async variables(environment) {
      const id = environment ?? session.environments.find((e) => e.session)?.id ?? ''
      return Object.entries(session.values[id] ?? {}).map(([name, value]) => ({ name, set: value !== '' }))
    },
    async mark() {
      const index = { GIT_INDEX_FILE: join(home, `index-${++count}`) }
      git(['add', '-A'], index)
      return git(['write-tree'], index)
    },
    // Renshi's built-in tests kept none here.
    oldTestBatches: async () => [],
    async changedSince(mark) {
      const now = await session.mark()
      const status = { A: 'added', M: 'modified', D: 'deleted' } as const
      const lines = git(['diff', '--no-renames', '--numstat', mark, now]).split('\n').filter(Boolean)
      const kinds = new Map(
        git(['diff', '--no-renames', '--name-status', mark, now])
          .split('\n')
          .filter(Boolean)
          .map((l) => [l.split('\t')[1], status[l[0] as keyof typeof status]])
      )
      return lines.map((l) => {
        const [added, removed, path] = l.split('\t')
        return { path, status: kinds.get(path) ?? 'modified', added: Number(added), removed: Number(removed) }
      })
    },
    async dispose() {
      for (const job of jobs) job.stop()
      await Promise.all([...jobs].map((j) => j.done))
      rmSync(home, { recursive: true, force: true, maxRetries: 3 })
    }
  }
  session.write({ '.gitignore': 'node_modules\n', ...files })
  return session
}

/** The app's database as Renshi makes it, in memory, with the app's own migrations. */
export function fakeHost(session: FakeSession, more: Partial<Host> = {}): Host {
  const sqlite = new DatabaseSync(':memory:')
  const migrations = fileURLToPath(new URL('../drizzle', import.meta.url))
  for (const name of readdirSync(migrations).sort()) {
    for (const statement of readFileSync(join(migrations, name, 'migration.sql'), 'utf8').split('--> statement-breakpoint')) sqlite.exec(statement)
  }
  return { db: drizzle({ client: sqlite }), dir: fileURLToPath(new URL('..', import.meta.url)), dataDir: join(dirname(session.folder), 'data'), chosenConfig: () => undefined, oldBatches: async () => [], ...more }
}
