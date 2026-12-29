import dns from 'node:dns'
import net from 'node:net'
import tls from 'node:tls'
import type { Duplex } from 'node:stream'
import type { MailConnectionOptions, MailErrorCode } from '@renshi/app-sdk/server'
import { isAccountId, isFirstAccount, keyHostsText, MAIL_TLS_PORT, mailHostAllowed, mailServerLabel, mailServerOf, type MailProtocol, type MailServer } from '../../shared'
import { fillKeys, NoKeyError, renshiPorts, type FetchScope } from './fetch'
import { isLocalAddress, isPrivateAddress } from './guards'

/**
 * `mailConnection` of `@renshi/server`: main opens the connection to a mail server, encrypts it (TLS at once on 993 and
 * 465, STARTTLS before anything else on another port), checks the certificate, signs in with the holder's keys and
 * only then hands the stream to server.ts, beginning with a greeting (`* PREAUTH`, `220`) as if the server had just
 * answered. The password is never on a stream the app sees. The rules of a request hold (`fetch.ts`): a secret goes only
 * to a server its hosts name, never to Renshi's own ports, a confined preview reaches nothing of this computer or its
 * network, and only this computer (a local bridge) may go unencrypted, its certificate unchecked.
 */

export class MailError extends Error {
  constructor(
    readonly code: MailErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'MailError'
  }
}

/** A signed-in connection: the socket main keeps, and what server.ts's stream starts with. */
export interface MailLink {
  socket: Duplex
  /** The greeting, and whatever the server sent after its last answer. */
  start: Buffer
  /** Encrypted (false only on this computer). */
  secure: boolean
  /** Who it signed in as, when \`user\` held no secret: the mailbox's own address for its From. */
  user?: string
  /** The server, as \`mailServerLabel\` writes it ("imap.example.com", its port when not the usual one): a plain key, never a secret. */
  server?: string
}

export const MAIL_TIMEOUT = 30_000

/** Where the request goes and with what, its keys filled in under a request's rules. */
interface Target {
  protocol: MailProtocol
  server: MailServer
  /** Another port that starts TLS at once (tests). */
  tlsPort?: number
  user: string
  password: string
  secrets: string[]
  /** \`user\` held a secret: it is not told back. */
  secretUser: boolean
}

const PLACEHOLDER = /\{\{(?:basic:([A-Za-z_]\w*):)?([A-Za-z_]\w*)\}\}/g

function filledTarget(req: MailConnectionOptions, scope: FetchScope | undefined): Target {
  if (req.protocol !== 'imap' && req.protocol !== 'smtp') throw new MailError('MAIL_REFUSED', `protocol is 'imap' or 'smtp', not ${String(req.protocol)}.`)
  for (const field of ['server', 'user', 'password'] as const) {
    if (typeof req[field] !== 'string') throw new MailError('MAIL_REFUSED', `mailConnection needs ${field} as text.`)
  }
  const isSecret = (name: string) => scope?.secret?.(name) ?? true
  if (scope?.origins) throw new MailError('MAIL_REFUSED', 'No mail connection while the key fields are described.')
  const fill = (text: string) => {
    try {
      return fillKeys(text, scope)
    } catch (err) {
      if (err instanceof NoKeyError) throw new MailError('MAIL_NO_KEY', err.message)
      throw err
    }
  }
  // A secret never decides where it goes.
  for (const [, user, name] of req.server.matchAll(PLACEHOLDER)) {
    if ([user, name].some((n) => n && isSecret(n))) throw new MailError('MAIL_REFUSED', `${name} is secret: a server is given as text or a plain key.`)
  }
  const named = fill(req.server)
  const server = mailServerOf(named, req.protocol)
  if (!server) throw new MailError('MAIL_SERVER', `"${named}" is not a server: write it as imap.example.com:993.`)
  const secrets: string[] = []
  const secretUser = [...req.user.matchAll(PLACEHOLDER)].some(([, user, name]) => [user, name].some((n) => n && isSecret(n)))
  for (const text of [req.user, req.password]) {
    for (const [, user, name] of text.matchAll(PLACEHOLDER)) {
      for (const n of [user, name]) if (n && isSecret(n) && !secrets.includes(n)) secrets.push(n)
    }
  }
  for (const name of secrets) {
    const hosts = scope?.hosts?.(name) ?? []
    if (!mailHostAllowed(hosts, req.protocol, server, (n) => scope?.key?.(n))) {
      throw new MailError('MAIL_REFUSED', `${name} only goes to ${keyHostsText(hosts, (n) => scope?.key?.(n))}, not ${mailServerLabel(server, req.protocol)}.`)
    }
  }
  return { protocol: req.protocol, server, user: fill(req.user), password: fill(req.password), secrets, secretUser }
}

