import { accounts as renshiAccounts, mailConnection } from '@renshi/server'
import { ImapFlow, type MailboxObject } from 'imapflow'
import { FIRST_ACCOUNT, type AccountId, type Problem } from './types'

/**
 * The mailboxes' connections, signed in by Renshi with each account's keys: server.ts never sees a password
 * (`mailConnection`), and an account's password reaches only its own servers. One IMAP connection is kept per mailbox
 * while the app runs; each use of a folder takes its lock.
 */
export const IMAP = { protocol: 'imap', server: '{{IMAP_SERVER}}', user: '{{MAIL_ADDRESS}}', password: '{{MAIL_PASSWORD}}' } as const
export const SMTP = { protocol: 'smtp', server: '{{SMTP_SERVER}}', user: '{{MAIL_ADDRESS}}', password: '{{MAIL_PASSWORD}}' } as const

/**
 * The installation's mailboxes as Renshi tells them (the first first): none once the user removed the last, or before
 * the first is added. A host before SDK 1.6 has no `accounts()`: there the installation's keys are its one mailbox.
 */
export function mailAccounts(): { id: AccountId; label?: string; values: Record<string, string>; state: 'connected' | 'refused' | 'missing' | 'unchecked'; line?: string; createdAt: number }[] {
  return typeof renshiAccounts === 'function' ? renshiAccounts() : [{ id: FIRST_ACCOUNT, values: {}, state: 'unchecked', createdAt: 0 }]
}

/** The ids of the mailboxes, the first first. */
export const accountIds = (): AccountId[] => mailAccounts().map((a) => a.id)

/** The installation's first mailbox: what a v1 call without one means. */
export const firstAccount = (): AccountId => accountIds()[0] ?? FIRST_ACCOUNT

/** One mailbox's connection and what Renshi said of it. */
interface Link {
  client?: ImapFlow
  opening?: Promise<ImapFlow>
  /** The address Renshi signed in as: the From of what the user sends. */
  signedInAs?: string
  /** Where the mailbox is, as Renshi names the servers it reached ("imap.example.com", its port when not the usual one). */
  imapServer?: string
  smtpServer?: string
  smtpAsking?: Promise<string | undefined>
}

const links = new Map<AccountId, Link>()
const linkOf = (account: AccountId): Link => {
  let link = links.get(account)
  if (!link) links.set(account, (link = {}))
  return link
}

/** The options of `mailConnection` toward one account (none: Renshi's first, as a key check runs). */
export const toward = <T extends object>(options: T, account?: AccountId): T & { account?: AccountId } => (account === undefined ? options : { ...options, account })

/** An ImapFlow on a connection Renshi signed in, over the stream `mailConnection` gives. */
export async function openImap(account?: AccountId): Promise<{ client: ImapFlow; user?: string; server?: string }> {
  const stream = await mailConnection(toward(IMAP, account))
  const flow = new ImapFlow({
    // Not dialled: the stream is. ImapFlow names it in its logs only.
    host: 'mail',
    port: 993,
    secure: true,
    logger: false,
    disableAutoIdle: true,
    transport: {
      connect: (_options: unknown, done: () => void) => {
        setImmediate(done)
        return stream
      }
    }
  } as ConstructorParameters<typeof ImapFlow>[0])
  flow.on('error', () => {})
  await flow.connect()
  return { client: flow, user: stream.user, server: stream.server }
}

export async function imap(account: AccountId): Promise<ImapFlow> {
  const link = linkOf(account)
  if (link.client?.usable) return link.client
  link.opening ??= openImap(account)
    .then(({ client: flow, user, server }) => {
      link.client = flow
      link.signedInAs = user ?? link.signedInAs
      link.imapServer = server || link.imapServer
      flow.on('close', () => {
        if (link.client === flow) link.client = undefined
      })
      return flow
    })
    .finally(() => (link.opening = undefined))
  return link.opening
}

/** A mailbox's own address: Renshi's word on its keys, else who it signed in as. */
export async function myAddress(account: AccountId): Promise<string | undefined> {
  const known = mailAccounts().find((a) => a.id === account)
  const label = known?.label || known?.values.MAIL_ADDRESS
  if (label) return label
  const link = linkOf(account)
  if (!link.signedInAs) await imap(account).catch(() => undefined)
  return link.signedInAs
}

/** The incoming server, once signed in. */
export async function incomingServer(account: AccountId): Promise<string | undefined> {
  const link = linkOf(account)
  if (!link.imapServer) await imap(account).catch(() => undefined)
  return link.imapServer
}

/** The outgoing server: signed in once to learn it (then left), the answer kept while the app runs. */
export async function outgoingServer(account: AccountId): Promise<string | undefined> {
  const link = linkOf(account)
  if (link.smtpServer) return link.smtpServer
  link.smtpAsking ??= mailConnection(toward(SMTP, account))
    .then((stream) => {
      stream.end('QUIT\r\n')
      return (link.smtpServer = stream.server || undefined)
    })
    .catch(() => undefined)
    .finally(() => (link.smtpAsking = undefined))
  return link.smtpAsking
}

/** Gmail and Google Workspace: labels, its own threads, Sent kept by Google itself. */
export function isGmail(flow: ImapFlow): boolean {
  return flow.capabilities.has('X-GM-EXT-1')
}

/** Runs `use` with one mailbox's folder selected, holding its lock. */
export async function withFolder<T>(account: AccountId, path: string, use: (flow: ImapFlow, box: MailboxObject) => Promise<T>): Promise<T> {
  const flow = await imap(account)
  const lock = await flow.getMailboxLock(path)
  try {
    return await use(flow, flow.mailbox as MailboxObject)
  } finally {
    lock.release()
  }
}

/** Closes a mailbox's connection (after a refused password, so the next try signs in again), or forgets it (removed). */
export function dropImap(account: AccountId, forget = false) {
  const link = links.get(account)
  const flow = link?.client
  if (link) link.client = undefined
  if (forget) links.delete(account)
  flow?.close()
}

/** What the pages say when the server was not reached. */
export function problemOf(err: unknown): Problem {
  const code = (err as { code?: string })?.code
  const message = err instanceof Error ? err.message : String(err)
  if (code === 'MAIL_PASSWORD') return { kind: 'password', text: message }
  if (code === 'MAIL_SERVER' || code === 'MAIL_UNREACHABLE' || /ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNRESET|did not answer|closed/i.test(message)) {
    return { kind: 'offline', text: message }
  }
  return { kind: 'server', text: message }
}
