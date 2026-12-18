import dns from 'node:dns'
import net from 'node:net'
import type { MailServers } from '@renshi/app-sdk/server'
import { isPrivateAddress } from './guards'

/**
 * `mailServers` of `@renshi/server`: where a mailbox is served, from its address's domain, in this order: a known
 * provider; the domain's DNS (`_imaps._tcp` / `_imap._tcp`, `_submissions._tcp` / `_submission._tcp`, RFC 6186 and
 * 8314) and its MX (Google Workspace, Microsoft 365, a few hosts); `imap.` / `smtp.` (or `mail.`) of the domain, the
 * port that answers; else nothing, and the app asks for the servers. Microsoft's mailboxes are named, with no server:
 * reading them needs Microsoft's own sign-in. Answers are kept 10 minutes per domain (the forms ask as the user types).
 */

interface Provider {
  provider: string
  imap?: string
  smtp?: string
}

const GOOGLE: Provider = { provider: 'google', imap: 'imap.gmail.com:993', smtp: 'smtp.gmail.com:465' }
const MICROSOFT: Provider = { provider: 'microsoft' }
const ICLOUD: Provider = { provider: 'iCloud', imap: 'imap.mail.me.com:993', smtp: 'smtp.mail.me.com:587' }
const FASTMAIL: Provider = { provider: 'Fastmail', imap: 'imap.fastmail.com:993', smtp: 'smtp.fastmail.com:465' }
const YAHOO: Provider = { provider: 'Yahoo', imap: 'imap.mail.yahoo.com:993', smtp: 'smtp.mail.yahoo.com:465' }
const ZOHO: Provider = { provider: 'Zoho', imap: 'imap.zoho.com:993', smtp: 'smtp.zoho.com:465' }

/** By the address's domain. */
const DOMAINS: Record<string, Provider> = {
  'gmail.com': GOOGLE,
  'googlemail.com': GOOGLE,
  'outlook.com': MICROSOFT,
  'hotmail.com': MICROSOFT,
  'live.com': MICROSOFT,
  'msn.com': MICROSOFT,
  'icloud.com': ICLOUD,
  'me.com': ICLOUD,
  'mac.com': ICLOUD,
  'fastmail.com': FASTMAIL,
  'fastmail.fm': FASTMAIL,
  'yahoo.com': YAHOO,
  'ymail.com': YAHOO,
  'aol.com': { provider: 'AOL', imap: 'imap.aol.com:993', smtp: 'smtp.aol.com:465' },
  'zoho.com': ZOHO,
  'zohomail.com': ZOHO,
  'gmx.com': { provider: 'GMX', imap: 'imap.gmx.com:993', smtp: 'mail.gmx.com:465' },
  'gmx.net': { provider: 'GMX', imap: 'imap.gmx.net:993', smtp: 'mail.gmx.net:465' },
  'gmx.de': { provider: 'GMX', imap: 'imap.gmx.net:993', smtp: 'mail.gmx.net:465' },
  'web.de': { provider: 'WEB.DE', imap: 'imap.web.de:993', smtp: 'smtp.web.de:587' },
  'mail.ru': { provider: 'Mail.ru', imap: 'imap.mail.ru:993', smtp: 'smtp.mail.ru:465' },
  'yandex.com': { provider: 'Yandex', imap: 'imap.yandex.com:993', smtp: 'smtp.yandex.com:465' },
  'yandex.ru': { provider: 'Yandex', imap: 'imap.yandex.com:993', smtp: 'smtp.yandex.com:465' }
}
// Every country domain of Outlook and Hotmail (outlook.fr, hotmail.co.uk…).
const MICROSOFT_DOMAIN = /^(outlook|hotmail|live|windowslive)\.[a-z.]+$/

/** By the domain's MX: a domain of its own on a provider's mail. */
const MX: [RegExp, Provider][] = [
  [/(^|\.)(google|googlemail)\.com$/, GOOGLE],
  [/(^|\.)(mail\.protection\.outlook\.com|outlook\.com|hotmail\.com)$/, MICROSOFT],
  [/(^|\.)messagingengine\.com$/, FASTMAIL],
  [/(^|\.)mail\.icloud\.com$/, ICLOUD],
  [/(^|\.)zoho\.(com|eu|in)$/, ZOHO]
]

