import net from 'node:net'
import { Duplex } from 'node:stream'
import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import { afterEach, describe, expect, it } from 'vitest'
import type { FetchScope } from './fetch'
import { setOwnPorts } from './fetch'
import { failure, MailError, openMail, type MailLink } from './mail'
import { scriptedMailServer, type ScriptedServer, type ScriptOptions } from './mail-test-server'

const PASSWORD = 's3cret "p\\a ünï'
const USER = 'sam@mail.example'

const servers: ScriptedServer[] = []
afterEach(async () => {
  setOwnPorts(() => [])
  await Promise.all(servers.splice(0).map((s) => s.close()))
})

async function serve(options: Partial<ScriptOptions> & Pick<ScriptOptions, 'protocol' | 'security'>): Promise<ScriptedServer> {
  const server = await scriptedMailServer({ user: USER, password: PASSWORD, ...options })
  servers.push(server)
  return server
}

/** The holder's keys as main fills them: an address and the servers plain, the password secret toward the servers. */
function scope(port: number, hosts = ['imaps://{{IMAP_SERVER}}', 'smtps://{{SMTP_SERVER}}'], extra: Partial<FetchScope> = {}): FetchScope {
  const values: Record<string, string> = { MAIL_ADDRESS: USER, MAIL_PASSWORD: PASSWORD, IMAP_SERVER: `127.0.0.1:${port}`, SMTP_SERVER: `127.0.0.1:${port}` }
  return { key: (name) => values[name], secret: (name) => name === 'MAIL_PASSWORD', hosts: () => hosts, ...extra }
}

const imap = { protocol: 'imap' as const, server: '{{IMAP_SERVER}}', user: '{{MAIL_ADDRESS}}', password: '{{MAIL_PASSWORD}}' }
const smtp = { protocol: 'smtp' as const, server: '{{SMTP_SERVER}}', user: '{{MAIL_ADDRESS}}', password: '{{MAIL_PASSWORD}}' }

async function refusal(promise: Promise<unknown>): Promise<MailError> {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e
  )
  expect(err).toBeInstanceOf(MailError)
  return err as MailError
}

/** What server.ts gets, in one process: the stream with the greeting first (host-entry's `MailStream` does it over IPC). */
function handed(link: MailLink): Duplex {
  const { socket } = link
  socket.on('error', () => {})
  const stream = new Duplex({
    read() {},
    write(chunk, _encoding, done) {
      socket.write(chunk, done)
    },
    final(done) {
      socket.end()
      done()
    },
    destroy(err, done) {
      socket.destroy()
      done(err)
    }
  })
  stream.push(link.start)
  socket.on('data', (chunk: Buffer) => stream.push(chunk))
  socket.on('end', () => stream.push(null))
  socket.resume()
  return Object.assign(stream, { setKeepAlive: () => stream, setTimeout: () => stream, setNoDelay: () => stream, ref: () => stream, unref: () => stream })
}

/** One line from main's socket after the start. */
const answer = (link: MailLink, command: string) =>
  new Promise<string>((resolve) => {
    link.socket.once('data', (chunk: Buffer) => resolve(chunk.toString()))
    link.socket.resume()
    link.socket.write(command)
  })