/**
 * The keys a connection signs in with (SDK 1.6): those of the account it names, with that account's own hosts, so
 * account B's password never goes to account A's server; none named = the first. What the holder's scope says of the
 * request's reach (`origins`, `refuseLocal`) holds for every account.
 */
export function accountScope(req: Pick<MailConnectionOptions, 'account'>, scope: FetchScope | undefined): FetchScope | undefined {
  const { account } = req
  if (account !== undefined && (typeof account !== 'string' || !isAccountId(account))) throw new MailError('MAIL_NO_KEY', 'account is the id of one of the accounts (`accounts()`).')
  if (!scope?.account) {
    if (account === undefined || isFirstAccount(account)) return scope
    throw new MailError('MAIL_NO_KEY', `No account ${account} here.`)
  }
  const own = scope.account(account)
  if (!own) throw new MailError('MAIL_NO_KEY', `No account ${account} here: it was removed, or never added.`)
  return { ...own, ...(scope.origins && { origins: scope.origins }), ...(scope.refuseLocal && { refuseLocal: scope.refuseLocal }) }
}

/** Puts each secret back as `{{NAME}}` where a server's answer would show it. */
function redactor(target: Target, scope: FetchScope | undefined): (text: string) => string {
  const values = target.secrets.flatMap((name) => {
    const value = scope?.key?.(name)
    return value ? [[value, `{{${name}}}`] as const] : []
  })
  return (text) => values.reduce((out, [value, placeholder]) => out.split(value).join(placeholder), text)
}

/** Node's own certificates, and the system's where Node can read them (a company's own authority). */
let authorities: string[] | undefined
function certificateAuthorities(): string[] | undefined {
  if (authorities) return authorities
  try {
    authorities = [...new Set([...tls.getCACertificates('default'), ...tls.getCACertificates('system')])]
  } catch {
    return undefined
  }
  return authorities
}

/** One address of the server, checked as a request's would be; net then connects to it, never resolved again. */
async function addressOf(target: Target, scope: FetchScope | undefined): Promise<string> {
  const { host, port } = target.server
  let address = host
  if (!net.isIP(host)) {
    try {
      address = (await dns.promises.lookup(host)).address
    } catch {
      throw new MailError('MAIL_UNREACHABLE', `No server named ${host}.`)
    }
  }
  if (renshiPorts().includes(port) && isLocalAddress(address)) throw new MailError('MAIL_REFUSED', `Renshi does not let an app reach Renshi's own port ${port}.`)
  if (scope?.refuseLocal && isPrivateAddress(address)) {
    scope.refuseLocal(`${host.includes(':') ? `[${host}]` : host}:${port}`)
    throw new MailError('MAIL_REFUSED', `Renshi does not let this app connect to this computer or its local network (${host}:${port}) until the user allows it.`)
  }
  return address
}

