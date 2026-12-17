import net from 'node:net'
import tls from 'node:tls'

/**
 * A scripted IMAP or SMTP server for the tests (`mail.test.ts`, `process.test.ts`): just enough of each protocol for a
 * sign-in by main, then for ImapFlow and Nodemailer on the stream server.ts gets. Its certificate is its own (for
 * mail.example and this computer, until 2126).
 */

export const TEST_KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgBeIhEPJwzFrgGxKd
0LgIi3FvMhpah7VlvxFOhv7kx9ahRANCAARIIRhuj/4vZzR6rV7aoQCR//pO69bQ
XeSYvYpty1xPNXdnh1bN6sZNHjNok0P6SN2qsEbC8iMc+BVJ+u7g1+21
-----END PRIVATE KEY-----
`

export const TEST_CERT = `-----BEGIN CERTIFICATE-----
MIIBrjCCAVWgAwIBAgIUV/xRl8B4LeUxQLXbqp/Ejf9YEkEwCgYIKoZIzj0EAwIw
FzEVMBMGA1UEAwwMbWFpbC5leGFtcGxlMCAXDTI2MTIxNzExNTg0OFoYDzIxMjYx
MTIzMTE1ODQ4WjAXMRUwEwYDVQQDDAxtYWlsLmV4YW1wbGUwWTATBgcqhkjOPQIB
BggqhkjOPQMBBwNCAARIIRhuj/4vZzR6rV7aoQCR//pO69bQXeSYvYpty1xPNXdn
h1bN6sZNHjNok0P6SN2qsEbC8iMc+BVJ+u7g1+21o30wezAdBgNVHQ4EFgQUxxC/
jdARz5fsDTR8e7PqI85i800wHwYDVR0jBBgwFoAUxxC/jdARz5fsDTR8e7PqI85i
800wDwYDVR0TAQH/BAUwAwEB/zAoBgNVHREEITAfggxtYWlsLmV4YW1wbGWCCWxv
Y2FsaG9zdIcEfwAAATAKBggqhkjOPQQDAgNHADBEAiBtevHwIbqC3TWd2MHzr+IL
McQCrXiiQVA/7VlYfnTORgIgUK1vcD5csL8YezU1m6FJEqu0dXf775ARu8x28nM7
w3w=
-----END CERTIFICATE-----
`

export interface ScriptOptions {
  protocol: 'imap' | 'smtp'
  /** `direct`: TLS from the first byte; `starttls`: plain, offering STARTTLS; `none`: plain, offering nothing. */
  security: 'direct' | 'starttls' | 'none'
  user: string
  password: string
  /** IMAP: AUTH=PLAIN (with SASL-IR, or answering `+` first), or LOGIN only. SMTP: PLAIN or LOGIN. */
  auth?: 'plain' | 'plain-ir' | 'login'
  /** What a refused sign-in says (`NO …`, `535 …`). */
  refusal?: string
}

export interface ScriptedServer {
  port: number
  /** What was asked once signed in, one line each (SMTP's message as `DATA <bytes>`). */
  heard: string[]
  /** The sign-ins tried, as `user` / `password`. */
  signIns: { user: string; password: string }[]
  close(): Promise<void>
}

/** Lines and literals off a socket that may change under it (STARTTLS). */
class Reader {
  private buffer = Buffer.alloc(0)
  private wake?: () => void
  socket!: net.Socket
  closed = false

  attach(socket: net.Socket) {
    this.socket = socket
    socket.on('data', (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk])
      this.wake?.()
    })
    socket.on('close', () => {
      this.closed = true
      this.wake?.()
    })
    socket.on('error', () => {})
  }

  /** Hands the socket over to TLS: what it read is none (the client waits for the answer). */
  detach() {
    this.socket.removeAllListeners('data')
    this.socket.removeAllListeners('close')
  }

  private async until<T>(take: () => T | undefined): Promise<T | undefined> {
    for (;;) {
      const got = take()
      if (got !== undefined) return got
      if (this.closed) return undefined
      await new Promise<void>((resolve) => (this.wake = resolve))
    }
  }

  line(): Promise<string | undefined> {
    return this.until(() => {
      const at = this.buffer.indexOf('\r\n')
      if (at < 0) return undefined
      const line = this.buffer.subarray(0, at).toString('utf8')
      this.buffer = this.buffer.subarray(at + 2)
      return line
    })
  }

  bytes(n: number): Promise<Buffer | undefined> {
    return this.until(() => {
      if (this.buffer.length < n) return undefined
      const out = this.buffer.subarray(0, n)
      this.buffer = this.buffer.subarray(n)
      return out
    })
  }

  /** SMTP's DATA, up to the lone dot. */
  data(): Promise<string | undefined> {
    return this.until(() => {
      const at = this.buffer.indexOf('\r\n.\r\n')
      if (at < 0) return undefined
      const text = this.buffer.subarray(0, at).toString('utf8')
      this.buffer = this.buffer.subarray(at + 5)
      return text
    })
  }
}

const secured = (socket: net.Socket) => new tls.TLSSocket(socket, { isServer: true, key: TEST_KEY, cert: TEST_CERT })

/** IMAP strings of a LOGIN: quoted ones and literals (`{n}`, after a `+`). */
async function imapStrings(first: string, reader: Reader, write: (text: string) => void): Promise<string[]> {
  const out: string[] = []
  let rest = first
  for (;;) {
    rest = rest.trimStart()
    if (!rest) return out
    const literal = /^\{(\d+)\}$/.exec(rest)
    if (literal) {
      write('+ go on\r\n')
      out.push((await reader.bytes(Number(literal[1])))?.toString('utf8') ?? '')
      rest = (await reader.line()) ?? ''
      continue
    }
    const quoted = /^"((?:[^"\\]|\\.)*)"/.exec(rest)
    if (quoted) {
      out.push(quoted[1].replace(/\\(.)/g, '$1'))
      rest = rest.slice(quoted[0].length)
      continue
    }
    const atom = /^(\S+)/.exec(rest)!
    out.push(atom[1])
    rest = rest.slice(atom[0].length)
  }
}

function plainCredentials(encoded: string): { user: string; password: string } {
  const [, user = '', password = ''] = Buffer.from(encoded, 'base64').toString('utf8').split('\0')
  return { user, password }
}

async function imapSession(reader: Reader, options: ScriptOptions, server: ScriptedServer) {
  const write = (text: string) => reader.socket.write(text)
  let encrypted = options.security === 'direct'
  let signedIn = false
  const auth = options.auth ?? 'plain-ir'
  const caps = () =>
    [
      'IMAP4rev1',
      ...(!signedIn && !encrypted && options.security === 'starttls' ? ['STARTTLS', 'LOGINDISABLED'] : []),
      ...(!signedIn && (encrypted || options.security === 'none') && auth !== 'login' ? ['AUTH=PLAIN'] : []),
      ...(!signedIn && auth === 'plain-ir' ? ['SASL-IR'] : []),
      ...(signedIn ? ['IDLE', 'UIDPLUS', 'MOVE', 'SPECIAL-USE'] : [])
    ].join(' ')
  const signIn = (tag: string, user: string, password: string) => {
    server.signIns.push({ user, password })
    if (user === options.user && password === options.password) {
      signedIn = true
      write(`${tag} OK [CAPABILITY ${caps()}] Logged in\r\n`)
    } else write(`${tag} NO ${options.refusal ?? '[AUTHENTICATIONFAILED] Authentication failed.'}\r\n`)
  }
  write(`* OK [CAPABILITY ${caps()}] Scripted IMAP ready\r\n`)
  for (;;) {
    const line = await reader.line()
    if (line === undefined) return
    const [, tag = '', verb = '', rest = ''] = /^(\S+) (\S+) ?(.*)$/.exec(line) ?? []
    const command = verb.toUpperCase()
    if (signedIn) server.heard.push(`${command} ${rest}`.trim())
    if (command === 'CAPABILITY') write(`* CAPABILITY ${caps()}\r\n${tag} OK done\r\n`)
    else if (command === 'STARTTLS' && !encrypted) {
      write(`${tag} OK Begin TLS\r\n`)
      reader.detach()
      const socket = secured(reader.socket)
      reader.attach(socket)
      encrypted = true
    } else if (command === 'AUTHENTICATE' && !signedIn) {
      const [, ir] = /^PLAIN ?(.*)$/i.exec(rest) ?? []
      let encoded = ir
      if (!encoded) {
        write('+ \r\n')
        encoded = (await reader.line()) ?? ''
      }
      const { user, password } = plainCredentials(encoded)
      signIn(tag, user, password)
    } else if (command === 'LOGIN' && !signedIn) {
      const [user = '', password = ''] = await imapStrings(rest, reader, write)
      signIn(tag, user, password)
    } else if (command === 'LOGOUT') {
      write(`* BYE Bye\r\n${tag} OK done\r\n`)
      reader.socket.end()
      return
    } else if (!signedIn) write(`${tag} BAD Sign in first\r\n`)
    else if (command === 'LIST') write(`* LIST (\\HasNoChildren) "/" INBOX\r\n* LIST (\\HasNoChildren \\Sent) "/" Sent\r\n${tag} OK done\r\n`)
    else if (command === 'SELECT' || command === 'EXAMINE') write(`* 0 EXISTS\r\n* OK [UIDVALIDITY 7] ok\r\n* OK [UIDNEXT 1] ok\r\n* FLAGS (\\Seen \\Flagged)\r\n${tag} OK [READ-WRITE] done\r\n`)
    else if (command === 'ID') write(`* ID ("name" "scripted")\r\n${tag} OK done\r\n`)
    else if (command === 'NAMESPACE') write(`* NAMESPACE (("" "/")) NIL NIL\r\n${tag} OK done\r\n`)
    else write(`${tag} OK done\r\n`)
  }
}

async function smtpSession(reader: Reader, options: ScriptOptions, server: ScriptedServer) {
  const write = (text: string) => reader.socket.write(text)
  let encrypted = options.security === 'direct'
  let signedIn = false
  const auth = options.auth ?? 'plain'
  const ehlo = () =>
    [
      'scripted.example',
      ...(!encrypted && options.security === 'starttls' ? ['STARTTLS'] : []),
      ...(encrypted || options.security === 'none' ? [`AUTH ${auth === 'login' ? 'LOGIN' : 'PLAIN LOGIN'}`] : []),
      '8BITMIME',
      'SMTPUTF8'
    ]
  const signIn = (user: string, password: string) => {
    server.signIns.push({ user, password })
    if (user === options.user && password === options.password) {
      signedIn = true
      write('235 2.7.0 Accepted\r\n')
    } else write(`${options.refusal ?? '535 5.7.8 Authentication credentials invalid'}\r\n`)
  }
  write('220 scripted.example ESMTP ready\r\n')
  for (;;) {
    const line = await reader.line()
    if (line === undefined) return
    const [, verb = '', rest = ''] = /^(\S+) ?(.*)$/.exec(line) ?? []
    const command = verb.toUpperCase()
    if (signedIn && command !== 'DATA') server.heard.push(line)
    if (command === 'EHLO') {
      const lines = ehlo()
      write(lines.map((l, i) => `250${i === lines.length - 1 ? ' ' : '-'}${l}\r\n`).join(''))
    } else if (command === 'STARTTLS' && !encrypted) {
      write('220 2.0.0 Go ahead\r\n')
      reader.detach()
      reader.attach(secured(reader.socket))
      encrypted = true
    } else if (command === 'AUTH' && !signedIn) {
      const [mechanism = '', initial] = rest.split(' ')
      if (mechanism.toUpperCase() === 'PLAIN') {
        const { user, password } = plainCredentials(initial ?? '')
        signIn(user, password)
      } else {
        write('334 VXNlcm5hbWU6\r\n')
        const user = Buffer.from((await reader.line()) ?? '', 'base64').toString('utf8')
        write('334 UGFzc3dvcmQ6\r\n')
        const password = Buffer.from((await reader.line()) ?? '', 'base64').toString('utf8')
        signIn(user, password)
      }
    } else if (command === 'QUIT') {
      write('221 Bye\r\n')
      reader.socket.end()
      return
    } else if (!signedIn && command !== 'RSET' && command !== 'NOOP') write('530 5.7.0 Authentication required\r\n')
    else if (command === 'DATA') {
      write('354 Go ahead\r\n')
      const text = (await reader.data()) ?? ''
      server.heard.push(`DATA ${text}`)
      write('250 2.0.0 Queued as 1\r\n')
    } else write('250 2.0.0 OK\r\n')
  }
}

export async function scriptedMailServer(options: ScriptOptions): Promise<ScriptedServer> {
  const sockets = new Set<net.Socket>()
  const state: ScriptedServer = { port: 0, heard: [], signIns: [], close: async () => {} }
  const onSocket = (socket: net.Socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    const reader = new Reader()
    reader.attach(socket)
    void (options.protocol === 'imap' ? imapSession : smtpSession)(reader, options, state).catch(() => socket.destroy())
  }
  const server = options.security === 'direct' ? tls.createServer({ key: TEST_KEY, cert: TEST_CERT }, onSocket) : net.createServer(onSocket)
  server.on('tlsClientError', () => {})
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  state.port = (server.address() as net.AddressInfo).port
  state.close = () =>
    new Promise<void>((resolve) => {
      for (const socket of sockets) socket.destroy()
      server.close(() => resolve())
    })
  return state
}
