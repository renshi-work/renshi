import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ImapFlow } from 'imapflow'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildServer } from '../build/compile'
import { migrateApp } from '../data/migrations'
import { bundleServerHost } from './host-bundle'
import { openMail } from './mail'
import { startServerHost, type ServerHost } from './process'

/**
 * Mail's server.ts (resources/apps/vqa/mail) in a confined host, against a real Dovecot: only when RENSHI_DOVECOT says
 * where, `imap-port,smtp-port[,password]` on this computer, both offering STARTTLS (any user, that password), e.g. Dovecot 2.4 in Docker:
 *
 *   RENSHI_DOVECOT=41143,41587 [RENSHI_MAILPIT=48025] ELECTRON_RUN_AS_NODE=1 electron node_modules/vitest/vitest.mjs run src/features/apps/main/server/mail-app.test.ts
 *
 * Each run signs in as a new user, so its mailbox starts empty.
 */
const DOVECOT = process.env.RENSHI_DOVECOT
/** Mailpit's web port, when the Dovecot's submissions go there: what was delivered is compared with Sent. */
const MAILPIT = process.env.RENSHI_MAILPIT
const [IMAP_PORT, SMTP_PORT, PASSWORD = 's3cret "p\\a'] = (DOVECOT ?? '').split(',')
const USER = `sam.${Date.now().toString(36)}@harbourline.example`
const APP = join(import.meta.dirname, '../../../../../resources/apps/vqa/mail')

