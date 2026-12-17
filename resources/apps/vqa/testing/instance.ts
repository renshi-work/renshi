import type { AppSession } from '@renshi/app-sdk/server'
import { dataDir, dir, setting, sqlite } from '@renshi/server'
import { drizzle } from 'drizzle-orm/node-sqlite'
import type { Host } from './host'
import { createTesting, type Testing } from './testing'
import type { BatchRow } from './types'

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
  // Seam: the batches Renshi kept from before Testing was an app come from a read call core gives at the switch-over
  // (plan, "What was saved before"). Until then there are none, and new batches start at 1.
  oldBatches: async (_session: AppSession): Promise<BatchRow[]> => []
}

export const testing = (): Testing => (made ??= createTesting(host))
