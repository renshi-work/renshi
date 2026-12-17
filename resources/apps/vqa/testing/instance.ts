import type { AppSession } from '@renshi/app-sdk/server'
import { dataDir, dir, setting, sqlite } from '@renshi/server'
import { drizzle } from 'drizzle-orm/node-sqlite'
import type { Host } from './host'
import { createTesting, type Testing } from './testing'

/**
 * The one Testing of the app's process, which server.ts and the tools of `mcp/tests.ts` share (both are bundled into one
 * program): a batch the agent started is the one the page shows.
 */
let made: Testing | undefined

const host: Host = {
  db: drizzle({ client: sqlite }),
  dir,
  dataDir,
  chosenConfig: (project) => {
    const value = setting('config', project)
    return typeof value === 'string' && value ? value : undefined
  },
  // The batches Renshi kept from before Testing was an app (plan, "What was saved before"): read, never copied.
  oldBatches: (session: AppSession, output?: number) => session.oldTestBatches(output)
}

export const testing = (): Testing => (made ??= createTesting(host))
