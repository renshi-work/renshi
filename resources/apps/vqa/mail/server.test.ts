import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { rfc822, type FakeMailServer } from './fixtures/fake-imap'
import { MIGRATIONS, addMailbox, host, resetHost } from './fixtures/host'

// Renshi's module, Mail's IMAP client and Nodemailer's sending, as fakes: the rest of server.ts runs as it is.
vi.mock('@renshi/server', async () => (await import('./fixtures/host')).serverModule)
vi.mock('imapflow', async () => ({ ImapFlow: (await import('./fixtures/fake-imap')).FakeImapFlow }))
vi.mock('nodemailer', async (original) => {
  const real = await original<typeof import('nodemailer')>()
  const { host: state } = await import('./fixtures/host')
  return {
    ...real,
    createTransport: (options: Record<string, unknown>) =>
      options.getSocket ? { sendMail: async (mail: Record<string, unknown>) => void state.outbox.push({ mail }), close: () => undefined } : real.createTransport(options as never)
  }
})

const server = await import('./server')
const tools = await import('./mcp/mail')
const { dropImap } = await import('./imap')
const { threadOf, hash } = await import('./sync')
const { emailHtml, emailText } = await import('./compose')

const SAM = 'sam@harbourline.example'
const OPS = 'ops@quay.example'
const ALEKS = 'Aleksandra Wiśniewska <aleksandra@northwind.example>'
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 16, 9, minutes)).toUTCString()

const agent = (asked = false) => ({ caller: { kind: 'agent' as const, chat: 'chat-1' }, signal: new AbortController().signal, asked })
const page = { caller: { kind: 'page' as const }, signal: new AbortController().signal }
// What the agent reads of a tool's answer.
const said = async <R>(def: { forAgent?: (r: R) => { text: string } | Promise<{ text: string }> }, result: R) => (await def.forAgent!(result)).text

let first: FakeMailServer
let second: FakeMailServer

beforeEach(async () => {
  for (const a of host.accounts) dropImap(a.id, true)
  resetHost()
  first = addMailbox('1', SAM)
  second = addMailbox('b2c3d4e5', OPS)
  await first.append('INBOX', rfc822({ from: ALEKS, to: SAM, subject: 'Meridian arrival moved to Tuesday', id: 'm1@northwind.example', date: at(0), body: 'Hi Sam, the updated schedule is attached.' }))
  await first.append('Sent', rfc822({ from: `Sam <${SAM}>`, to: ALEKS, subject: 'Re: Meridian arrival moved to Tuesday', id: 'm2@harbourline.example', refs: 'm1@northwind.example', date: at(10), body: 'Tuesday works for berth 4.' }), ['\\Seen'])
  await first.append('INBOX', rfc822({ from: 'Payroll <payroll@harbourline.example>', to: SAM, subject: 'Payslip for November', id: 'p1@harbourline.example', date: at(20), body: 'Your payslip is ready.' }))
  // The same message sent to both mailboxes: two conversations.
  const both = rfc822({ from: 'Port notices <notices@port.example>', to: `${SAM}, ${OPS}`, subject: 'Berth 4 closed on Friday', id: 'n1@port.example', date: at(30), body: 'Maintenance all day.' })
  await first.append('INBOX', both)
  await second.append('INBOX', both)
  await second.append('INBOX', rfc822({ from: 'Nadia Haddad <nadia@quay-logistics.example>', to: OPS, cc: 'Tom <tom@quay-logistics.example>', subject: 'Crane 4 report', id: 'c1@quay.example', date: at(40), body: 'The report is attached.' }))
})

afterAll(() => host.client?.close())

const inbox = { box: 'inbox' } as const
const rows = async (place: object = inbox) => (await server.list(place as never)).rows
const threadOfSubject = async (subject: string, account?: string) => (await rows(account ? { box: 'inbox', account } : inbox)).find((r) => r.subject === subject)!.thread

