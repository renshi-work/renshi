import * as drizzle from 'drizzle-orm'
import * as sqliteCore from 'drizzle-orm/sqlite-core'
import { generateDrizzleJson, generateMigration, type MissingHintsError } from 'drizzle-kit/payload/sqlite'
import { errorMessage } from '../../../../shared/core/errors'
import { closeAsar, refuseDatabasesAndSockets } from './guards'
import type { FromSchemaHost, SchemaInput, SchemaOutput, ToSchemaHost } from './remote'

/**
 * Drizzle Kit on an app's schema.ts (migrations.ts `nextMigration`), in a one-shot child of its own (process.ts
 * `runSchema`), confined, with no database nor socket: schema.ts is the app's code, and Drizzle Kit calls
 * `process.exit` on a schema it refuses, which ends this child only. Built by electron.vite.config.ts into
 * `out/main/app-schema-host.cjs` with Drizzle Kit in it, apart from the server host (`host-entry.ts`), which would
 * otherwise load Drizzle Kit on every start.
 */

type Snapshot = Parameters<typeof generateMigration>[0]

const send = (message: FromSchemaHost) => process.send?.(message)

async function run({ code, previous, hints }: SchemaInput): Promise<SchemaOutput> {
  if (!process.permission) throw new Error("Renshi did not run this app's schema.ts: Node's permission model is off.")
  // What the permission model leaves open (guards.ts): schema.ts needs no database, socket nor .asar archive.
  refuseDatabasesAndSockets("an app's schema.ts")
  closeAsar()
  const modules: Record<string, unknown> = { 'drizzle-orm': drizzle, 'drizzle-orm/sqlite-core': sqliteCore }
  const require = (id: string) => {
    if (id in modules) return modules[id]
    throw new Error(`schema.ts may only import drizzle-orm and drizzle-orm/sqlite-core, not "${id}".`)
  }
  const module = { exports: {} as Record<string, unknown> }
  new Function('module', 'exports', 'require', code)(module, module.exports, require)
  const snapshot = await generateDrizzleJson(module.exports, previous?.id)
  try {
    const statements = await generateMigration((previous ?? { ...snapshot, ddl: [] }) as Snapshot, snapshot, { hints })
    return { statements, snapshot }
  } catch (err) {
    const missing = (err as Partial<MissingHintsError>).missingHints
    if (missing) return { missing }
    throw err
  }
}

if (process.send) {
  process.once('message', (message: ToSchemaHost) => {
    if (message.type !== 'schema') return
    run(message.input).then(
      (output) => send({ type: 'schema-done', output }),
      (err: unknown) => send({ type: 'schema-done', output: { error: errorMessage(err) } })
    )
  })
  process.on('disconnect', () => process.exit(0))
  send({ type: 'ready', confined: !!process.permission })
}