const UNREACHABLE = new Set(['ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'ENETDOWN', 'ECONNABORTED', 'EADDRNOTAVAIL', 'ENOTFOUND', 'EAI_AGAIN'])

/** A connection the server closed with no error: before its greeting it was not reached, during the sign-in it refused. */
const closings = new WeakSet<Error>()

/** The server's greeting: a close before it is `MAIL_UNREACHABLE` (SDK 1.7). */
async function greetingOf<T>(read: Promise<T>): Promise<T> {
  try {
    return await read
  } catch (err) {
    if (err instanceof Error && closings.has(err)) throw new MailError('MAIL_UNREACHABLE', err.message)
    throw err
  }
}

const CERTIFICATE = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ALTNAME|UNABLE_TO_GET_ISSUER/

/** A connection's failure, as the app can say it (exported for its tests). */
export function failure(err: unknown, target: Target): MailError {
  if (err instanceof MailError) return err
  const code = (err as NodeJS.ErrnoException).code ?? ''
  const where = `${target.server.host}:${target.server.port}`
  if (CERTIFICATE.test(code)) return new MailError('MAIL_CERTIFICATE', `${target.server.host} showed a certificate that does not check (${code}).`)
  // The server could not be reached at all (SDK 1.7): the network, not what the user typed.
  if (code === 'ECONNREFUSED') return new MailError('MAIL_UNREACHABLE', `${where} refused the connection.`)
  if (UNREACHABLE.has(code)) return new MailError('MAIL_UNREACHABLE', `${where} cannot be reached.`)
  if (code === 'ECONNRESET') return new MailError('MAIL_UNREACHABLE', `${where}: ${(err as Error).message ?? String(err)}`)
  return new MailError('MAIL_SERVER', `${where}: ${(err as Error).message ?? String(err)}`)
}

/** Lines from a socket until it is released to the app, with what came after the last line read. */
class Lines {
  private buffer = Buffer.alloc(0)
  private waiting: { resolve: (line: string) => void; reject: (err: Error) => void }[] = []
  private ended?: Error

  constructor(
    private readonly socket: Duplex,
    private readonly server: string
  ) {
    socket.on('data', this.onData)
    socket.on('error', this.onEnd)
    socket.on('close', this.onEnd)
  }

  private onData = (chunk: Buffer) => {
    this.buffer = Buffer.concat([this.buffer, chunk])
    this.pump()
  }

  private onEnd = (err?: unknown) => {
    if (!this.ended) {
      this.ended = err instanceof Error ? err : new MailError('MAIL_SERVER', `${this.server} closed the connection.`)
      if (!(err instanceof Error)) closings.add(this.ended)
    }
    for (const w of this.waiting.splice(0)) w.reject(this.ended)
  }

  private pump() {
    while (this.waiting.length) {
      const at = this.buffer.indexOf('\n')
      if (at < 0) return
      const line = this.buffer.subarray(0, at).toString('utf8').replace(/\r$/, '')
      this.buffer = this.buffer.subarray(at + 1)
      this.waiting.shift()!.resolve(line)
    }
  }

  line(): Promise<string> {
    if (this.ended) return Promise.reject(this.ended)
    return new Promise((resolve, reject) => {
      this.waiting.push({ resolve, reject })
      this.pump()
    })
  }

  /** Stops reading: the socket goes on (to TLS, or to the app) with what was not read yet. */
  release(): Buffer {
    this.socket.off('data', this.onData)
    this.socket.off('error', this.onEnd)
    this.socket.off('close', this.onEnd)
    this.socket.pause()
    return this.buffer
  }
}

const once = (socket: net.Socket | tls.TLSSocket, event: 'connect' | 'secureConnect') =>
  new Promise<void>((resolve, reject) => {
    socket.once(event, () => {
      socket.off('error', reject)
      resolve()
    })
    socket.once('error', reject)
  })

interface Opened {
  socket: net.Socket | tls.TLSSocket
  lines: Lines
  secure: boolean
}

/** The steps both protocols share: the connection, TLS at once or STARTTLS (`starttls` says it, reading on). */
async function connect(target: Target, address: string, local: boolean, track: (socket: Duplex) => void, starttls: (opened: Opened) => Promise<boolean>, tlsPort?: number): Promise<Opened> {
  const { host, port } = target.server
  const options: tls.ConnectionOptions = {
    // This computer's own bridges (Proton Mail's, a test server) have certificates of their own.
    rejectUnauthorized: !local,
    ...(!net.isIP(host) && { servername: host }),
    minVersion: 'TLSv1.2',
    ...(certificateAuthorities() && { ca: certificateAuthorities() })
  }
  const label = mailServerLabel(target.server, target.protocol)
  if (port === MAIL_TLS_PORT[target.protocol] || port === tlsPort) {
    const socket = tls.connect({ ...options, host: address, port })
    track(socket)
    await once(socket, 'secureConnect')
    return { socket, lines: new Lines(socket, label), secure: true }
  }
  const plain = net.connect({ host: address, port })
  track(plain)
  await once(plain, 'connect')
  const opened: Opened = { socket: plain, lines: new Lines(plain, label), secure: false }
  if (!(await starttls(opened))) {
    if (local) return opened
    plain.destroy()
    throw new MailError('MAIL_SERVER', `${label} does not offer encryption (STARTTLS) on port ${port}: use its TLS port (${MAIL_TLS_PORT[target.protocol]}).`)
  }
  if (opened.lines.release().length) {
    plain.destroy()
    throw new MailError('MAIL_SERVER', `${label} sent more before encryption started.`)
  }
  plain.resume()
  const socket = tls.connect({ ...options, socket: plain })
  track(socket)
  await once(socket, 'secureConnect')
  return { socket, lines: new Lines(socket, label), secure: true }
}

const plainAuth = (user: string, password: string) => Buffer.from(`\0${user}\0${password}`).toString('base64')

// ---- IMAP --------------------------------------------------------------------------------------------------------

/** An IMAP string: quoted when it can be, else a literal (sent after the server's go-ahead). */
const imapQuoted = (text: string) => (/^[\x20-\x7e]*$/.test(text) ? `"${text.replace(/[\\"]/g, (c) => `\\${c}`)}"` : undefined)

async function imapTagged(opened: Opened, tag: string, capabilities?: Set<string>): Promise<{ status: string; text: string }> {
  for (;;) {
    const line = await opened.lines.line()
    const caps = /^\* CAPABILITY (.*)$/i.exec(line)
    if (caps && capabilities) for (const c of caps[1].trim().split(/\s+/)) capabilities.add(c.toUpperCase())
    if (line.startsWith(`${tag} `)) {
      const [, status = '', text = ''] = /^\S+ (\w+) ?(.*)$/.exec(line) ?? []
      return { status: status.toUpperCase(), text }
    }
  }
}

const capabilitiesIn = (text: string): Set<string> | undefined => {
  const found = /\[CAPABILITY ([^\]]*)\]/i.exec(text)
  return found ? new Set(found[1].trim().split(/\s+/).map((c) => c.toUpperCase())) : undefined
}

async function imapCapabilities(opened: Opened, tag: string): Promise<Set<string>> {
  const caps = new Set<string>()
  opened.socket.write(`${tag} CAPABILITY\r\n`)
  const done = await imapTagged(opened, tag, caps)
  if (done.status !== 'OK') throw new MailError('MAIL_SERVER', `The server did not say what it can do: ${done.text}`)
  return caps
}

async function imapSignIn(target: Target, address: string, local: boolean, redact: (text: string) => string, track: (socket: Duplex) => void): Promise<MailLink> {
  const label = mailServerLabel(target.server, target.protocol)
  let greeting = ''
  let before: Set<string> | undefined
  const opened = await connect(target, address, local, track, async (plain) => {
    greeting = await greetingOf(plain.lines.line())
    before = capabilitiesIn(greeting) ?? (await imapCapabilities(plain, 'R0'))
    if (!before.has('STARTTLS')) return false
    plain.socket.write('R1 STARTTLS\r\n')
    const done = await imapTagged(plain, 'R1')
    if (done.status !== 'OK') throw new MailError('MAIL_SERVER', `${label} refused to start encryption: ${done.text}`)
    return true
  }, target.tlsPort)
  try {
    const direct = !greeting
    if (direct) greeting = await greetingOf(opened.lines.line())
    if (/^\* BYE/i.test(greeting)) throw new MailError('MAIL_SERVER', `${label} is not taking connections: ${greeting.slice(6)}`)
    if (!/^\* (OK|PREAUTH)/i.test(greeting)) throw new MailError('MAIL_SERVER', `${label} does not speak IMAP.`)
    // After STARTTLS what the server can do is asked again (RFC 9051); unencrypted (this computer), it was asked.
    const caps = direct ? (capabilitiesIn(greeting) ?? (await imapCapabilities(opened, 'R2'))) : opened.secure ? await imapCapabilities(opened, 'R2') : before!
    let done: { status: string; text: string }
    if (/^\* PREAUTH/i.test(greeting)) done = { status: 'OK', text: '' }
    else if (caps.has('AUTH=PLAIN')) {
      const encoded = plainAuth(target.user, target.password)
      if (caps.has('SASL-IR')) opened.socket.write(`R3 AUTHENTICATE PLAIN ${encoded}\r\n`)
      else {
        opened.socket.write('R3 AUTHENTICATE PLAIN\r\n')
        const next = await opened.lines.line()
        if (!next.startsWith('+')) throw new MailError('MAIL_SERVER', `${label} refused to sign in: ${redact(next.replace(/^R3 \w+ ?/, ''))}`)
        opened.socket.write(`${encoded}\r\n`)
      }
      done = await imapTagged(opened, 'R3')
    } else if (!caps.has('LOGINDISABLED')) {
      const parts = [target.user, target.password]
      let command = 'R3 LOGIN'
      for (const part of parts) {
        const quoted = imapQuoted(part)
        if (quoted) {
          command += ` ${quoted}`
          continue
        }
        const bytes = Buffer.from(part)
        opened.socket.write(`${command} {${bytes.length}}\r\n`)
        const next = await opened.lines.line()
        if (!next.startsWith('+')) throw new MailError('MAIL_SERVER', `${label} refused to sign in: ${redact(next)}`)
        opened.socket.write(bytes)
        command = ''
      }
      opened.socket.write(`${command}\r\n`)
      done = await imapTagged(opened, 'R3')
    } else throw new MailError('MAIL_SERVER', `${label} offers no sign-in with a password.`)

    const text = redact(done.text)
    if (done.status === 'NO') {
      const serverSide = /^\[(UNAVAILABLE|SERVERBUG|LIMIT|INUSE)\]/i.test(text)
      throw new MailError(serverSide ? 'MAIL_SERVER' : 'MAIL_PASSWORD', `${label} refused the sign-in: ${text || 'no reason given'}`)
    }
    if (done.status !== 'OK') throw new MailError('MAIL_SERVER', `${label} did not take the sign-in: ${text}`)
    const after = capabilitiesIn(done.text)
    const start = `* PREAUTH ${after ? `[CAPABILITY ${[...after].join(' ')}] ` : ''}Signed in by Renshi\r\n`
    return { socket: opened.socket, start: Buffer.concat([Buffer.from(start), opened.lines.release()]), secure: opened.secure }
  } catch (err) {
    opened.socket.destroy()
    throw err
  }
}

// ---- SMTP --------------------------------------------------------------------------------------------------------

/** A reply's code and its lines' text. */
async function smtpReply(opened: Opened): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = []
  for (;;) {
    const line = await opened.lines.line()
    const found = /^(\d{3})([ -]?)(.*)$/.exec(line)
    if (!found) throw new MailError('MAIL_SERVER', 'The server does not speak SMTP.')
    lines.push(found[3])
    if (found[2] !== '-') return { code: Number(found[1]), lines }
  }
}