describe('several mailboxes', () => {
  it('syncs each, lists every inbox together, and keeps the same message in two mailboxes as two conversations', async () => {
    expect(await server.sync()).toBeNull()
    const all = await rows()
    expect(all.map((r) => r.subject)).toEqual(['Crane 4 report', 'Berth 4 closed on Friday', 'Berth 4 closed on Friday', 'Payslip for November', 'Meridian arrival moved to Tuesday'])
    expect(all.map((r) => r.account)).toEqual(['b2c3d4e5', expect.any(String), expect.any(String), '1', '1'])
    const berth = all.filter((r) => r.subject === 'Berth 4 closed on Friday').sort((a, b) => (a.account! < b.account! ? 1 : -1))
    expect(berth.map((r) => r.account)).toEqual(['b2c3d4e5', '1'])
    expect(berth[0].thread).not.toBe(berth[1].thread)
    expect((await rows({ box: 'inbox', account: 'b2c3d4e5' })).map((r) => r.subject)).toEqual(['Crane 4 report', 'Berth 4 closed on Friday'])
    expect(server.folders().counts.inbox).toBe(5)
    expect(server.folders('1').counts.inbox).toBe(3)
    const conv = await server.conversation(berth[0].thread, inbox)
    expect(conv).toMatchObject({ account: 'b2c3d4e5', messages: [{ folder: 'Inbox' }] })
  })

  it('keeps the first mailbox’s v1 thread ids', async () => {
    await server.sync()
    const meridian = await threadOfSubject('Meridian arrival moved to Tuesday')
    // v1's: the root of its References, hashed alone.
    expect(meridian).toBe(hash('id:m1@northwind.example'))
    expect(threadOf({ messageId: 'x@y', refs: [], folder: 'INBOX', uid: 1 }, '1')).toBe(hash('id:x@y'))
    expect(threadOf({ messageId: 'x@y', refs: [], folder: 'INBOX', uid: 1 }, 'b2c3d4e5')).toBe(hash('b2c3d4e5~id:x@y'))
    expect((await server.conversation(meridian, inbox)).messages.map((m) => m.folder)).toEqual(['Inbox', 'Sent'])
  })

  it('syncs a mailbox whose password was refused apart, and tells it per mailbox', async () => {
    second.refuse = true
    const problem = await server.sync()
    expect(problem).toMatchObject({ kind: 'password', account: 'b2c3d4e5' })
    expect((await rows()).map((r) => r.account)).toEqual(['1', '1', '1'])
    const views = server.accountsView()
    expect(views.map((v) => [v.id, v.address, v.default, v.color])).toEqual([
      ['1', SAM, true, 0],
      ['b2c3d4e5', OPS, false, 1]
    ])
    expect(views[1].problem?.kind).toBe('password')
    await server.background.run()
    expect(host.sent.map((n) => n.id)).toEqual(['password:b2c3d4e5'])
    // One list for every mailbox's unread conversations.
    expect(host.synced.at(-1)!.map((n) => n.title)).toEqual(['Berth 4 closed on Friday', 'Payslip for November', 'Meridian arrival moved to Tuesday'])
  })

  it('notifies every inbox’s unread conversations in one list', async () => {
    await server.background.run()
    expect(host.synced.at(-1)!.map((n) => n.title)).toEqual(['Crane 4 report', 'Berth 4 closed on Friday', 'Berth 4 closed on Friday', 'Payslip for November', 'Meridian arrival moved to Tuesday'])
    expect(host.synced.at(-1)![0].item).toMatchObject({ meta: `Nadia Haddad · ${OPS}` })
  })

  it('answers from the message’s mailbox, starts a new one from the default, and never sends from a refused one', async () => {
    await server.sync()
    const crane = await server.conversation(await threadOfSubject('Crane 4 report', 'b2c3d4e5'), inbox)
    const reply = await server.startDraft('replyAll', crane.last!)
    expect(reply).toMatchObject({ account: 'b2c3d4e5', to: [{ address: 'nadia@quay-logistics.example' }], cc: [{ address: 'tom@quay-logistics.example' }] })
    expect((await server.startDraft('new')).account).toBe('1')
    server.setDefaultAccount('b2c3d4e5')
    expect((await server.startDraft('new')).account).toBe('b2c3d4e5')
    expect((await server.startDraft('new', undefined, '1')).account).toBe('1')
    await server.saveDraft({ ...reply, html: '<p>Thanks.</p><p></p><blockquote><p>Earlier</p></blockquote>' })
    await server.sendDraft(reply.id)
    const sent = host.outbox.at(-1)!.mail
    expect(sent.from).toBe(OPS)
    expect(sent.html).toContain('<p style="margin:0">Thanks.</p><p style="margin:0"><br></p><blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">')
    expect(second.subjects('Sent')).toEqual(['Re: Crane 4 report'])
    expect(first.subjects('Sent')).toEqual(['Re: Meridian arrival moved to Tuesday'])
    host.accounts[1].state = 'refused'
    const again = await server.startDraft('reply', crane.last!)
    await expect(server.sendDraft(again.id)).rejects.toThrow(`The password of ${OPS} was refused`)
  })

  it('forgets everything of a removed mailbox', async () => {
    await server.sync()
    const crane = await server.conversation(await threadOfSubject('Crane 4 report', 'b2c3d4e5'), inbox)
    await server.startDraft('reply', crane.last!)
    server.linkSession(crane.thread, 's1')
    server.setPrefs({ accounts: { b2c3d4e5: { name: 'Ops', signature: '' } }, defaultAccount: 'b2c3d4e5' })
    host.accounts.splice(1, 1)
    await server.onAccountRemoved('b2c3d4e5')
    expect((await rows()).every((r) => r.account === '1')).toBe(true)
    expect(server.openDrafts()).toEqual([])
    expect(server.sessionLinks()).toEqual([])
    expect(server.prefs()).toMatchObject({ accounts: {} })
    expect(server.prefs().defaultAccount).toBeUndefined()
  })
})

