import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import type { AppAccountInfo } from '@renshi/app-sdk'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'
import { FakeMailServer, registry } from './fake-imap'

/**
 * What Renshi gives Mail's server.ts (`@renshi/server`), in the tests: its database in memory with Mail's migrations,
 * the installation's accounts, and a fake mail server per account behind `mailConnection`.
 */

export const MIGRATIONS = join(import.meta.dirname, '..', 'drizzle')

interface Notice {
  id: string
  kind: string
  title?: string
  text?: string
  page?: string
  item?: unknown
}

export const host = {
  client: undefined as unknown as DatabaseSync,
  accounts: [] as AppAccountInfo[],
  servers: registry,
  sent: [] as Notice[],
  synced: [] as Notice[][],
  /** What Nodemailer handed over to send, by account. */
  outbox: [] as { account?: string; mail: Record<string, unknown> }[],
  /** The SMTP server's refusal of every message, while set. */
  smtpError: undefined as string | undefined
}

/** A fresh database with every migration, and no account. */
export function resetHost() {
  host.client?.close()
  host.client = new DatabaseSync(':memory:')
  migrate(drizzle({ client: host.client }), { migrationsFolder: MIGRATIONS })
  host.accounts = []
  host.servers.clear()
  host.sent = []
  host.synced = []
  host.outbox = []
  host.smtpError = undefined
}

/** A mailbox of the installation, with its own fake server. */
export function addMailbox(id: string, address: string, state: AppAccountInfo['state'] = 'connected'): FakeMailServer {
  host.accounts.push({ id, label: address, values: { MAIL_ADDRESS: address, IMAP_SERVER: `imap.${id}.example:993`, SMTP_SERVER: `smtp.${id}.example:465` }, state, createdAt: host.accounts.length })
  const server = new FakeMailServer(address)
  host.servers.set(id, server)
  return server
}

const params = (p: unknown[] | undefined) => (p ?? []).map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v === undefined ? null : v)) as never[]

export const serverModule = {
  db: {
    query: (sql: string, p?: unknown[]) => host.client.prepare(sql).all(...params(p)),
    run: (sql: string, p?: unknown[]) => host.client.prepare(sql).run(...params(p)),
    exec: (sql: string) => host.client.exec(sql)
  },
  notifications: {
    send: (n: Notice) => void host.sent.push(n),
    sync: (list: Notice[]) => void host.synced.push(list)
  },
  sessions: () => [],
  projects: () => [],
  accounts: () => host.accounts,
  tool: <Def>(def: Def) => def,
  mailServers: async () => ({ source: 'none' }),
  async mailConnection(options: { protocol: string; account?: string }) {
    const id = options.account ?? host.accounts[0]?.id
    const account = host.accounts.find((a) => a.id === id)
    const server = id && host.servers.get(id)
    if (!account || !server) throw Object.assign(new Error('No key for this mailbox.'), { code: 'MAIL_NO_KEY' })
    if (server.refuse) throw Object.assign(new Error(`imap.${id}.example refused the sign-in: [AUTHENTICATIONFAILED] Invalid credentials`), { code: 'MAIL_PASSWORD' })
    return { account: id, user: account.values.MAIL_ADDRESS, server: options.protocol === 'imap' ? `imap.${id}.example` : `smtp.${id}.example`, end: () => undefined }
  }
}