describe('openMail, IMAP', () => {
  it('signs in over TLS with a password holding a space, a quote, a backslash and accents, then hands a PREAUTH stream', async () => {
    const server = await serve({ protocol: 'imap', security: 'direct' })
    const link = await openMail(imap, scope(server.port), { tlsPort: server.port })
    expect(link.secure).toBe(true)
    expect(link.user).toBe(USER)
    // Where, as the keys' rules write it: its port, not the usual 993 here.
    expect(link.server).toBe(`127.0.0.1:${server.port}`)
    expect(link.start.toString()).toMatch(/^\* PREAUTH \[CAPABILITY IMAP4REV1 IDLE UIDPLUS MOVE SPECIAL-USE\] /)
    expect(server.signIns).toEqual([{ user: USER, password: PASSWORD }])
    expect(await answer(link, 'x1 NOOP\r\n')).toBe('x1 OK done\r\n')
    link.socket.destroy()
  })

  it('starts TLS first with STARTTLS, asks again what the server can do, and answers its + before the password', async () => {
    const server = await serve({ protocol: 'imap', security: 'starttls', auth: 'plain' })
    const link = await openMail(imap, scope(server.port))
    expect(link.secure).toBe(true)
    expect(server.signIns).toEqual([{ user: USER, password: PASSWORD }])
    link.socket.destroy()
  })

  it('signs in with LOGIN when the server offers nothing else: quoted, or a literal for text outside ASCII', async () => {
    const server = await serve({ protocol: 'imap', security: 'direct', auth: 'login' })
    const link = await openMail(imap, scope(server.port), { tlsPort: server.port })
    expect(server.signIns).toEqual([{ user: USER, password: PASSWORD }])
    link.socket.destroy()
    const ascii = await serve({ protocol: 'imap', security: 'direct', auth: 'login', password: 'a "b" \\c' })
    const values = scope(ascii.port)
    const quoted = await openMail(imap, { ...values, key: (name) => (name === 'MAIL_PASSWORD' ? 'a "b" \\c' : values.key!(name)) }, { tlsPort: ascii.port })
    expect(ascii.signIns).toEqual([{ user: USER, password: 'a "b" \\c' }])
    quoted.socket.destroy()
  })

  it('tells who it signed in as only when the user is no secret', async () => {
    const server = await serve({ protocol: 'imap', security: 'direct', user: PASSWORD })
    const link = await openMail({ ...imap, user: '{{MAIL_PASSWORD}}' }, scope(server.port), { tlsPort: server.port })
    expect(server.signIns).toEqual([{ user: PASSWORD, password: PASSWORD }])
    expect(link.user).toBeUndefined()
    // The server is a plain key: always told.
    expect(link.server).toBe(`127.0.0.1:${server.port}`)
    link.socket.destroy()
  })

  it("says a refused password with the server's words, and never the password", async () => {
    const server = await serve({ protocol: 'imap', security: 'direct', refusal: '[ALERT] Application-specific password required: https://support.google.com/accounts/answer/185833 (Failure)' })
    const err = await refusal(openMail(imap, { ...scope(server.port), key: (n) => (n === 'MAIL_PASSWORD' ? 'wrong' : scope(server.port).key!(n)) }, { tlsPort: server.port }))
    expect(err.code).toBe('MAIL_PASSWORD')
    expect(err.message).toContain('Application-specific password required')
    // A server echoing the password in its refusal.
    const echo = await serve({ protocol: 'imap', security: 'direct', password: 'other', refusal: `[AUTHENTICATIONFAILED] ${PASSWORD} is wrong` })
    const echoed = await refusal(openMail(imap, scope(echo.port), { tlsPort: echo.port }))
    expect(echoed.message).toContain('{{MAIL_PASSWORD}} is wrong')
    expect(echoed.message).not.toContain(PASSWORD)
  })

  it('goes unencrypted only on this computer (a local bridge)', async () => {
    const server = await serve({ protocol: 'imap', security: 'none' })
    const link = await openMail(imap, scope(server.port))
    expect(link.secure).toBe(false)
    link.socket.destroy()
    const err = await refusal(openMail(imap, scope(server.port), { remote: true }))
    expect(err.code).toBe('MAIL_SERVER')
    expect(err.message).toContain('does not offer encryption')
  })

  it('refuses a certificate that does not check, elsewhere than on this computer', async () => {
    const server = await serve({ protocol: 'imap', security: 'direct' })
    const err = await refusal(openMail(imap, scope(server.port), { remote: true, tlsPort: server.port }))
    expect(err.code).toBe('MAIL_CERTIFICATE')
    expect(server.signIns).toEqual([])
  })

  it('gives up on a server that does not answer', async () => {
    const silent = net.createServer(() => {})
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve))
    const port = (silent.address() as net.AddressInfo).port
    const err = await refusal(openMail(imap, scope(port), { timeout: 300 }))
    expect(err.code).toBe('MAIL_UNREACHABLE')
    expect(err.message).toContain('did not answer')
    silent.close()
  })

  it('says a server that cannot be reached at all: no such name, or the connection refused (SDK 1.7)', async () => {
    const values = scope(0)
    const nowhere = await refusal(openMail(imap, { ...values, key: (n) => (n === 'IMAP_SERVER' ? 'imap.nowhere.invalid:993' : values.key!(n)) }))
    expect(nowhere.code).toBe('MAIL_UNREACHABLE')
    expect(nowhere.message).toBe('No server named imap.nowhere.invalid.')
    const closed = net.createServer()
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve))
    const port = (closed.address() as net.AddressInfo).port
    await new Promise<void>((resolve) => closed.close(() => resolve()))
    const refused = await refusal(openMail(imap, scope(port), { tlsPort: port }))
    expect(refused.code).toBe('MAIL_UNREACHABLE')
    expect(refused.message).toContain('refused the connection')
  })

  it('says the network failures as MAIL_UNREACHABLE, anything else as MAIL_SERVER', () => {
    const target = { server: { host: 'imap.example.com', port: 993 } } as Parameters<typeof failure>[1]
    const errno = (code: string) => failure(Object.assign(new Error(code), { code }), target).code
    for (const code of ['ENETDOWN', 'ECONNABORTED', 'EADDRNOTAVAIL', 'ENETUNREACH', 'EHOSTUNREACH', 'ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET']) {
      expect(errno(code)).toBe('MAIL_UNREACHABLE')
    }
    expect(errno('EPROTO')).toBe('MAIL_SERVER')
    expect(errno('CERT_HAS_EXPIRED')).toBe('MAIL_CERTIFICATE')
  })

  it('says a server that closes before its greeting cannot be reached, and one that closes during the sign-in refused', async () => {
    const listen = async (onSocket: (socket: net.Socket) => void) => {
      const server = net.createServer(onSocket)
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      return { server, port: (server.address() as net.AddressInfo).port }
    }
    // Accepts, then closes at once.
    const hangUp = await listen((socket) => socket.end())
    const early = await refusal(openMail(imap, scope(hangUp.port)))
    expect(early.code).toBe('MAIL_UNREACHABLE')
    expect(early.message).toContain('closed the connection')
    const earlySmtp = await refusal(openMail(smtp, scope(hangUp.port)))
    expect(earlySmtp.code).toBe('MAIL_UNREACHABLE')
    // Greets, then closes when asked to sign in: a refusal.
    const refuses = await listen((socket) => {
      socket.write('* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] ready\r\n')
      socket.once('data', () => socket.end())
    })
    const late = await refusal(openMail(imap, scope(refuses.port)))
    expect(late.code).toBe('MAIL_SERVER')
    expect(late.message).toContain('closed the connection')
    hangUp.server.close()
    refuses.server.close()
  })

  it('drives ImapFlow on the stream it hands over', async () => {
    const server = await serve({ protocol: 'imap', security: 'direct' })
    const link = await openMail(imap, scope(server.port), { tlsPort: server.port })
    const client = new ImapFlow({
      host: 'mail.example',
      port: 993,
      secure: true,
      logger: false,
      clientInfo: { name: 'Renshi Mail test' },
      transport: {
        connect: (_options, onConnect) => {
          setImmediate(onConnect)
          return handed(link) as never
        }
      }
    })
    await client.connect()
    const boxes = await client.list()
    expect(boxes.map((b) => b.path)).toContain('INBOX')
    await client.logout()
    expect(server.heard.some((line) => line.startsWith('LIST'))).toBe(true)
    expect(server.heard).not.toContain(expect.stringMatching(/^(LOGIN|AUTHENTICATE)/))
  })
})