const DOMAIN = /^(?=.{1,253}$)([a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/

/** The domain of an address, lower case; undefined when it is not one. */
export function mailDomain(address: string): string | undefined {
  const at = address.trim().lastIndexOf('@')
  const domain = at < 1 ? '' : address.trim().slice(at + 1).toLowerCase().replace(/\.$/, '')
  return DOMAIN.test(domain) ? domain : undefined
}

/** What can be known without asking DNS. */
export function knownProvider(domain: string): Provider | undefined {
  return DOMAINS[domain] ?? (MICROSOFT_DOMAIN.test(domain) ? MICROSOFT : undefined)
}

export const providerOfMx = (exchange: string): Provider | undefined => MX.find(([pattern]) => pattern.test(exchange.toLowerCase().replace(/\.$/, '')))?.[1]

/** The DNS lookups discovery makes, apart so tests can answer them. */
export interface MailDns {
  srv(name: string): Promise<dns.SrvRecord[]>
  mx(domain: string): Promise<dns.MxRecord[]>
  /** The host's addresses; none when it has none. */
  addresses(host: string): Promise<string[]>
  /** Whether a port answers. */
  answers(address: string, port: number): Promise<boolean>
}

const PROBE_TIMEOUT = 3000

function systemDns(): MailDns {
  const resolver = new dns.promises.Resolver({ timeout: PROBE_TIMEOUT, tries: 2 })
  return {
    srv: (name) => resolver.resolveSrv(name),
    mx: (domain) => resolver.resolveMx(domain),
    addresses: async (host) => (await dns.promises.lookup(host, { all: true })).map((a) => a.address),
    answers: (address, port) =>
      new Promise((resolve) => {
        const socket = net.connect({ host: address, port, timeout: PROBE_TIMEOUT })
        const done = (ok: boolean) => {
          socket.destroy()
          resolve(ok)
        }
        socket.once('connect', () => done(true))
        socket.once('timeout', () => done(false))
        socket.once('error', () => done(false))
      })
  }
}

const quiet = <T>(promise: Promise<T>, fallback: T): Promise<T> => promise.catch(() => fallback)

/** The record to use: lowest priority, then highest weight; none when the domain says it offers none ("."). */
async function srvServer(lookups: MailDns, name: string): Promise<string | undefined> {
  const records = (await quiet(lookups.srv(name), [])).filter((r) => r.name && r.name !== '.' && r.port > 0)
  records.sort((a, b) => a.priority - b.priority || b.weight - a.weight)
  const best = records[0]
  return best && `${best.name.replace(/\.$/, '').toLowerCase()}:${best.port}`
}

/** The first host with a public address and a port that answers, as "host:port". */
async function guessed(lookups: MailDns, hosts: string[], ports: number[]): Promise<string | undefined> {
  for (const host of hosts) {
    const addresses = (await quiet(lookups.addresses(host), [])).filter((a) => !isPrivateAddress(a))
    if (!addresses.length) continue
    for (const port of ports) if (await quiet(lookups.answers(addresses[0], port), false)) return `${host}:${port}`
  }
  return undefined
}

const shape = (found: Provider, source: MailServers['source']): MailServers => ({
  provider: found.provider,
  ...(found.imap && { imap: found.imap }),
  ...(found.smtp && { smtp: found.smtp }),
  source
})

export async function findMailServers(address: string, lookups: MailDns = systemDns()): Promise<MailServers> {
  const domain = mailDomain(address)
  if (!domain) return { source: 'none' }
  const known = knownProvider(domain)
  if (known) return shape(known, 'provider')

  const [imaps, imap, submissions, submission, mx] = await Promise.all([
    srvServer(lookups, `_imaps._tcp.${domain}`),
    srvServer(lookups, `_imap._tcp.${domain}`),
    srvServer(lookups, `_submissions._tcp.${domain}`),
    srvServer(lookups, `_submission._tcp.${domain}`),
    quiet(lookups.mx(domain), [])
  ])
  const byMx = [...mx].sort((a, b) => a.priority - b.priority).map((r) => providerOfMx(r.exchange)).find(Boolean)
  if (byMx) return shape(byMx, 'dns')
  const incoming = imaps ?? imap
  const outgoing = submissions ?? submission
  if (incoming && /(^|\.)office365\.com:/.test(incoming)) return shape(MICROSOFT, 'dns')
  if (incoming && outgoing) return { imap: incoming, smtp: outgoing, source: 'dns' }

  const [guessIn, guessOut] = await Promise.all([
    incoming ? Promise.resolve(incoming) : guessed(lookups, [`imap.${domain}`, `mail.${domain}`], [993, 143]),
    outgoing ? Promise.resolve(outgoing) : guessed(lookups, [`smtp.${domain}`, `mail.${domain}`], [465, 587])
  ])
  if (!guessIn && !guessOut) return { source: 'none' }
  return { ...(guessIn && { imap: guessIn }), ...(guessOut && { smtp: guessOut }), source: incoming || outgoing ? 'dns' : 'guess' }
}

const KEPT = 10 * 60_000
const found = new Map<string, { at: number; servers: Promise<MailServers> }>()

/** `findMailServers`, kept per domain for 10 minutes (a failed lookup is not kept). */
export function mailServers(address: string): Promise<MailServers> {
  const domain = mailDomain(String(address)) ?? ''
  const kept = found.get(domain)
  if (kept && Date.now() - kept.at < KEPT) return kept.servers
  const servers = findMailServers(String(address))
  found.set(domain, { at: Date.now(), servers })
  servers.catch(() => found.delete(domain))
  if (found.size > 200) found.delete(found.keys().next().value!)
  return servers
}