describe.skipIf(!DOVECOT || Number(process.versions.node.split('.')[0]) < 24)('Mail against Dovecot', () => {
  let root: string
  let host: ServerHost
  const values: Record<string, string> = {
    MAIL_ADDRESS: USER,
    MAIL_PASSWORD: PASSWORD,
    IMAP_SERVER: `127.0.0.1:${IMAP_PORT}`,
    SMTP_SERVER: `127.0.0.1:${SMTP_PORT}`
  }
  const scope = { key: (n: string) => values[n], secret: (n: string) => n === 'MAIL_PASSWORD', hosts: () => ['imaps://{{IMAP_SERVER}}', 'smtps://{{SMTP_SERVER}}'] }
  const call = <T>(name: string, ...args: unknown[]) => host.call([name], args) as Promise<T>

  /** A client of the test's own, to put mail in the mailbox as other people would. */
  async function direct(): Promise<ImapFlow> {
    const link = await openMail({ protocol: 'imap', server: '{{IMAP_SERVER}}', user: '{{MAIL_ADDRESS}}', password: '{{MAIL_PASSWORD}}' }, scope)
    link.socket.pause()
    const { Duplex } = await import('node:stream')
    const stream = new Duplex({
      read() {},
      write(chunk, _e, done) {
        link.socket.write(chunk, done)
      },
      final(done) {
        link.socket.end()
        done()
      }
    })
    stream.push(link.start)
    link.socket.on('data', (c: Buffer) => stream.push(c))
    link.socket.on('end', () => stream.push(null))
    link.socket.on('error', () => {})
    link.socket.resume()
    Object.assign(stream, { setKeepAlive: () => stream, setTimeout: () => stream, setNoDelay: () => stream, ref: () => stream, unref: () => stream })
    const flow = new ImapFlow({ host: 'mail', port: 993, secure: true, logger: false, transport: { connect: (_o: unknown, done: () => void) => (setImmediate(done), stream) } } as never)
    await flow.connect()
    return flow
  }

  const at = (minutes: number) => new Date(Date.UTC(2026, 11, 16, 9, minutes)).toUTCString()
  const message = (o: { from: string; to?: string; subject: string; id: string; refs?: string; date: string; body: string; type?: string; extra?: string }) =>
    [
      `From: ${o.from}`,
      `To: ${o.to ?? `Sam Okafor <${USER}>`}`,
      `Subject: ${o.subject}`,
      `Message-ID: <${o.id}>`,
      ...(o.refs ? [`In-Reply-To: <${o.refs.split(' ').pop()}>`, `References: ${o.refs.split(' ').map((r) => `<${r}>`).join(' ')}`] : []),
      `Date: ${o.date}`,
      'MIME-Version: 1.0',
      ...(o.extra ? [o.extra] : [`Content-Type: ${o.type ?? 'text/plain; charset=utf-8'}`]),
      '',
      o.body
    ].join('\r\n')

  beforeAll(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-mail-')))
    const entry = join(root, 'app-server-host.cjs')
    writeFileSync(entry, (await bundleServerHost(join(import.meta.dirname, 'host-entry.ts'))).code)
    const data = join(root, 'data')
    mkdirSync(data)
    expect(migrateApp(APP, data, false)).toBe(true)
    const server = await buildServer(APP)
    host = startServerHost({
      entry,
      execPath: process.execPath,
      tier: 'confined',
      server: server!,
      data,
      lists: () => ({ projects: [], sessions: [] }),
      fetch: async () => ({ status: 500, statusText: 'No', headers: {}, body: '' }),
      notify: () => {},
      output: () => {},
      mail: (req) => openMail(req, scope),
      mailServers: async () => ({ source: 'none' })
    })

    const flow = await direct()
    const folders = (await flow.list()).map((f) => f.path)
    expect(folders).toEqual(expect.arrayContaining(['INBOX', 'Sent', 'Drafts', 'Archive', 'Junk', 'Trash']))
    const aleks = 'Aleksandra Wiśniewska-Kowalczyk <aleksandra@northwind.example>'
    await flow.append('INBOX', message({ from: aleks, subject: 'Meridian arrival moved to Tuesday', id: 'm1@northwind.example', date: at(0), body: 'Hi Sam, the updated schedule is attached.' }))
    await flow.append('Sent', message({ from: `Sam Okafor <${USER}>`, to: aleks, subject: 'Re: Meridian arrival moved to Tuesday', id: 'm2@harbourline.example', refs: 'm1@northwind.example', date: at(10), body: 'Tuesday works for berth 4.' }), ['\\Seen'])
    await flow.append('INBOX', message({ from: aleks, subject: 'Re: Meridian arrival moved to Tuesday', id: 'm3@northwind.example', refs: 'm1@northwind.example m2@harbourline.example', date: at(20), body: 'Perfect, thank you both.' }))
    await flow.append(
      'INBOX',
      message({
        from: 'The Tideline Weekly <news@tideline.example>',
        subject: 'Issue 214',
        id: 'n1@tideline.example',
        date: at(30),
        type: 'text/html; charset=utf-8',
        body: '<html><body><p>Five harbour towns</p><img src="https://tideline.example/pixel.gif"><script>alert(1)</script></body></html>'
      })
    )
    await flow.append(
      'INBOX',
      message({
        from: 'Harbourline Payroll <payroll@harbourline.example>',
        subject: 'Payslip for November',
        id: 'p1@harbourline.example',
        date: at(40),
        extra: 'Content-Type: multipart/mixed; boundary="b1"',
        body: ['--b1', 'Content-Type: text/plain; charset=utf-8', '', 'Your payslip is attached.', '--b1', 'Content-Type: application/pdf; name="payslip.pdf"', 'Content-Disposition: attachment; filename="payslip.pdf"', 'Content-Transfer-Encoding: base64', '', Buffer.from('%PDF-1.4 fake').toString('base64'), '--b1--'].join('\r\n')
      })
    )
    await flow.append('INBOX', message({ from: '=?UTF-8?B?5L2Q6JekIOWBpQ==?= <sato@port.example>', subject: '=?UTF-8?B?5bK45aOB44Gu5LqI57SE44Gr44Gk44GE44Gm?=', id: 'j1@port.example', date: at(50), body: 'サム様 来週の岸壁の予約を一日延長できますでしょうか。' }))
    await flow.logout()
  }, 60_000)

  afterAll(async () => {
    host?.stop()
    if (root) rmSync(root, { recursive: true, force: true })
  })

  it('syncs the folders and lists the inbox by conversation, newest first', async () => {
    expect(await call('sync', { box: 'inbox' })).toBeNull()
    const folders = await call<{ counts: Record<string, number>; own: unknown[] }>('folders')
    expect(folders.counts.inbox).toBe(5)
    const page = await call<{ rows: { subject: string; people: string; count: number; unread: boolean; attachments: boolean; snippet: string }[] }>('list', { box: 'inbox' })
    expect(page.rows.map((r) => r.subject)).toEqual(['岸壁の予約について', 'Payslip for November', 'Issue 214', 'Meridian arrival moved to Tuesday'])
    const meridian = page.rows[3]
    expect(meridian).toMatchObject({ count: 3, unread: true, people: 'Aleksandra Wiśniewska-Kowalczyk, Sam' })
    expect(page.rows[1]).toMatchObject({ attachments: true, snippet: 'Your payslip is attached.' })
    expect(page.rows[0].people).toBe('佐藤 健')
  })

  it('opens a conversation with the user’s reply from Sent, and its bodies', async () => {
    const page = await call<{ rows: { thread: string; subject: string }[] }>('list', { box: 'inbox' })
    const thread = page.rows.find((r) => r.subject.includes('Meridian'))!.thread
    const conv = await call<{ messages: { id: number; mine: boolean; folder: string }[] }>('conversation', thread, { box: 'inbox' })
    expect(conv.messages.map((m) => [m.mine, m.folder])).toEqual([
      [false, 'Inbox'],
      [true, 'Sent'],
      [false, 'Inbox']
    ])
    const news = page.rows.find((r) => r.subject === 'Issue 214')!.thread
    const newsConv = await call<{ messages: { id: number }[] }>('conversation', news, { box: 'inbox' })
    const body = await call<{ html: string; remote: boolean }>('body', newsConv.messages[0].id)
    expect(body.remote).toBe(true)
    const text = await call<{ text: string }>('conversationText', thread, { box: 'inbox' })
    expect(text.text).toContain('Perfect, thank you both.')
    expect(text.text).toContain('Tuesday works for berth 4.')
  })

  it('downloads an attachment', async () => {
    const page = await call<{ rows: { thread: string; subject: string }[] }>('list', { box: 'inbox' })
    const conv = await call<{ messages: { id: number }[] }>('conversation', page.rows.find((r) => r.subject.startsWith('Payslip'))!.thread, { box: 'inbox' })
    const body = await call<{ attachments: { ref: string; name: string }[] }>('body', conv.messages[0].id)
    expect(body.attachments.map((a) => a.name)).toEqual(['payslip.pdf'])
    const got = await call<{ data: string }>('attachment', conv.messages[0].id, body.attachments[0].ref)
    expect(Buffer.from(got.data, 'base64').toString()).toBe('%PDF-1.4 fake')
  })

  it('archives, undoes, stars and reads', async () => {
    const page = await call<{ rows: { thread: string; subject: string }[] }>('list', { box: 'inbox' })
    const thread = page.rows.find((r) => r.subject === 'Issue 214')!.thread
    const done = await call<{ said: string; undo: string }>('act', { box: 'inbox' }, [thread], { kind: 'archive' })
    expect(done.said).toBe('Archived')
    expect((await call<{ rows: { thread: string }[] }>('list', { box: 'inbox' })).rows.some((r) => r.thread === thread)).toBe(false)
    expect((await call<{ rows: { thread: string }[] }>('list', { box: 'archive' })).rows.some((r) => r.thread === thread)).toBe(true)
    await call('undo', done.undo)
    expect((await call<{ rows: { thread: string }[] }>('list', { box: 'inbox' })).rows.some((r) => r.thread === thread)).toBe(true)
    await call('act', { box: 'inbox' }, [thread], { kind: 'star', star: true })
    await call('read', { box: 'inbox' }, thread)
    await call('sync', { box: 'inbox' })
    const row = (await call<{ rows: { thread: string; starred: boolean; unread: boolean }[] }>('list', { box: 'inbox' })).rows.find((r) => r.thread === thread)!
    expect(row).toMatchObject({ starred: true, unread: false })
    expect((await call<{ rows: unknown[] }>('list', { box: 'starred' })).rows).toHaveLength(1)
  })

  it('writes a reply, keeps it in Drafts, sends it and keeps it in Sent', async () => {
    const page = await call<{ rows: { thread: string; subject: string }[] }>('list', { box: 'inbox' })
    const thread = page.rows.find((r) => r.subject.includes('Meridian'))!.thread
    const conv = await call<{ last: number }>('conversation', thread, { box: 'inbox' })
    const draft = await call<{ id: string; to: { address: string }[]; subject: string }>('startDraft', 'reply', conv.last)
    expect(draft.to.map((p) => p.address)).toEqual(['aleksandra@northwind.example'])
    expect(draft.subject).toBe('Re: Meridian arrival moved to Tuesday')
    // Someone whose name has a comma: one recipient, not two.
    const withComma = { ...draft, cc: [{ name: 'Doe, Ann', address: 'ann.doe@northwind.example' }] }
    const saved = await call<{ saved: boolean }>('saveDraft', { ...withComma, html: '<p>Both plugs are free.</p>' }, { server: true })
    expect(saved.saved).toBe(true)
    // Two saves at once (the timer and closing the window) leave one copy.
    await Promise.all([1, 2].map(() => call('saveDraft', { ...withComma, html: '<p>Both plugs are free.</p>' }, { server: true })))
    expect((await call<{ counts: Record<string, number> }>('folders')).counts.drafts).toBe(1)
    const kinds = await call<Record<string, { to: { address: string }[]; subject: string }>>('draftKinds', conv.last)
    expect(kinds.reply.to.map((p) => p.address)).toEqual(['aleksandra@northwind.example'])
    expect(kinds.forward).toMatchObject({ to: [], subject: 'Fwd: Re: Meridian arrival moved to Tuesday' })
    await call('addAttachment', draft.id, 'plan.txt', 'text/plain', Buffer.from('berth 4').toString('base64'))
    // A save the page sent before the file was in keeps it.
    const resaved = await call<{ attachments: { name: string }[] }>('saveDraft', { ...withComma, html: '<p>Both plugs are free.</p>' })
    expect(resaved.attachments.map((a) => a.name)).toEqual(['plan.txt'])
    // Held for Undo, then sent: as if its time came.
    expect(await call('sendDraft', draft.id)).toMatchObject({ said: 'Sending', thread })
    await call('sendDue', Date.now() + 60_000)
    expect((await call<{ counts: Record<string, number> }>('folders')).counts.drafts).toBe(0)
    const after = await call<{ messages: { mine: boolean; folder: string }[] }>('conversation', thread, { box: 'inbox' })
    expect(after.messages.map((m) => m.folder)).toEqual(['Inbox', 'Sent', 'Inbox', 'Sent'])
    // The copy in Sent is the message that went: the same Message-ID, so a reply to it finds this conversation.
    const flow = await direct()
    const lock = await flow.getMailboxLock('Sent')
    let kept: string | undefined
    let cc: string | undefined
    try {
      for await (const m of flow.fetch('*', { envelope: true })) {
        kept = m.envelope?.messageId
        cc = m.envelope?.cc?.map((p) => `${p.name}|${p.address}`).join(';')
      }
    } finally {
      lock.release()
      await flow.logout()
    }
    expect(cc).toBe('Doe, Ann|ann.doe@northwind.example')
    if (MAILPIT) {
      const got = (await (await fetch(`http://127.0.0.1:${MAILPIT}/api/v1/messages?limit=1`)).json()) as { messages: { MessageID: string; Cc: { Name: string; Address: string }[] }[] }
      expect(`<${got.messages[0].MessageID}>`).toBe(kept)
      expect(got.messages[0].Cc).toEqual([{ Name: 'Doe, Ann', Address: 'ann.doe@northwind.example' }])
    }
  }, 30_000)

  it('opens a draft written elsewhere with its files', async () => {
    const flow = await direct()
    await flow.append(
      'Drafts',
      message({
        from: `Sam Okafor <${USER}>`,
        to: 'Nadia Haddad <nadia@quay-logistics.example>',
        subject: 'Crane 4',
        id: 'd1@harbourline.example',
        date: at(55),
        extra: 'Content-Type: multipart/mixed; boundary="b2"',
        body: ['--b2', 'Content-Type: text/plain; charset=utf-8', '', 'The report is attached.', '--b2', 'Content-Type: application/pdf; name="crane-4.pdf"', 'Content-Disposition: attachment; filename="crane-4.pdf"', 'Content-Transfer-Encoding: base64', '', Buffer.from('%PDF-1.4 crane').toString('base64'), '--b2--'].join('\r\n')
      }),
      ['\\Draft', '\\Seen']
    )
    await flow.logout()
    await call('sync', { box: 'drafts' })
    const row = (await call<{ rows: { thread: string; subject: string }[] }>('list', { box: 'drafts' })).rows.find((r) => r.subject === 'Crane 4')!
    const conv = await call<{ messages: { id: number }[] }>('conversation', row.thread, { box: 'drafts' })
    const draft = await call<{ id: string; to: { address: string }[]; attachments: { name: string; size: number }[] }>('draftFromMessage', conv.messages[0].id)
    expect(draft.to.map((p) => p.address)).toEqual(['nadia@quay-logistics.example'])
    expect(draft.attachments).toMatchObject([{ name: 'crane-4.pdf', size: 14 }])
    await call('discardDraft', draft.id)
  }, 30_000)

  it('searches on the server', async () => {
    const found = await call<{ rows: { subject: string }[]; searched: boolean }>('search', { box: 'inbox' }, 'reefer OR payslip')
    expect(found.searched).toBe(true)
    const words = await call<{ rows: { subject: string }[] }>('search', { box: 'inbox' }, 'payslip')
    expect(words.rows.map((r) => r.subject)).toEqual(['Payslip for November'])
  })

  it('checks the keys, and says which server refused', async () => {
    expect(await call('checkKeys')).toEqual({ ok: true, user: USER })
    values.MAIL_PASSWORD = 'wrong'
    const refused = await call<{ ok: boolean; key: string; line: string }>('checkKeys')
    values.MAIL_PASSWORD = PASSWORD
    expect(refused).toMatchObject({ ok: false, key: 'MAIL_PASSWORD', line: `127.0.0.1:${IMAP_PORT} did not accept this email and password.` })
  })
})