describe('openMail, SMTP', () => {
  it('signs in after STARTTLS, hands a 220 stream, and Nodemailer sends on it', async () => {
    const server = await serve({ protocol: 'smtp', security: 'starttls' })
    const transport = nodemailer.createTransport({
      host: 'smtp.mail.example',
      port: 465,
      secure: true,
      getSocket: (_options, done) => {
        openMail(smtp, scope(server.port)).then(
          (link) => done(null, { connection: handed(link) as never, secured: true }),
          (err: Error) => done(err, undefined as never)
        )
      }
    })
    const sent = await transport.sendMail({ from: USER, to: 'ann@mail.example', subject: 'Arrival moved', text: 'See you Friday.', attachments: [{ filename: 'plan.txt', content: 'x' }] })
    expect(sent.accepted).toEqual(['ann@mail.example'])
    expect(server.signIns).toEqual([{ user: USER, password: PASSWORD }])
    const data = server.heard.find((line) => line.startsWith('DATA '))
    expect(data).toContain('Subject: Arrival moved')
    expect(data).toContain('plan.txt')
    expect(server.heard).not.toContain(expect.stringMatching(/^AUTH/))
  })

  it('signs in with AUTH LOGIN, and says a refused password', async () => {
    const server = await serve({ protocol: 'smtp', security: 'direct', auth: 'login' })
    const link = await openMail(smtp, scope(server.port), { tlsPort: server.port })
    expect(link.start.toString()).toMatch(/^220 127\.0\.0\.1 ESMTP/)
    link.socket.destroy()
    const refusing = await serve({ protocol: 'smtp', security: 'direct', password: 'other' })
    const err = await refusal(openMail(smtp, scope(refusing.port), { tlsPort: refusing.port }))
    expect(err.code).toBe('MAIL_PASSWORD')
    expect(err.message).toContain('535 5.7.8')
  })
})

