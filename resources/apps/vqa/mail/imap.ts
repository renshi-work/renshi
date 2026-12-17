import { mailConnection } from '@renshi/server'
import { ImapFlow, type MailboxObject } from 'imapflow'
import type { Problem } from './types'

/**
 * The mailbox's connections, signed in by Renshi with the installation's keys: server.ts never sees the password
 * (`mailConnection`). One IMAP connection is kept while the app runs; each use of a folder takes its lock.
 */
export const IMAP = { protocol: 'imap', server: '{{IMAP_SERVER}}', user: '{{MAIL_ADDRESS}}', password: '{{MAIL_PASSWORD}}' } as const
export const SMTP = { protocol: 'smtp', server: '{{SMTP_SERVER}}', user: '{{MAIL_ADDRESS}}', password: '{{MAIL_PASSWORD}}' } as const

let client: ImapFlow | undefined
let opening: Promise<ImapFlow> | undefined
/** The address Renshi signed in as: the From of what the user sends. */
let signedInAs: string | undefined
/** Where the mailbox is, as Renshi names the servers it reached ("imap.example.com", its port when not the usual one). */
let imapServer: string | undefined
let smtpServer: string | undefined
let smtpAsking: Promise<string | undefined> | undefined

/** An ImapFlow on a connection Renshi signed in, over the stream `mailConnection` gives. */
export async function openImap(): Promise<{ client: ImapFlow; user?: string; server?: string }> {
  const stream = await mailConnection(IMAP)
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

export async function imap(): Promise<ImapFlow> {
  if (client?.usable) return client
  opening ??= openImap()
    .then(({ client: flow, user, server }) => {
      client = flow
      signedInAs = user ?? signedInAs
      imapServer = server || imapServer
      flow.on('close', () => {
        if (client === flow) client = undefined
      })
      return flow
    })
    .finally(() => (opening = undefined))
  return opening
}

/** The mailbox's own address, once signed in. */
export async function myAddress(): Promise<string | undefined> {
  if (!signedInAs) await imap().catch(() => undefined)
  return signedInAs
}

/** The incoming server, once signed in. */
export async function incomingServer(): Promise<string | undefined> {
  if (!imapServer) await imap().catch(() => undefined)
  return imapServer
}

/** The outgoing server: signed in once to learn it (then left), the answer kept while the app runs. */
export async function outgoingServer(): Promise<string | undefined> {
  if (smtpServer) return smtpServer
  smtpAsking ??= mailConnection(SMTP)
    .then((stream) => {
      stream.end('QUIT\r\n')
      return (smtpServer = stream.server || undefined)
    })
    .catch(() => undefined)
    .finally(() => (smtpAsking = undefined))
  return smtpAsking
}

/** Gmail and Google Workspace: labels, its own threads, Sent kept by Google itself. */
export function isGmail(flow: ImapFlow): boolean {
  return flow.capabilities.has('X-GM-EXT-1')
}

/** Runs `use` with the folder selected, holding its lock. */
export async function withFolder<T>(path: string, use: (flow: ImapFlow, box: MailboxObject) => Promise<T>): Promise<T> {
  const flow = await imap()
  const lock = await flow.getMailboxLock(path)
  try {
    return await use(flow, flow.mailbox as MailboxObject)
  } finally {
    lock.release()
  }
}

/** Closes the connection (after a refused password, so the next try signs in again). */
export function dropImap() {
  const flow = client
  client = undefined
  flow?.close()
}

/** What the pages say when the server was not reached. */
export function problemOf(err: unknown): Problem {
  const code = (err as { code?: string })?.code
  const message = err instanceof Error ? err.message : String(err)
  if (code === 'MAIL_PASSWORD') return { kind: 'password', text: message }
  if (code === 'MAIL_SERVER' || /ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNRESET|did not answer|closed/i.test(message)) {
    return { kind: 'offline', text: message }
  }
  return { kind: 'server', text: message }
}