async function ehlo(opened: Opened): Promise<Set<string>> {
  opened.socket.write('EHLO [127.0.0.1]\r\n')
  const reply = await smtpReply(opened)
  if (reply.code !== 250) throw new MailError('MAIL_SERVER', `The server did not take EHLO: ${reply.lines.join(' ')}`)
  return new Set(reply.lines.slice(1).map((l) => l.toUpperCase()))
}

const smtpAuth = (caps: Set<string>): string[] => [...caps].flatMap((c) => (c.startsWith('AUTH ') || c.startsWith('AUTH=') ? c.slice(5).split(/\s+/) : []))

async function smtpSignIn(target: Target, address: string, local: boolean, redact: (text: string) => string, track: (socket: Duplex) => void): Promise<MailLink> {
  const label = mailServerLabel(target.server, target.protocol)
  let greeted = false
  const opened = await connect(target, address, local, track, async (plain) => {
    const greeting = await greetingOf(smtpReply(plain))
    greeted = true
    if (greeting.code !== 220) throw new MailError('MAIL_SERVER', `${label} is not taking connections: ${greeting.lines.join(' ')}`)
    if (!(await ehlo(plain)).has('STARTTLS')) return false
    plain.socket.write('STARTTLS\r\n')
    const reply = await smtpReply(plain)
    if (reply.code !== 220) throw new MailError('MAIL_SERVER', `${label} refused to start encryption: ${reply.lines.join(' ')}`)
    return true
  }, target.tlsPort)
  try {
    if (!greeted) {
      const greeting = await greetingOf(smtpReply(opened))
      if (greeting.code !== 220) throw new MailError('MAIL_SERVER', `${label} is not taking connections: ${greeting.lines.join(' ')}`)
    }
    const caps = await ehlo(opened)
    const mechanisms = smtpAuth(caps)
    let reply: { code: number; lines: string[] }
    if (mechanisms.includes('PLAIN')) {
      opened.socket.write(`AUTH PLAIN ${plainAuth(target.user, target.password)}\r\n`)
      reply = await smtpReply(opened)
    } else if (mechanisms.includes('LOGIN')) {
      opened.socket.write('AUTH LOGIN\r\n')
      reply = await smtpReply(opened)
      for (const part of [target.user, target.password]) {
        if (reply.code !== 334) break
        opened.socket.write(`${Buffer.from(part).toString('base64')}\r\n`)
        reply = await smtpReply(opened)
      }
    } else throw new MailError('MAIL_SERVER', `${label} offers no sign-in with a password.`)
    const text = `${reply.code} ${redact(reply.lines.join(' '))}`
    if (reply.code === 535 || reply.code === 534 || reply.code === 530) throw new MailError('MAIL_PASSWORD', `${label} refused the sign-in: ${text}`)
    if (reply.code !== 235) throw new MailError('MAIL_SERVER', `${label} did not take the sign-in: ${text}`)
    const start = `220 ${target.server.host} ESMTP signed in by Renshi\r\n`
    return { socket: opened.socket, start: Buffer.concat([Buffer.from(start), opened.lines.release()]), secure: opened.secure }
  } catch (err) {
    opened.socket.destroy()
    throw err
  }
}