describe('openMail, the rules of a request', () => {
  it('sends a secret only to a server its hosts name: never contacted otherwise', async () => {
    const server = await serve({ protocol: 'imap', security: 'direct' })
    const err = await refusal(openMail(imap, scope(server.port, ['smtps://{{SMTP_SERVER}}']), { tlsPort: server.port }))
    expect(err.code).toBe('MAIL_REFUSED')
    expect(err.message).toContain('MAIL_PASSWORD only goes to')
    const elsewhere = await refusal(openMail({ ...imap, server: `127.0.0.1:${server.port + 1}` }, scope(server.port), { tlsPort: server.port }))
    expect(elsewhere.code).toBe('MAIL_REFUSED')
    expect(server.signIns).toEqual([])
  })

  it('never lets a secret decide the server, nor connects while the key fields are described', async () => {
    const values = scope(1)
    expect((await refusal(openMail({ ...imap, server: '{{MAIL_PASSWORD}}' }, values))).code).toBe('MAIL_REFUSED')
    expect((await refusal(openMail(imap, { ...values, origins: ['https://mail.example'] }))).code).toBe('MAIL_REFUSED')
  })

  it('says a key not entered yet', async () => {
    const values = scope(1)
    const err = await refusal(openMail(imap, { ...values, key: (name) => (name === 'MAIL_PASSWORD' ? undefined : values.key!(name)) }))
    expect(err.code).toBe('MAIL_NO_KEY')
  })

  it("never reaches Renshi's own ports, and a confined preview nothing of this computer", async () => {
    const server = await serve({ protocol: 'imap', security: 'direct' })
    setOwnPorts(() => [server.port])
    expect((await refusal(openMail(imap, scope(server.port), { tlsPort: server.port }))).message).toContain("Renshi's own port")
    setOwnPorts(() => [])
    const told: string[] = []
    const err = await refusal(openMail(imap, scope(server.port, undefined, { refuseLocal: (where) => told.push(where) }), { tlsPort: server.port }))
    expect(err.code).toBe('MAIL_REFUSED')
    expect(told).toHaveLength(1)
    expect(server.signIns).toEqual([])
  })

  it('takes a literal server and password with no key at all', async () => {
    const server = await serve({ protocol: 'imap', security: 'direct' })
    const link = await openMail({ protocol: 'imap', server: `127.0.0.1:${server.port}`, user: USER, password: PASSWORD }, undefined, { tlsPort: server.port })
    link.socket.destroy()
    expect(server.signIns).toHaveLength(1)
  })
})