describe('a query on the servers', () => {
  it('counts every conversation it matches, and acts on them 500 messages a call with one Undo', async () => {
    for (let i = 0; i < 520; i++) await first.append('INBOX', rfc822({ from: 'Alerts <alerts@crane.example>', to: SAM, subject: `Crane alert ${i}`, id: `a${i}@crane.example`, date: at(60), body: 'Load over limit.' }))
    await server.sync({ box: 'inbox', account: '1' })
    const query = { place: { box: 'inbox' as const }, q: 'alert' }
    expect(await server.matchCount(query)).toBe(520)
    const except = [await threadOfSubject('Crane alert 7')]
    let step = await server.bulk(query, except, { kind: 'archive' })
    const steps = [step]
    while (step.cursor) steps.push((step = await server.bulk(query, except, { kind: 'archive' }, step.cursor)))
    expect(steps.map((s) => s.done)).toEqual([500, 519])
    expect(step).toMatchObject({ total: 519, said: '519 conversations archived' })
    expect(first.folder('Archive').messages).toHaveLength(519)
    await server.undo(step.undo!)
    expect(first.folder('Archive').messages).toHaveLength(0)
    expect(first.folder('INBOX').messages).toHaveLength(523)
  }, 60_000)
})

describe('the agent’s tools', () => {
  it('search, list the rest and read, as someone else’s words', async () => {
    await server.sync()
    expect(tools.search_mail).toMatchObject({ page: '/agent/list', untrusted: true, readOnly: true })
    const set = await tools.search_mail.run({ query: 'berth' }, agent())
    expect(set).toMatchObject({ kind: 'list', count: 2, title: '“berth” in Inbox' })
    expect(server.agentSet(set.id)!.items.map((i) => i.account).sort()).toEqual(['1', 'b2c3d4e5'])
    const text = await said(tools.search_mail, set)
    expect(text).toContain(`· Berth 4 closed on Friday · ${OPS} (unread)`)
    const rest = await tools.list_conversations.run({ query: { place: { box: 'inbox', account: '1' } }, offset: 1, limit: 1 }, agent())
    expect(rest).toMatchObject({ total: 3, offset: 1, rows: [{ subject: 'Payslip for November' }] })
    const read = await tools.read_conversation.run({ thread: await threadOfSubject('Meridian arrival moved to Tuesday') }, agent())
    expect(read.text).toContain('Tuesday works for berth 4.')
  })

  it('draft replies into each mailbox’s Drafts at once, recipients from the thread, and change one keeping its id', async () => {
    await server.sync()
    const crane = await threadOfSubject('Crane 4 report', 'b2c3d4e5')
    const meridian = await threadOfSubject('Meridian arrival moved to Tuesday', '1')
    const set = await tools.draft_replies.run(
      {
        replies: [
          { thread: crane, body: 'Thanks Nadia.\n\nI will read it today.', replyAll: true },
          { thread: meridian, body: '<p>See you <b>Tuesday</b><script>x()</script> <a href="javascript:x">here</a></p>', format: 'html' }
        ]
      },
      agent()
    )
    expect(set.kind).toBe('review')
    expect(second.subjects('Drafts')).toEqual(['Re: Crane 4 report'])
    expect(first.subjects('Drafts')).toEqual(['Re: Meridian arrival moved to Tuesday'])
    const [craneDraft, meridianDraft] = set.items.map((i) => server.draftOf(i.draft!)!)
    expect(craneDraft).toMatchObject({ account: 'b2c3d4e5', by: 'agent', revision: 1, to: [{ address: 'nadia@quay-logistics.example' }], cc: [{ address: 'tom@quay-logistics.example' }] })
    expect(craneDraft.previous).toBeUndefined()
    // The sender of the last message the user can answer, not the user's own reply.
    expect(meridianDraft.to.map((p) => p.address)).toEqual(['aleksandra@northwind.example'])
    expect(meridianDraft.html).toBe('<p>See you <b>Tuesday</b> <a>here</a></p>')
    // The agent cannot choose recipients: the input has no field for them.
    expect(Object.keys(tools.draft_replies.input.shape.replies.element.shape)).toEqual(['thread', 'body', 'format', 'replyAll'])

    const changed = await tools.update_draft.run({ draft: craneDraft.id, body: 'Thanks, Nadia.', revision: 1 }, agent())
    expect(changed).toMatchObject({ id: craneDraft.id, revision: 2, by: 'agent', previous: craneDraft.html, html: '<p>Thanks, Nadia.</p>' })
    expect(second.subjects('Drafts')).toEqual(['Re: Crane 4 report'])
    await expect(tools.update_draft.run({ draft: craneDraft.id, body: 'Again', revision: 1 }, agent())).rejects.toThrow('changed since revision 1')
    const reverted = await tools.review_step.run({ set: set.id, thread: crane, step: 'revert' }, page)
    expect(server.draftOf(reverted.items[0].draft!)).toMatchObject({ html: craneDraft.html, by: 'user', revision: 2 })
    expect(server.draftOf(craneDraft.id)!.previous).toBeUndefined()
    expect(await said(tools.review_status, await tools.review_status.run({}, agent()))).toContain('revision 2, last written by the user')
    // The user's saves keep the revision, and `by` and `previous` as the page gives them (Keep sends no previous).
    const again = await tools.update_draft.run({ draft: craneDraft.id, body: 'Thanks a lot, Nadia.', revision: 2 }, agent())
    const kept = await server.saveDraft({ ...again, by: 'user', previous: undefined, html: '<p>Thanks a lot, Nadia!</p>' })
    expect(kept).toMatchObject({ revision: 3, by: 'user', html: '<p>Thanks a lot, Nadia!</p>' })
    expect(kept.previous).toBeUndefined()

    const sentSet = await tools.send_reviewed.run({ set: set.id, thread: crane, draft: { ...kept, html: '<p>Sent as edited.</p>' } }, page)
    expect(host.outbox[0].mail.html).toContain('Sent as edited.')
    expect(sentSet.items.map((i) => i.state)).toEqual(['sent', 'open'])
    expect(host.outbox).toHaveLength(1)
    expect(second.subjects('Drafts')).toEqual([])
    expect((await tools.review_step.run({ set: set.id, thread: meridian, step: 'skip' }, page)).items[1].state).toBe('skipped')
  })

  it('wait for the user’s Confirm above 5 conversations, unless asked, then undo', async () => {
    for (let i = 0; i < 5; i++) await first.append('INBOX', rfc822({ from: 'Alerts <alerts@crane.example>', to: SAM, subject: `Crane alert ${i}`, id: `a${i}@crane.example`, date: at(60 + i), body: 'Load over limit.' }))
    await server.sync()
    const threads = (await rows({ box: 'inbox', account: '1' })).map((r) => r.thread)
    expect(threads).toHaveLength(8)
    const few = await tools.archive.run({ threads: threads.slice(0, 5) }, agent())
    expect(few).toMatchObject({ state: 'done', said: '5 conversations archived' })
    await tools.undo_action.run({ action: few.id }, page)
    expect(server.agentAction(few.id)!.state).toBe('undone')

    const many = await tools.archive.run({ threads }, agent())
    expect(many).toMatchObject({ state: 'pending', count: 8 })
    expect(many.first).toHaveLength(5)
    expect(await said(tools.archive, many)).toContain('Waiting for the user')
    expect(first.folder('Archive').messages).toHaveLength(0)
    const done = await tools.confirm_action.run({ action: many.id, confirm: true }, page)
    expect(done).toMatchObject({ state: 'done', said: '8 conversations archived' })
    expect(first.folder('INBOX').messages).toHaveLength(0)
    await tools.undo_action.run({ action: many.id }, page)
    expect(first.folder('INBOX').messages).toHaveLength(8)

    expect(await tools.mark_read.run({ threads }, agent(true))).toMatchObject({ state: 'done' })
    const cancelled = await tools.star.run({ threads }, agent())
    expect(await tools.confirm_action.run({ action: cancelled.id, confirm: false }, page)).toMatchObject({ state: 'cancelled' })
    await expect(tools.archive.run({ threads: ['nope'] }, agent())).rejects.toThrow('Mail has no conversation nope')
  })

  it('send only when the user is asked each time, and keep the pages’ buttons from the agent', () => {
    expect(tools.send_draft.asks).toBe('always')
    for (const name of ['confirm_action', 'undo_action', 'review_step', 'send_reviewed'] as const) expect(tools[name].visibility).toEqual(['app'])
    expect(tools.read_conversation.untrusted).toBe(true)
  })
})

