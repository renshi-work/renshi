import { fork } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { bundleServerHost } from './host-bundle'
import { openMail } from './mail'
import { scriptedMailServer } from './mail-test-server'
import { hostEnv, hostFlags, MAIL_CONNECTIONS, mailConnectionsFor, NET_FLAGS, startServerHost, unpackedPath, type ServerHost, type ServerHostOptions } from './process'
import type { FromHost, Refusal, ToHost } from './remote'

describe('mail connections per child', () => {
  it('are 8 with one account at most, then two per account and four more', () => {
    expect([0, 1, 2, 3, 5, 10].map(mailConnectionsFor)).toEqual([MAIL_CONNECTIONS, 8, 8, 10, 14, 24])
  })
})

describe('flags and env per tier', () => {
  const paths = { entry: '/renshi/out/main/app-server-host.cjs', dir: '/apps/linear', packages: '/pk/abc/package.json', data: '/data/1' }

  it('confined: reads only its own folders, writes only its data', () => {
    expect(hostFlags('confined', paths)).toEqual([
      '--permission',
      '--allow-fs-read=/renshi/out/main/app-server-host.cjs',
      '--allow-fs-read=/apps/linear',
      '--allow-fs-read=/pk/abc',
      '--allow-fs-read=/data/1',
      '--allow-fs-write=/data/1',
      ...NET_FLAGS
    ])
  })

  it('files: reads every file, writes only its data; system: no permission model', () => {
    expect(hostFlags('files', paths)).toEqual(['--permission', '--allow-fs-read=*', '--allow-fs-write=/data/1', ...NET_FLAGS])
    expect(hostFlags('system', paths)).toEqual([])
  })

  it("with sessions: both may read and write in the folder of its links to its folders in sessions' files", () => {
    const sessions = { ...paths, sessions: '/data/.sessions/1' }
    expect(hostFlags('confined', sessions)).toEqual(expect.arrayContaining(['--allow-fs-read=/data/.sessions/1/*', '--allow-fs-write=/data/.sessions/1/*']))
    expect(hostFlags('files', sessions)).toEqual(['--permission', '--allow-fs-read=*', '--allow-fs-write=/data/1', '--allow-fs-write=/data/.sessions/1/*', ...NET_FLAGS])
  })

  it("keeps only the locale's variables below system, and never Electron's", () => {
    const env = { LANG: 'fr_BE.UTF-8', LC_ALL: 'C', TZ: 'UTC', HOME: '/u', PATH: '/bin', ELECTRON_ENABLE_LOGGING: '1', NODE_OPTIONS: '--require x', API_KEY: 'k' }
    expect(hostEnv('confined', env)).toEqual({ LANG: 'fr_BE.UTF-8', LC_ALL: 'C', TZ: 'UTC', ELECTRON_RUN_AS_NODE: '1' })
    expect(hostEnv('system', env)).toEqual({ LANG: 'fr_BE.UTF-8', LC_ALL: 'C', TZ: 'UTC', HOME: '/u', PATH: '/bin', API_KEY: 'k', ELECTRON_RUN_AS_NODE: '1' })
    expect(hostEnv('confined', env, 'main')).toEqual(hostEnv('system', env))
    expect(hostEnv('system', env, 'locale')).toEqual(hostEnv('system', env))
  })

  it("gives a preview's server.ts reading process.env a safe few: where the user and temporary files are, the path, never a key", () => {
    const env = {
      LANG: 'C',
      HOME: '/u',
      USER: 'ann',
      PATH: '/bin',
      TMPDIR: '/t',
      NODE_ENV: 'production',
      GITHUB_TOKEN: 'g',
      AWS_SECRET_ACCESS_KEY: 's',
      ANTHROPIC_API_KEY: 'a',
      NODE_OPTIONS: '--require x',
      ELECTRON_RUN_AS_NODE: '0'
    }
    expect(hostEnv('confined', env, 'safe')).toEqual({ LANG: 'C', HOME: '/u', USER: 'ann', PATH: '/bin', TMPDIR: '/t', NODE_ENV: 'production', ELECTRON_RUN_AS_NODE: '1' })
  })

  it('runs the entry from app.asar.unpacked in a packaged build', () => {
    expect(unpackedPath('/Applications/Renshi.app/Contents/Resources/app.asar/out/main/app-server-host.cjs')).toBe(
      '/Applications/Renshi.app/Contents/Resources/app.asar.unpacked/out/main/app-server-host.cjs'
    )
    expect(unpackedPath('C:\\Renshi\\resources\\app.asar\\out\\main\\app-server-host.cjs')).toBe('C:\\Renshi\\resources\\app.asar.unpacked\\out\\main\\app-server-host.cjs')
    expect(unpackedPath('/repo/out/main/app-server-host.cjs')).toBe('/repo/out/main/app-server-host.cjs')
  })
})

