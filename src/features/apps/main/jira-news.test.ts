import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import type { Client } from '../../../../resources/apps/vqa/jira/client'
import { newsCheck } from '../../../../resources/apps/vqa/jira/news'
import type { Tickets } from '../../../../resources/apps/vqa/jira/tickets'
import { JiraError } from '../../../../resources/apps/vqa/jira/types'

// The included Jira app's background check runs in vQA's main process: a rejection it leaves behind is a crash report.

const JIRA = join(__dirname, '../../../../resources/apps/vqa/jira')

function database() {
  const client = new DatabaseSync(':memory:')
  for (const dir of readdirSync(join(JIRA, 'drizzle'))) {
    for (const sql of readFileSync(join(JIRA, 'drizzle', dir, 'migration.sql'), 'utf8').split('--> statement-breakpoint')) client.exec(sql)
  }
  // Checked before: the questions about changes are asked.
  client.prepare('INSERT INTO memory (name, value) VALUES (?, ?)').run('news', JSON.stringify({ who: 'https://x.atlassian.net me', since: 0, checked: Date.now() - 60_000, views: {} }))
  return drizzle({ client })
}

function offline() {
  const client = { get: async () => ({}), me: async () => ({ id: 'me', name: 'Me' }) } as unknown as Client
  const read = {
    site: async () => 'https://x.atlassian.net',
    fields: async () => ({ points: [] }),
    allIssues: async () => {
      throw new JiraError('offline', 'Could not reach Jira')
    },
    viewJql: async () => undefined,
    each: async () => []
  } as unknown as Tickets
  return { client, read }
}

describe('Jira news check', () => {
  const unhandled: unknown[] = []
  const listen = (err: unknown) => unhandled.push(err)

  afterEach(() => {
    process.off('unhandledRejection', listen)
    unhandled.length = 0
  })

  it('fails once, with nothing left unhandled, when Jira cannot be reached', async () => {
    process.on('unhandledRejection', listen)
    const { client, read } = offline()
    const check = newsCheck(database(), client, read)

    await expect(check([], [])).rejects.toThrow('Could not reach Jira')
    await new Promise((done) => setImmediate(done))
    await new Promise((done) => setTimeout(done, 10))

    expect(unhandled).toEqual([])
  })
})