describe('openMail, several accounts (SDK 1.6)', () => {
  const TWO = 'mara@two.example'
  /** A holder with two accounts: `1` on server `one`, `abcdefgh` on server `two`, each password toward its own server only. */
  async function twoAccounts(extra: Partial<FetchScope> = {}) {
    const one = await serve({ protocol: 'imap', security: 'direct' })
    const two = await serve({ protocol: 'imap', security: 'direct', user: TWO, password: 'pw-two' })
    const values: Record<string, string> = { MAIL_ADDRESS: TWO, MAIL_PASSWORD: 'pw-two', IMAP_SERVER: `127.0.0.1:${two.port}` }
    const second: FetchScope = { key: (name) => values[name], secret: (name) => name === 'MAIL_PASSWORD', hosts: () => ['imaps://{{IMAP_SERVER}}'] }
    const first = scope(one.port)
    const holder: FetchScope = { ...first, ...extra, account: (id) => (id === undefined || id === '1' ? first : id === 'abcdefgh' ? second : undefined) }
    return { one, two, holder }
  }

  it("never sends account 2's password toward account 1's server", async () => {
    const { one, two, holder } = await twoAccounts()
    const err = await refusal(openMail({ ...imap, server: `127.0.0.1:${one.port}`, account: 'abcdefgh' }, holder, { tlsPort: one.port }))
    expect(err.code).toBe('MAIL_REFUSED')
    expect(err.message).not.toContain('pw-two')
    expect(one.signIns).toEqual([])
    // Toward its own server, with its own keys.
    const link = await openMail({ ...imap, account: 'abcdefgh' }, holder, { tlsPort: two.port })
    link.socket.destroy()
    expect(link.user).toBe(TWO)
    expect(two.signIns).toEqual([{ user: TWO, password: 'pw-two' }])
  })

  it('signs in with the first account when none is named, or `1`', async () => {
    const { one, holder } = await twoAccounts()
    for (const account of [undefined, '1']) {
      const link = await openMail({ ...imap, ...(account && { account }) }, holder, { tlsPort: one.port })
      link.socket.destroy()
      expect(link.user).toBe(USER)
    }
    expect(one.signIns).toHaveLength(2)
  })

  it('refuses an account the holder does not have, or that is no account id, with MAIL_NO_KEY', async () => {
    const { one, two, holder } = await twoAccounts()
    for (const account of ['zzzzzzzz', 'not an id', '../1']) {
      expect((await refusal(openMail({ ...imap, account }, holder, { tlsPort: one.port }))).code).toBe('MAIL_NO_KEY')
    }
    // A scope with no accounts (a key's check) has only the first.
    expect((await refusal(openMail({ ...imap, account: 'abcdefgh' }, scope(one.port), { tlsPort: one.port }))).code).toBe('MAIL_NO_KEY')
    expect([...one.signIns, ...two.signIns]).toEqual([])
  })

  it("keeps the holder's reach for every account: a confined preview's reaches nothing of this computer", async () => {
    const told: string[] = []
    const { two, holder } = await twoAccounts({ refuseLocal: (where) => told.push(where) })
    expect((await refusal(openMail({ ...imap, account: 'abcdefgh' }, holder, { tlsPort: two.port }))).code).toBe('MAIL_REFUSED')
    expect(told).toHaveLength(1)
    expect(two.signIns).toEqual([])
  })
})