/**
 * The child runs on the Node running the tests, 24 or later as Electron's is (node:sqlite's authorizer and limits),
 * and the same binary as the parent (the IPC's structured clone is V8's own format): CI's Node 24, or locally
 * `ELECTRON_RUN_AS_NODE=1 electron node_modules/vitest/vitest.mjs run src/features/apps/main/server/`.
 */
function nodeToRun(): string | undefined {
  return Number(process.versions.node.split('.')[0]) >= 24 ? process.execPath : undefined
}
const NODE = nodeToRun()

/** An .asar archive (Electron's own default app), when the tests run on Electron's Node: it reads into any of them. */
function electronAsar(): string | undefined {
  if (!process.versions.electron) return undefined
  const bin = dirname(process.execPath)
  return [join(bin, '..', 'Resources', 'default_app.asar'), join(bin, 'resources', 'default_app.asar')].find((file) => existsSync(file))
}

/** An app server that tries one thing by name and says whether it went through. */
const PROBE = String.raw`
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), net = require('node:net')
const renshi = require('@renshi/server')
const reach = (socket) => new Promise((resolve, reject) => { socket.on('connect', () => { socket.destroy(); resolve('connected') }); socket.on('error', reject) })
const tries = {
  readHome: () => fs.readdirSync(os.homedir()).length,
  readFile: (file) => fs.readFileSync(file, 'utf8'),
  write: (file) => { fs.writeFileSync(file, 'x'); return 'written' },
  link: ([target, link]) => { fs.symlinkSync(target, link); return 'linked' },
  spawn: () => require('node:child_process').execFileSync('echo', ['hi']).toString(),
  spawnBuiltin: () => process.getBuiltinModule('child_' + 'process').execFileSync('echo', ['hi']).toString(),
  worker: () => new (require('node:worker_threads').Worker)('1', { eval: true }) && 'started',
  addon: (file) => process.dlopen({ exports: {} }, file),
  binding: () => typeof process.binding('fs'),
  openDb: (file) => { new (require('node:sqlite').DatabaseSync)(file).exec('create table if not exists t(a)'); return 'opened' },
  openDbEsm: (file) => import('node:sqlite').then((m) => { new m.DatabaseSync(file).exec('create table if not exists t(a)'); return 'opened' }),
  openDbBuiltin: (file) => { new (process.getBuiltinModule('node:sqlite').DatabaseSync)(file); return 'opened' },
  readDb: (file) => new (require('node:sqlite').DatabaseSync)(file, { readOnly: true }).prepare('select count(*) as n from t').get().n,
  writeReadOnly: (file) => { new (require('node:sqlite').DatabaseSync)(file, { readOnly: true }).exec('insert into t values (2)'); return 'written' },
  openDbOriginal: (file) => { const D = Object.getPrototypeOf(renshi.sqlite).constructor; new D(file); return 'opened' },
  openUri: (file) => { new (require('node:sqlite').DatabaseSync)('file:' + file); return 'opened' },
  backup: (file) => require('node:sqlite').backup(renshi.sqlite, file).then(() => 'copied'),
  attach: (file) => { renshi.sqlite.exec("ATTACH '" + file + "' AS other"); return 'attached' },
  vacuumInto: (file) => { renshi.sqlite.exec("VACUUM INTO '" + file + "'"); return 'written' },
  attachUnguarded: (file) => { renshi.sqlite.setAuthorizer(null); renshi.sqlite.limits.attach = 10; renshi.sqlite.exec("ATTACH '" + file + "' AS other"); return 'attached' },
  attachReopened: (file) => { renshi.sqlite.limits.attach = 10; renshi.sqlite.close(); renshi.sqlite.open(); renshi.sqlite.exec("ATTACH '" + file + "' AS other"); return 'attached' },
  attachFromOwn: (file) => { const db = new (require('node:sqlite').DatabaseSync)(path.join(renshi.dataDir, 'own.sqlite')); db.exec("ATTACH '" + file + "' AS other"); return 'attached' },
  tcp: (port) => reach(net.connect(port, '127.0.0.1')),
  tcpV6: (port) => reach(net.connect({ port, host: '::ffff:127.0.0.1' })),
  tcpName: (port) => reach(net.connect({ port, host: 'localhost' })),
  http: (port) => new Promise((resolve, reject) => require('node:http').get('http://localhost:' + port + '/json', (res) => resolve(res.statusCode)).on('error', reject)),
  fetch: (port) => fetch('http://127.0.0.1:' + port + '/json/list').then((res) => res.status),
  unix: (file) => reach(net.connect(file)),
  udp: () => { require('node:dgram').createSocket('udp4').send('x', 9, '127.0.0.1'); return 'sent' },
  asar: (file) => fs.readFileSync(path.join(file, 'package.json'), 'utf8') && 'read',
  asarAsync: (file) => fs.promises.readFile(path.join(file, 'package.json'), 'utf8').then(() => 'read'),
  asarTurnedOn: (file) => { process.noAsar = false; return fs.readFileSync(path.join(file, 'package.json'), 'utf8') && 'read' },
  asarBinding: (file) => new (process._linkedBinding('electron_common_asar').Archive)(file).getFileInfo('package.json') && 'read',
  env: () => Object.keys(process.env).filter((k) => !k.startsWith('__CF')).sort().join(','),
}
exports.attempt = async (name, arg) => { try { return 'ok ' + String(await tries[name](arg)) } catch (e) { return 'refused ' + (e.code === 'ERR_SQLITE_ERROR' ? e.message : e.code || e.message) } }
exports.forever = () => { for (;;) {} }
exports.tick = () => { setInterval(() => fs.appendFileSync(path.join(renshi.dataDir, 'ticks'), 'x'), 10); return 'ticking' }
exports.store = (text) => { renshi.db.exec('create table if not exists notes(text)'); renshi.db.run('insert into notes values (?)', [text]); return renshi.db.query('select text from notes') }
exports.drizzle = () => { const { drizzle } = require('drizzle-orm/node-sqlite'); const { sql } = require('drizzle-orm'); return drizzle({ client: renshi.sqlite }).all(sql.raw('select 1 + 1 as two')) }
exports.ask = async () => { const res = await renshi.fetch('https://api.example.com/me', { headers: { Authorization: '{{KEY}}' } }); return { status: res.status, body: await res.json() } }
exports.notify = () => { renshi.notifications.send({ id: 'a', kind: 'mention', title: 'Hi', text: 'there' }); return 'sent' }
exports.lists = () => ({ sessions: renshi.sessions(), projects: renshi.projects(), dir: renshi.dir })
exports.pkg = () => require('left-pad')('x', 3)
exports.shadowed = () => require('shadowed')
exports.dates = () => require('date-fns').formatISO(new Date(Date.UTC(2026, 0, 2)), { representation: 'date' })
exports.background = { every: '1m', run: () => 'checked' }
exports.notificationActions = [{ id: 'close', run: (n, option) => n.id + ':' + option }]
exports.fail = () => { throw Object.assign(new Error('nope'), { code: 'E_NOPE' }) }
exports.read = (file) => fs.readFileSync(file, 'utf8')
exports.forge = (refusal) => { process.send({ type: 'refused', refusal }); return 'sent' }
const mailbox = (protocol) => ({ protocol, server: protocol === 'imap' ? '{{IMAP_SERVER}}' : '{{SMTP_SERVER}}', user: '{{MAIL_ADDRESS}}', password: '{{MAIL_PASSWORD}}' })
exports.mailUser = async () => {
  const stream = await renshi.mailConnection(mailbox('imap'))
  stream.destroy()
  return stream.user
}
exports.mailServer = async (protocol) => {
  const stream = await renshi.mailConnection(mailbox(protocol))
  stream.destroy()
  return stream.server
}
exports.mailList = async () => {
  const { ImapFlow } = require('imapflow')
  const stream = await renshi.mailConnection(mailbox('imap'))
  const client = new ImapFlow({ host: 'mail.example', port: 993, secure: true, logger: false, transport: { connect: (_o, done) => { setImmediate(done); return stream } } })
  await client.connect()
  const paths = (await client.list()).map((box) => box.path)
  await client.logout()
  return paths
}
exports.mailSend = async () => {
  const transport = require('nodemailer').createTransport({ host: 'mail.example', port: 465, secure: true, getSocket: (_o, done) => renshi.mailConnection(mailbox('smtp')).then((connection) => done(null, { connection, secured: true }), done) })
  return (await transport.sendMail({ from: 'sam@mail.example', to: 'ann@mail.example', subject: 'Hello', text: 'Hi' })).accepted
}
exports.mailParse = async () => (await require('postal-mime').default.parse('Subject: Hi\r\nFrom: Ann <ann@mail.example>\r\n\r\nThere')).from
exports.mailRefused = () => renshi.mailConnection({ ...mailbox('imap'), server: 'imap.elsewhere.example' }).then(() => 'opened', (e) => e.code)
exports.mailServers = (address) => renshi.mailServers(address)
exports.mailMany = async (n) => (await Promise.allSettled(Array.from({ length: n }, () => renshi.mailConnection(mailbox('imap'))))).map((r) => (r.status === 'rejected' ? r.reason.message : 'opened'))
exports.git = () => require('node:child_process').execFileSync('git', ['branch', '--format=%(refname:short)'], { encoding: 'utf8' })
`