/**
 * Opens a signed-in connection for an app (`req` with its keys as `{{NAME}}`, filled from `scope`, or from its account's
 * when `req.account` names one: `accountScope`). Rejects with a `MailError`; nothing of a key is in its message.
 */
export async function openMail(
  req: MailConnectionOptions,
  scope: FetchScope | undefined,
  /**
   * Tests: `remote` holds this computer to the rules of any other (encrypted, a certificate that checks); `tlsPort` is
   * another port that starts TLS at once.
   */
  { timeout = MAIL_TIMEOUT, remote = false, tlsPort }: { timeout?: number; remote?: boolean; tlsPort?: number } = {}
): Promise<MailLink> {
  scope = accountScope(req, scope)
  const target = { ...filledTarget(req, scope), tlsPort }
  const redact = redactor(target, scope)
  const address = await addressOf(target, scope)
  const local = !remote && isLocalAddress(address)
  const signIn = target.protocol === 'imap' ? imapSignIn : smtpSignIn
  let timer: NodeJS.Timeout | undefined
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new MailError('MAIL_UNREACHABLE', `${mailServerLabel(target.server, target.protocol)} did not answer within ${Math.round(timeout / 1000)} s.`)), timeout)
  })
  const sockets: Duplex[] = []
  const signing = signIn(target, address, local, redact, (socket) => sockets.push(socket))
  try {
    const link = await Promise.race([signing, timedOut])
    const told = { ...link, server: mailServerLabel(target.server, target.protocol) }
    return target.secretUser ? told : { ...told, user: target.user }
  } catch (err) {
    // A sign-in still going when the time is up: its sockets go too.
    for (const socket of sockets) socket.destroy()
    signing.catch(() => {})
    const out = failure(err, target)
    out.message = redact(out.message)
    throw out
  } finally {
    clearTimeout(timer)
  }
}