describe('email-safe HTML', () => {
  it('writes margins on paragraphs, quotes and lists, and keeps empty lines', () => {
    expect(emailHtml('<p>Hi</p><p></p><p style="color: red">Red</p><ul><li>a</li></ul>')).toBe(
      '<p style="margin:0">Hi</p><p style="margin:0"><br></p><p style="margin:0;color: red">Red</p><ul style="margin:0;padding-left:1.5em"><li>a</li></ul>'
    )
  })

  it('sends a plain-text part beside it: lines, list items, links and quotes', () => {
    const html = emailHtml(
      '<p>Hi <strong>Rui</strong>,</p><p></p><p>See <a href="https://port.example/b4">the schedule</a> &amp; <a href="mailto:ops@quay.example">ops@quay.example</a>.</p><ol><li><p>Berth 4</p></li><li><p>Crane 2</p></li></ol><ul><li>Tuesday</li></ul><blockquote><p>Can we move it?</p><p>Thanks</p></blockquote><p>Sam<br>Harbourline</p>'
    )
    expect(emailText(html)).toBe(
      'Hi Rui,\n\nSee the schedule (https://port.example/b4) & ops@quay.example.\n1. Berth 4\n2. Crane 2\n- Tuesday\n> Can we move it?\n> Thanks\nSam\nHarbourline'
    )
  })
})