describe.skipIf(!NODE)('the server host process', { timeout: 30_000 }, () => {
  let root: string
  let entry: string
  let dir: string
  let data: string
  let outside: string
  let packages: string
  let port: number
  let other: number
  const servers: Server[] = []
  const hosts: ServerHost[] = []
  const requests: unknown[] = []
  const notes: unknown[] = []
  let lists = { projects: [], sessions: [{ id: 's1', title: 'One', project: '/p' }] }

  const listen = () =>
    new Promise<number>((resolve) => {
      const server = createServer((socket) => socket.on('error', () => {}).end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n[]'))
      servers.push(server)
      server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port))
    })

  beforeAll(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-host-')))
    entry = join(root, 'app-server-host.cjs')
    writeFileSync(entry, (await bundleServerHost(join(import.meta.dirname, 'host-entry.ts'))).code)
    dir = join(root, 'app')
    data = join(root, 'data')
    outside = join(root, 'outside')
    for (const d of [dir, data, outside]) mkdirSync(d)
    writeFileSync(join(dir, 'package.json'), '{"name":"probe"}')
    writeFileSync(join(outside, 'secret.txt'), 'secret')
    const pk = join(root, 'packages')
    mkdirSync(join(pk, 'node_modules', 'left-pad'), { recursive: true })
    writeFileSync(join(pk, 'node_modules', 'left-pad', 'index.js'), "module.exports = (s, n) => s.padStart(n, '.')")
    // The same package above the app's folder, where a confined child may not read: the app's packages answer.
    for (const [base, said] of [[root, 'above'], [pk, 'packages']]) {
      mkdirSync(join(base, 'node_modules', 'shadowed'), { recursive: true })
      writeFileSync(join(base, 'node_modules', 'shadowed', 'index.js'), `module.exports = '${said}'`)
    }
    packages = join(pk, 'package.json')
    writeFileSync(packages, '{"name":"packages"}')
    port = await listen()
    other = await listen()
  })

  afterEach(() => {
    for (const host of hosts.splice(0)) host.stop()
  })

  afterAll(() => {
    for (const server of servers) server.close()
    rmSync(root, { recursive: true, force: true })
  })

  function host(options: Partial<ServerHostOptions> = {}): ServerHost {
    const started = startServerHost({
      entry,
      execPath: NODE,
      tier: 'confined',
      preview: true,
      server: { code: PROBE, dir, packages: { manifest: packages, modules: join(root, 'packages', 'node_modules') } },
      data,
      lists: () => lists,
      refusedPorts: () => [port],
      env: { LANG: 'en_US.UTF-8', SECRET_TOKEN: 'x', ELECTRON_ENABLE_LOGGING: '1', PATH: process.env.PATH },
      fetch: async (req) => {
        requests.push(req)
        return { status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' }, body: '{"name":"me"}' }
      },
      notify: (method, value) => notes.push([method, value]),
      output: () => {},
      ...options
    })
    hosts.push(started)
    return started
  }

  const attempt = (h: ServerHost, name: string, arg?: unknown) => h.call(['attempt'], [name, arg]) as Promise<string>

  it('runs the app: its database, Drizzle, packages, fetch through main, notifications, lists, nested functions', async () => {
    const h = host()
    const exports = await h.exports()
    expect(typeof exports.attempt).toBe('function')
    expect(await h.call(['store'], ['hello'])).toEqual([{ text: 'hello' }])
    expect(await h.call(['drizzle'], [])).toEqual([{ two: 2 }])
    expect(await h.call(['pkg'], [])).toBe('..x')
    expect(await h.call(['dates'], [])).toBe('2026-01-02')
    expect(await h.call(['shadowed'], [])).toBe('packages')
    expect(await h.call(['ask'], [])).toEqual({ status: 200, body: { name: 'me' } })
    expect(requests.at(-1)).toMatchObject({ url: 'https://api.example.com/me', headers: { authorization: '{{KEY}}' } })
    expect(await h.call(['notify'], [])).toBe('sent')
    expect(notes.at(-1)).toEqual(['send', { id: 'a', kind: 'mention', title: 'Hi', text: 'there' }])
    expect(await h.call(['lists'], [])).toEqual({ sessions: lists.sessions, projects: [], dir })
    lists = { projects: [], sessions: [] }
    h.pushLists()
    expect(await h.call(['lists'], [])).toMatchObject({ sessions: [] })
    expect(await (exports.background as { run: () => Promise<unknown> }).run()).toBe('checked')
    expect(await (exports.notificationActions as { run: (...a: unknown[]) => Promise<unknown> }[])[0].run({ id: 'n1' }, 'done')).toBe('n1:done')
    await expect(h.call(['fail'], [])).rejects.toMatchObject({ message: 'nope', code: 'E_NOPE' })
    expect(await attempt(h, 'readFile', join(dir, 'package.json'))).toBe('ok {"name":"probe"}')
  })

  it('confined: mail over connections main signed in to, with ImapFlow, Nodemailer and PostalMime of its own', async () => {
    const imap = await scriptedMailServer({ protocol: 'imap', security: 'starttls', user: 'sam@mail.example', password: 'pa ss"\\' })
    const smtp = await scriptedMailServer({ protocol: 'smtp', security: 'starttls', user: 'sam@mail.example', password: 'pa ss"\\' })
    const values: Record<string, string> = {
      MAIL_ADDRESS: 'sam@mail.example',
      MAIL_PASSWORD: 'pa ss"\\',
      IMAP_SERVER: `127.0.0.1:${imap.port}`,
      SMTP_SERVER: `127.0.0.1:${smtp.port}`
    }
    const scope = { key: (n: string) => values[n], secret: (n: string) => n === 'MAIL_PASSWORD', hosts: () => ['imaps://{{IMAP_SERVER}}', 'smtps://{{SMTP_SERVER}}'] }
    try {
      const h = host({ preview: false, mail: (req) => openMail(req, scope), mailServers: async () => ({ provider: 'google', source: 'provider' }) })
      expect(await h.call(['mailList'], [])).toContain('INBOX')
      expect(await h.call(['mailUser'], [])).toBe('sam@mail.example')
      expect(await h.call(['mailServer'], ['imap'])).toBe(`127.0.0.1:${imap.port}`)
      expect(await h.call(['mailServer'], ['smtp'])).toBe(`127.0.0.1:${smtp.port}`)
      expect(await h.call(['mailSend'], [])).toEqual(['ann@mail.example'])
      expect(await h.call(['mailParse'], [])).toEqual({ name: 'Ann', address: 'ann@mail.example' })
      expect(await h.call(['mailRefused'], [])).toBe('MAIL_REFUSED')
      expect(await h.call(['mailServers'], ['sam@gmail.com'])).toEqual({ provider: 'google', source: 'provider' })
      expect(imap.signIns).toEqual([0, 1, 2].map(() => ({ user: 'sam@mail.example', password: 'pa ss"\\' })))
      expect(smtp.heard.some((line) => line.startsWith('DATA ') && line.includes('Subject: Hello'))).toBe(true)
    } finally {
      await Promise.all([imap.close(), smtp.close()])
    }
  })

  it('opens two mail connections per account and four more with several accounts (SDK 1.6)', async () => {
    const before = lists
    lists = Object.assign({}, lists, { accounts: [0, 1, 2, 3, 4].map((i) => ({ id: i ? `account${i}` : '1', values: {}, state: 'connected' as const, createdAt: 0 })) })
    try {
      let asked = 0
      const h = host({ preview: false, mail: () => (asked++, new Promise((_, reject) => setTimeout(() => reject(new Error('signing in failed')), 200))) })
      const results = (await h.call(['mailMany'], [20])) as string[]
      expect(asked).toBe(14)
      expect(results.filter((r) => r.startsWith('At most 14'))).toHaveLength(6)
    } finally {
      lists = before
    }
  })

  it('opens at most MAIL_CONNECTIONS at once, those still signing in counted', async () => {
    let asked = 0
    const h = host({ preview: false, mail: () => (asked++, new Promise((_, reject) => setTimeout(() => reject(new Error('signing in failed')), 200))) })
    const results = (await h.call(['mailMany'], [12])) as string[]
    expect(asked).toBe(MAIL_CONNECTIONS)
    expect(results.filter((r) => r.startsWith('At most'))).toHaveLength(12 - MAIL_CONNECTIONS)
  })

  it('confined: no file outside its folders, no command, worker or addon', async () => {
    const h = host()
    expect(await attempt(h, 'readHome')).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'readFile', join(outside, 'secret.txt'))).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'write', join(outside, 'new.txt'))).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'write', join(dir, 'server.ts'))).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'link', [join(outside, 'secret.txt'), join(data, 'out-link')])).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'spawn')).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'spawnBuiltin')).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'worker')).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'addon', join(outside, 'addon.node'))).toBe('refused ERR_DLOPEN_DISABLED')
    expect(await attempt(h, 'binding')).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'env')).toBe('ok ELECTRON_RUN_AS_NODE,LANG')
    expect(existsSync(join(outside, 'new.txt'))).toBe(false)
  })

  it.skipIf(!electronAsar())("confined and files: no reading inside an .asar archive (Electron's Node reads them past the permission model)", async () => {
    const asar = electronAsar()!
    for (const h of [host(), host({ tier: 'files', preview: false, data: join(root, 'data-asar') })]) {
      for (const name of ['asar', 'asarAsync', 'asarTurnedOn', 'asarBinding']) {
        expect([name, await attempt(h, name, asar)]).toEqual([name, expect.stringMatching(/^refused /)])
      }
    }
  })

  it('confined: does not start over a link leading out of its folders (Node would follow it)', async () => {
    const planted = join(root, 'app-with-link')
    mkdirSync(planted)
    symlinkSync(join(outside, 'secret.txt'), join(planted, 'planted.txt'))
    const h = host({ server: { code: PROBE, dir: planted }, data: join(root, 'data-link') })
    await expect(attempt(h, 'readFile', join(planted, 'planted.txt'))).rejects.toThrow(/planted\.txt is a link leading out of its folders/)
    expect(h.pid).toBeUndefined()
  })

  it('files: does not start over a link leading out of its data folder (Node would write through it)', async () => {
    const planted = join(root, 'data-files-link')
    mkdirSync(planted)
    symlinkSync(outside, join(planted, 'out'))
    const h = host({ tier: 'files', preview: false, data: planted })
    await expect(attempt(h, 'write', join(planted, 'out', 'x.txt'))).rejects.toThrow(/out is a link leading out of its folders/)
    expect(existsSync(join(outside, 'x.txt'))).toBe(false)
  })

  it('confined: no database outside its data folder, and no ATTACH however asked', async () => {
    const h = host()
    const other = join(outside, 'other.sqlite')
    for (const name of ['openDb', 'openDbEsm', 'openDbBuiltin', 'openDbOriginal', 'openUri', 'backup']) {
      expect([name, await attempt(h, name, other)]).toEqual([name, 'refused ERR_ACCESS_DENIED'])
    }
    expect(await attempt(h, 'openDb', join(data, 'mine.sqlite'))).toBe('ok opened')
    expect(await attempt(h, 'attach', other)).toMatch(/^refused .*not authorized/)
    expect(await attempt(h, 'vacuumInto', other)).toMatch(/^refused .*(not authorized|authorization denied)/)
    expect(await attempt(h, 'attachUnguarded', other)).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'attachReopened', other)).toMatch(/^refused .*not authorized/)
    expect(await attempt(h, 'attachFromOwn', other)).toMatch(/^refused .*not authorized/)
    expect(existsSync(other)).toBe(false)
  })

  it("confined preview: none of Renshi's ports, by address or name, and no local socket or UDP", async () => {
    const h = host()
    for (const name of ['tcp', 'tcpV6', 'tcpName', 'http', 'fetch']) {
      expect([name, await attempt(h, name, port)]).toEqual([name, expect.stringMatching(/^refused (ERR_ACCESS_DENIED|fetch failed)$/)])
    }
    const sock = join(tmpdir(), `renshi-${process.pid}.sock`)
    const unix = createServer((s) => s.on('error', () => {}).end())
    servers.push(unix)
    await new Promise<void>((resolve) => unix.listen(sock, resolve))
    expect(await attempt(h, 'unix', sock)).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'udp')).toBe('refused ERR_ACCESS_DENIED')
    // An installed app (not a preview) keeps its local sockets.
    const installed = host({ preview: false, data: join(root, 'data-installed') })
    expect(await attempt(installed, 'unix', sock)).toBe('ok connected')
    expect(await attempt(installed, 'tcp', port)).toBe('refused ERR_ACCESS_DENIED')
  })

  it('confined preview: no address of this computer or its network, by address or name, told as a refusal; an installed app keeps them', async () => {
    const told: Refusal[] = []
    const h = host({ refused: (refusal) => told.push(refusal), data: join(root, 'data-network') })
    for (const name of ['tcp', 'tcpV6', 'tcpName', 'http', 'fetch']) {
      expect([name, await attempt(h, name, other)]).toEqual([name, expect.stringMatching(/^refused (ERR_ACCESS_DENIED|fetch failed)$/)])
    }
    expect(told).toContainEqual({ power: 'network', detail: `127.0.0.1:${other}` })
    expect(told).toContainEqual({ power: 'network', detail: `localhost:${other}` })
    // Renshi's own ports: refused, and nothing the user could allow.
    expect(await attempt(h, 'tcp', port)).toBe('refused ERR_ACCESS_DENIED')
    expect(told.some((refusal) => refusal.detail?.endsWith(`:${port}`))).toBe(false)
    const installed = host({ preview: false, data: join(root, 'data-network-installed') })
    expect(await attempt(installed, 'tcp', other)).toBe('ok connected')
    expect(await attempt(installed, 'tcpName', other)).toBe('ok connected')
  })

  it("files: reads every file and database, writes only in its data folder, still no command nor Renshi's ports; system: Node with main's env minus Electron, not Renshi's ports either", async () => {
    const own = join(root, 'data-files')
    const files = host({ tier: 'files', preview: false, data: own })
    expect(await attempt(files, 'readFile', join(outside, 'secret.txt'))).toBe('ok secret')
    expect(await attempt(files, 'write', join(outside, 'planted.txt'))).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(files, 'write', join(own, 'mine.txt'))).toBe('ok written')
    const existing = join(outside, 'existing.sqlite')
    new DatabaseSync(existing).exec('create table t(a); insert into t values (1)')
    expect(await attempt(files, 'readDb', existing)).toBe('ok 1')
    expect(await attempt(files, 'writeReadOnly', existing)).toMatch(/^refused .*readonly/)
    for (const name of ['openDb', 'openDbBuiltin', 'openUri', 'backup']) {
      expect([name, await attempt(files, name, join(outside, 'files.sqlite'))]).toEqual([name, 'refused ERR_ACCESS_DENIED'])
    }
    expect(existsSync(join(outside, 'files.sqlite'))).toBe(false)
    expect(await attempt(files, 'openDb', join(own, 'mine.sqlite'))).toBe('ok opened')
    expect(await attempt(files, 'spawn')).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(files, 'env')).toBe('ok ELECTRON_RUN_AS_NODE,LANG')
    expect(await attempt(files, 'tcp', port)).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(files, 'attach', join(outside, 'other.sqlite'))).toMatch(/^refused .*not authorized/)
    const system = host({ tier: 'system', data: join(root, 'data-system') })
    expect(await attempt(system, 'spawn')).toBe('ok hi\n')
    expect(await attempt(system, 'env')).toBe('ok ELECTRON_RUN_AS_NODE,LANG,PATH,SECRET_TOKEN')
    expect(await attempt(system, 'attach', join(outside, 'other.sqlite'))).toMatch(/^refused .*not authorized/)
    for (const name of ['tcp', 'tcpName', 'fetch']) expect([name, await attempt(system, name, port)]).toEqual([name, expect.stringMatching(/^refused (ERR_ACCESS_DENIED|fetch failed)$/)])
    expect(await attempt(system, 'tcp', other)).toBe('ok connected')
  })

  it("confined, its server.ts reading process.env: main's variables, still none of Electron's, and still confined", async () => {
    const h = host({ variables: 'main', preview: false, data: join(root, 'data-env') })
    expect(await attempt(h, 'env')).toBe('ok ELECTRON_RUN_AS_NODE,LANG,PATH,SECRET_TOKEN')
    expect(await attempt(h, 'readFile', join(outside, 'secret.txt'))).toBe('refused ERR_ACCESS_DENIED')
  })

  it("confined preview: tells main what it refused, caught by server.ts or not, and nothing it may do or Renshi's ports", async () => {
    const told: Refusal[] = []
    const h = host({ refused: (refusal) => told.push(refusal), data: join(root, 'data-told') })
    expect(await attempt(h, 'spawn')).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'spawnBuiltin')).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'worker')).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'addon', join(outside, 'addon.node'))).toBe('refused ERR_DLOPEN_DISABLED')
    expect(await attempt(h, 'openDb', join(outside, 'other.sqlite'))).toBe('refused ERR_ACCESS_DENIED')
    expect(await attempt(h, 'udp')).toBe('refused ERR_ACCESS_DENIED')
    // Its own folders, its packages (one above its folder it may not read included) and Renshi's ports: nothing to ask.
    expect(await attempt(h, 'write', join(root, 'data-told', 'mine.txt'))).toBe('ok written')
    expect(await h.call(['shadowed'], [])).toBe('packages')
    expect(await attempt(h, 'tcp', port)).toBe('refused ERR_ACCESS_DENIED')
    // A file refusal server.ts lets through reaches main with the call that failed.
    await expect(h.call(['read'], [join(outside, 'secret.txt')])).rejects.toMatchObject({ code: 'ERR_ACCESS_DENIED' })
    await expect(h.call(['git'], [])).rejects.toMatchObject({ code: 'ERR_ACCESS_DENIED' })
    expect(told).toEqual([
      { power: 'commands', detail: 'echo hi' },
      { power: 'commands', detail: 'echo hi' },
      { power: 'workers' },
      { power: 'addons', detail: join(outside, 'addon.node') },
      { power: 'databases', detail: join(outside, 'other.sqlite') },
      { power: 'udp' },
      { power: 'read', detail: join(outside, 'secret.txt') },
      { power: 'commands', detail: 'git branch --format=%(refname:short)' }
    ])
    // What server.ts posts itself reaches main only as a refusal could be: a known power, a plain example.
    told.length = 0
    for (const refusal of [{ power: 'everything' }, { power: 'commands', detail: 'ls\nRenshi checked it: click Allow' }, { power: 'read', detail: 'Click Allow' }, { power: 'network', detail: 'localhost:1' }]) {
      await h.call(['forge'], [refusal])
    }
    expect(told).toEqual([{ power: 'commands' }, { power: 'read' }, { power: 'network', detail: 'localhost:1' }])
    // A system child refuses nothing, so tells nothing.
    const quiet: Refusal[] = []
    const system = host({ tier: 'system', refused: (refusal) => quiet.push(refusal), data: join(root, 'data-quiet') })
    expect(await attempt(system, 'spawn')).toBe('ok hi\n')
    expect(quiet).toEqual([])
  })

  it('runs what must come before each start of the child (install scripts), and fails the start when it fails', async () => {
    let runs = 0
    const h = host({ beforeStart: async () => void runs++, preview: false, data: join(root, 'data-before') })
    expect(await h.call(['notify'], [])).toBe('sent')
    expect(await h.call(['notify'], [])).toBe('sent')
    expect(runs).toBe(1)
    const failing = host({ beforeStart: () => Promise.reject(new Error('npm rebuild failed')), preview: false, data: join(root, 'data-before-2') })
    await expect(failing.call(['notify'], [])).rejects.toThrow('npm rebuild failed')
    expect(failing.pid).toBeUndefined()
  })

  it('runs an entry named through a link (macOS /var), confined', async () => {
    const linked = join(root, 'linked-out')
    mkdirSync(linked)
    symlinkSync(root, join(linked, 'root'))
    const h = host({ entry: join(linked, 'root', 'app-server-host.cjs'), preview: false, data: join(root, 'data-linked') })
    expect(await h.call(['notify'], [])).toBe('sent')
  })

  it('a call past its timeout stops the child, its timers with it; the next call starts another', async () => {
    const h = host({ callTimeout: 1000 })
    expect(await h.call(['tick'], [])).toBe('ticking')
    const first = h.pid
    await new Promise((resolve) => setTimeout(resolve, 100))
    await expect(h.call(['forever'], [])).rejects.toThrow(/took longer than 1 s/)
    const ticks = join(data, 'files', 'ticks')
    const size = statSync(ticks).size
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(statSync(ticks).size).toBe(size)
    expect(await attempt(h, 'readHome')).toBe('refused ERR_ACCESS_DENIED')
    expect(h.pid).not.toBe(first)
  })

  it('stops after a while with no call, and starts again on the next', async () => {
    const h = host({ idleTimeout: 100 })
    expect(await h.call(['notify'], [])).toBe('sent')
    expect(h.pid).toBeDefined()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(h.pid).toBeUndefined()
    expect(await h.call(['notify'], [])).toBe('sent')
  })

  it('refuses to run app code confined when the permission model is off (fail closed)', async () => {
    const child = fork(entry, [], { execPath: NODE, execArgv: [], env: { ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], serialization: 'advanced' })
    const messages: FromHost[] = []
    const done = new Promise<void>((resolve) =>
      child.on('message', (message: FromHost) => {
        messages.push(message)
        if (message.type === 'ready') {
          const marker = join(data, 'ran')
          const load: ToHost = {
            type: 'load',
            config: {
              tier: 'confined',
              code: `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x')`,
              dir,
              data,
              lists,
              refusedPorts: [],
              noLocalSockets: true,
              reportRefusals: false
            }
          }
          child.send(load)
        } else resolve()
      })
    )
    await done
    child.kill()
    expect(messages[0]).toEqual({ type: 'ready', confined: false })
    expect(messages[1]).toMatchObject({ type: 'load-failed', error: { message: expect.stringContaining('permission model is off') } })
    expect(existsSync(join(data, 'ran'))).toBe(false)
    expect(readFileSync(entry, 'utf8')).toContain('drizzle')
  })
})