/**
 * Several mailboxes (Mail, next), against the same Dovecot: two users, each an account of one installation, each with
 * its own keys. The agent's tools run in `resources/apps/vqa/mail/server.test.ts` on a fake server.
 */
describe.skipIf(!DOVECOT || Number(process.versions.node.split('.')[0]) < 24)('Mail with two mailboxes against Dovecot', () => {
  let root: string
  let host: ServerHost
  const stamp = Date.now().toString(36)
  const users = { '1': `sam.${stamp}@harbourline.example`, b2: `ops.${stamp}@quay.example` } as Record<string, string>
  const valuesOf = (account: string): Record<string, string> => ({
    MAIL_ADDRESS: users[account],
    MAIL_PASSWORD: PASSWORD,
    IMAP_SERVER: `127.0.0.1:${IMAP_PORT}`,
    SMTP_SERVER: `127.0.0.1:${SMTP_PORT}`
  })
  const scopeOf = (account: string) => ({ key: (n: string) => valuesOf(account)[n], secret: (n: string) => n === 'MAIL_PASSWORD', hosts: () => ['imaps://{{IMAP_SERVER}}', 'smtps://{{SMTP_SERVER}}'] })
  let accounts = ['1', 'b2'].map((id, i) => ({ id, label: users[id], values: { MAIL_ADDRESS: users[id], IMAP_SERVER: `127.0.0.1:${IMAP_PORT}`, SMTP_SERVER: `127.0.0.1:${SMTP_PORT}` }, state: 'connected' as const, createdAt: i }))
  const call = <T>(name: string, ...args: unknown[]) => host.call([name], args) as Promise<T>

  async function append(account: string, folder: string, raw: string) {
    const link = await openMail({ protocol: 'imap', server: '{{IMAP_SERVER}}', user: '{{MAIL_ADDRESS}}', password: '{{MAIL_PASSWORD}}' }, scopeOf(account))
    const { Duplex } = await import('node:stream')
    const stream = new Duplex({
      read() {},
      write(chunk, _e, done) {
        link.socket.write(chunk, done)
      },
      final(done) {
        link.socket.end()
        done()
      }
    })
    stream.push(link.start)
    link.socket.on('data', (c: Buffer) => stream.push(c))
    link.socket.on('end', () => stream.push(null))
    link.socket.on('error', () => {})
    Object.assign(stream, { setKeepAlive: () => stream, setTimeout: () => stream, setNoDelay: () => stream, ref: () => stream, unref: () => stream })
    const flow = new ImapFlow({ host: 'mail', port: 993, secure: true, logger: false, transport: { connect: (_o: unknown, done: () => void) => (setImmediate(done), stream) } } as never)
    await flow.connect()
    await flow.append(folder, raw)
    await flow.logout()
  }

  const raw = (o: { from: string; to: string; subject: string; id: string; minutes: number; body: string }) =>
    [`From: ${o.from}`, `To: ${o.to}`, `Subject: ${o.subject}`, `Message-ID: <${o.id}>`, `Date: ${new Date(Date.UTC(2026, 11, 16, 9, o.minutes)).toUTCString()}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', o.body].join('\r\n')

  beforeAll(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-mail2-')))
    const entry = join(root, 'app-server-host.cjs')
    writeFileSync(entry, (await bundleServerHost(join(import.meta.dirname, 'host-entry.ts'))).code)
    const data = join(root, 'data')
    mkdirSync(data)
    expect(migrateApp(APP, data, false)).toBe(true)
    host = startServerHost({
      entry,
      execPath: process.execPath,
      tier: 'confined',
      server: (await buildServer(APP))!,
      data,
      lists: () => ({ projects: [], sessions: [], accounts }),
      fetch: async () => ({ status: 500, statusText: 'No', headers: {}, body: '' }),
      notify: () => {},
      output: () => {},
      // Each account's keys go to its own sign-in only.
      mail: (req) => openMail(req, scopeOf(req.account ?? '1')),
      mailServers: async () => ({ source: 'none' })
    })
    const both = raw({ from: 'Port notices <notices@port.example>', to: `${users['1']}, ${users.b2}`, subject: 'Berth 4 closed on Friday', id: `n1.${stamp}@port.example`, minutes: 0, body: 'Maintenance all day.' })
    await append('1', 'INBOX', both)
    await append('b2', 'INBOX', both)
    await append('b2', 'INBOX', raw({ from: 'Nadia <nadia@quay-logistics.example>', to: users.b2, subject: 'Crane 4 report', id: `c1.${stamp}@quay.example`, minutes: 10, body: 'The report is attached.' }))
    for (let i = 0; i < 12; i++) await append('1', 'INBOX', raw({ from: 'Alerts <alerts@crane.example>', to: users['1'], subject: `Crane alert ${i}`, id: `a${i}.${stamp}@crane.example`, minutes: 20 + i, body: 'Load over limit.' }))
  }, 60_000)

  afterAll(async () => {
    await host?.stop()
    if (root) rmSync(root, { recursive: true, force: true })
  })

  it('syncs both, lists every inbox, and keeps the same message in two mailboxes apart', async () => {
    expect(await call('sync')).toBeNull()
    const rows = (await call<{ rows: { subject: string; account: string; thread: string }[] }>('list', { box: 'inbox' })).rows
    const berth = rows.filter((r) => r.subject === 'Berth 4 closed on Friday')
    expect(berth.map((r) => r.account).sort()).toEqual(['1', 'b2'])
    expect(berth[0].thread).not.toBe(berth[1].thread)
    expect((await call<{ rows: unknown[] }>('list', { box: 'inbox', account: 'b2' })).rows).toHaveLength(2)
  })

  it('answers from the mailbox the message came to', async () => {
    const rows = (await call<{ rows: { subject: string; thread: string }[] }>('list', { box: 'inbox', account: 'b2' })).rows
    const conv = await call<{ last: number }>('conversation', rows.find((r) => r.subject === 'Crane 4 report')!.thread, { box: 'inbox' })
    const draft = await call<{ id: string; account: string }>('startDraft', 'reply', conv.last)
    expect(draft.account).toBe('b2')
    await call('saveDraft', { ...draft, html: '<p>Thanks.</p>' }, { server: true })
    expect((await call<{ counts: Record<string, number> }>('folders', 'b2')).counts.drafts).toBe(1)
    expect((await call<{ counts: Record<string, number> }>('folders', '1')).counts.drafts ?? 0).toBe(0)
    await call('sendDraft', draft.id)
    await call('sendDue', Date.now() + 60_000)
    expect((await call<{ rows: { subject: string }[] }>('list', { box: 'sent', account: 'b2' })).rows.map((r) => r.subject)).toEqual(['Re: Crane 4 report'])
  }, 30_000)

  it('counts what a search matches on the server, archives it in steps with one Undo', async () => {
    const query = { place: { box: 'inbox' }, q: 'alert' }
    expect(await call('matchCount', query)).toBe(12)
    let step = await call<{ cursor?: string; undo?: string; said?: string }>('bulk', query, [], { kind: 'archive' })
    while (step.cursor) step = await call('bulk', query, [], { kind: 'archive' }, step.cursor)
    expect(step.said).toBe('12 conversations archived')
    expect((await call<{ rows: unknown[] }>('list', { box: 'archive', account: '1' })).rows).toHaveLength(12)
    await call('undo', step.undo)
    await call('sync', { box: 'inbox', account: '1' })
    expect((await call<{ rows: { subject: string }[] }>('list', { box: 'inbox', account: '1' })).rows.filter((r) => r.subject.startsWith('Crane alert'))).toHaveLength(12)
  }, 30_000)

  it('forgets a removed mailbox', async () => {
    accounts = accounts.filter((a) => a.id !== 'b2')
    await call('onAccountRemoved', 'b2')
    const rows = (await call<{ rows: { account: string }[] }>('list', { box: 'inbox' })).rows
    expect(rows.every((r) => r.account === '1')).toBe(true)
  })
})