describe('the migration to several mailboxes', () => {
  it('keeps a v1 database’s rows and thread ids, all of them the first mailbox’s', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mail-migrations-'))
    try {
      const [init] = readdirSync(MIGRATIONS).sort()
      cpSync(join(MIGRATIONS, init), join(dir, init), { recursive: true })
      const client = new DatabaseSync(':memory:')
      migrate(drizzle({ client }), { migrationsFolder: dir })
      client.exec(`INSERT INTO folders (path, name, role, uid_validity, uid_next, complete) VALUES ('INBOX', 'Inbox', 'inbox', '7', 12, 1)`)
      client.exec(`INSERT INTO messages (folder, uid, message_id, thread, subject, from_json, date) VALUES ('INBOX', 11, 'm1@x', 'a1b2c3d4e5f6', 'Hello', '{"address":"a@x"}', 1)`)
      client.exec(`INSERT INTO drafts (id, draft, folder, uid, updated_at) VALUES ('d1', '{"kind":"new"}', 'Drafts', 3, 1)`)
      client.exec(`INSERT INTO thread_sessions (thread, session_id, linked_at) VALUES ('a1b2c3d4e5f6', 's1', 1)`)
      migrate(drizzle({ client }), { migrationsFolder: MIGRATIONS })
      expect(client.prepare('SELECT account, path, uid_validity AS v, uid_next AS n, complete FROM folders').all()).toEqual([{ account: '1', path: 'INBOX', v: '7', n: 12, complete: 1 }])
      expect(client.prepare('SELECT account, thread, uid FROM messages').all()).toEqual([{ account: '1', thread: 'a1b2c3d4e5f6', uid: 11 }])
      expect(client.prepare('SELECT account, revision, by, previous FROM drafts').all()).toEqual([{ account: '1', revision: 1, by: 'user', previous: null }])
      expect(client.prepare('SELECT account, thread FROM thread_sessions').all()).toEqual([{ account: '1', thread: 'a1b2c3d4e5f6' }])
      // The same path in another mailbox is its own row.
      client.exec(`INSERT INTO folders (account, path, name) VALUES ('b2', 'INBOX', 'Inbox')`)
      expect(() => client.exec(`INSERT INTO folders (account, path, name) VALUES ('b2', 'INBOX', 'Inbox')`)).toThrow(/UNIQUE/)
      client.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
