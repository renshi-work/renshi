import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import PostalMime from 'postal-mime'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rfc822, type FakeMailServer } from './fixtures/fake-imap'
import { MIGRATIONS, addMailbox, host, resetHost } from './fixtures/host'
import { htmlTree, signatureInput, type HtmlNode } from '../../../../src/renderer/src/editor/html-tree'

// Renshi's module, Mail's IMAP client and Nodemailer's sending, as fakes: the rest of server.ts runs as it is.
vi.mock('@renshi/server', async () => (await import('./fixtures/host')).serverModule)
vi.mock('imapflow', async () => ({ ImapFlow: (await import('./fixtures/fake-imap')).FakeImapFlow }))
vi.mock('nodemailer', async (original) => {
  const real = await original<typeof import('nodemailer')>()
  const { host: state } = await import('./fixtures/host')
  return {
    ...real,
    createTransport: (options: Record<string, unknown>) =>
      options.getSocket
        ? {
            sendMail: async (mail: Record<string, unknown>) => {
              if (state.smtpError) throw new Error(state.smtpError)
              state.outbox.push({ mail })
            },
            close: () => undefined
          }
        : real.createTransport(options as never)
  }
})

const server = await import('./server')
const tools = await import('./mcp/mail')
const { dropImap } = await import('./imap')
const { threadOf, hash, RELOCATION } = await import('./sync')
const { db } = await import('@renshi/server')
const { emailHtml, emailText } = await import('./compose')
const { htmlText, mailHtml } = await import('./text')
const { cleanSignature, migrateSignatures, signatureBlockHtml, splitSignatureBlock } = await import('./signature')
const { mailboxState } = await import('./format')
const { UNSHOWN_KEPT_MS } = await import('./signature-store')
const { REVIEW_SAVE_MS } = await import('./agent/data')

// A PNG of one pixel.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const SAM = 'sam@harbourline.example'
const OPS = 'ops@quay.example'
const ALEKS = 'Aleksandra Wiśniewska <aleksandra@northwind.example>'
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 16, 9, minutes)).toUTCString()

const agent = (asked = false) => ({ caller: { kind: 'agent' as const, chat: 'chat-1' }, signal: new AbortController().signal, asked })
const page = { caller: { kind: 'page' as const }, signal: new AbortController().signal }
// What the agent reads of a tool's answer.
const said = async <R>(def: { forAgent?: (r: R) => { text: string } | Promise<{ text: string }> }, result: R) => (await def.forAgent!(result)).text
// Every send is held for Undo: what is held goes now, as if its time came.
const flush = () => server.sendDue(Number.MAX_SAFE_INTEGER)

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
    expect(host.outbox).toHaveLength(0)
    await flush()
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
    server.setPrefs({ accounts: { b2c3d4e5: { name: 'Ops' } }, defaultAccount: 'b2c3d4e5' })
    host.accounts.splice(1, 1)
    await server.onAccountRemoved('b2c3d4e5')
    expect((await rows()).every((r) => r.account === '1')).toBe(true)
    expect(server.openDrafts()).toEqual([])
    expect(server.sessionLinks()).toEqual([])
    expect(server.prefs()).toMatchObject({ accounts: {} })
    expect(server.prefs().defaultAccount).toBeUndefined()
  })
})

describe('a mailbox’s name in Mail', () => {
  it('is kept per mailbox (the first one’s at the top, as v1’s fields), shown for it, and goes with it', async () => {
    server.setPrefs({ mailboxName: 'Work', accounts: { b2c3d4e5: { name: 'Ops desk', mailboxName: ' Quay ' } } })
    expect(server.prefs()).toMatchObject({ name: '', mailboxName: 'Work', accounts: { b2c3d4e5: { mailboxName: ' Quay ' } } })
    expect(server.accountsView().map((v) => [v.address, v.mailboxName, v.name])).toEqual([
      [SAM, 'Work', ''],
      [OPS, 'Quay', 'Ops desk']
    ])
    // Its texts say the name; the agent gets it with the address, and may name a mailbox by it.
    host.accounts[1].state = 'refused'
    await server.sync()
    const crane = await server.conversation(await threadOfSubject('Crane 4 report', 'b2c3d4e5'), inbox)
    const draft = await server.startDraft('reply', crane.last!)
    await expect(server.sendDraft(draft.id)).rejects.toThrow('The password of Quay was refused')
    host.accounts[1].state = 'connected'
    const listed = await said(tools.list_mailboxes, await tools.list_mailboxes.run({}, agent()))
    expect(listed).toContain(`## Work: ${SAM} (id 1)`)
    expect(listed).toContain(`## Quay: ${OPS} (id b2c3d4e5)`)
    const set = await tools.search_mail.run({ query: 'berth', mailbox: 'quay' }, agent())
    expect(server.agentSet(set.id)!.items.map((i) => i.account)).toEqual(['b2c3d4e5'])
    expect(await said(tools.search_mail, await tools.search_mail.run({ query: 'berth' }, agent()))).toContain('· Berth 4 closed on Friday · Quay (unread)')
    // Two mailboxes of one name: the agent names one by its address.
    server.setPrefs({ accounts: { b2c3d4e5: { name: '', mailboxName: 'work' } } })
    await expect(tools.search_mail.run({ query: 'berth', mailbox: 'Work' }, agent())).rejects.toThrow(`Several mailboxes are called "Work": name one by its address (Work (${SAM}), work (${OPS})).`)
    host.accounts.splice(1, 1)
    await server.onAccountRemoved('b2c3d4e5')
    expect(server.prefs().accounts).toEqual({})
    expect(server.accountsView()[0].mailboxName).toBe('Work')
  })
})

describe('a query on the servers', () => {
  it('counts every conversation it matches, and acts on them 500 messages a call with one Undo', async () => {
    for (let i = 0; i < 520; i++) await first.append('INBOX', rfc822({ from: 'Alerts <alerts@crane.example>', to: SAM, subject: `Crane alert ${i}`, id: `a${i}@crane.example`, date: at(60), body: 'Load over limit.' }))
    await server.sync({ box: 'inbox', account: '1' })
    const query = { place: { box: 'inbox' as const }, q: 'alert' }
    expect(await server.matchCount(query)).toBe(520)
    // Counting fetches nothing: the messages the copy lacks count one each.
    for (let i = 0; i < 3; i++) await first.append('INBOX', rfc822({ from: 'Alerts <alerts@crane.example>', to: SAM, subject: `Late alert ${i}`, id: `l${i}@crane.example`, date: at(70), body: 'Load over limit.' }))
    const copied = () => (host.client.prepare("SELECT count(*) AS n FROM messages WHERE account = '1'").get() as { n: number }).n
    const before = copied()
    expect(await server.matchCount(query)).toBe(523)
    expect(copied()).toBe(before)
    for (let i = 0; i < 3; i++) first.folder('INBOX').messages.pop()
    // Not copied here yet (the sync took the newest 200): known by its Message-ID, as the first mailbox names it.
    const except = [hash('id:a7@crane.example')]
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
    expect(meridianDraft.html).toBe('<p>See you <strong>Tuesday</strong> <a>here</a></p>')
    // The agent cannot choose recipients: the input has no field for them.
    expect(Object.keys(tools.draft_replies.input.shape.replies.element.shape)).toEqual(['thread', 'body', 'format', 'replyAll'])

    const changed = await tools.update_draft.run({ draft: craneDraft.id, body: 'Thanks, Nadia.', revision: 1 }, agent())
    expect(changed).toMatchObject({ id: craneDraft.id, revision: 2, by: 'agent', previous: craneDraft.html, html: '<p>Thanks, Nadia.</p>' })
    expect(second.subjects('Drafts')).toEqual(['Re: Crane 4 report'])
    await expect(tools.update_draft.run({ draft: craneDraft.id, body: 'Again', revision: 1 }, agent())).rejects.toThrow('changed since revision 1')
    // Revert is the user's change: a new revision too.
    const reverted = await tools.review_step.run({ set: set.id, thread: crane, step: 'revert' }, page)
    expect(server.draftOf(reverted.items[0].draft!)).toMatchObject({ html: craneDraft.html, by: 'user', revision: 3 })
    expect(server.draftOf(craneDraft.id)!.previous).toBeUndefined()
    expect(await said(tools.review_status, await tools.review_status.run({}, agent()))).toContain('revision 3, to nadia@quay-logistics.example; cc tom@quay-logistics.example, subject “Re: Crane 4 report”, last written by the user')
    // The user's saves keep `by` and `previous` as the page gives them (Keep sends no previous), and add a revision.
    const again = await tools.update_draft.run({ draft: craneDraft.id, body: 'Thanks a lot, Nadia.', revision: 3 }, agent())
    const kept = await server.saveDraft({ ...again, by: 'user', previous: undefined, html: '<p>Thanks a lot, Nadia!</p>' })
    expect(kept).toMatchObject({ revision: 5, by: 'user', html: '<p>Thanks a lot, Nadia!</p>' })
    expect(kept.previous).toBeUndefined()

    // Sent only at the revision the review shows: the user's save since makes 4 stale.
    await expect(tools.send_reviewed.run({ set: set.id, thread: crane, draft: kept.id, revision: 4 }, page)).rejects.toThrow('changed since it was shown')
    expect(host.outbox).toHaveLength(0)
    const heldSet = await tools.send_reviewed.run({ set: set.id, thread: crane, draft: { ...kept, html: '<p>Sent as edited.</p>' }, revision: 5 }, page)
    expect(heldSet.items[0]).toMatchObject({ state: 'open', sendAt: expect.any(Number) })
    await flush()
    expect(host.outbox[0].mail.html).toContain('Sent as edited.')
    const sentSet = server.agentSet(set.id)!
    expect(sentSet.items.map((i) => i.state)).toEqual(['sent', 'open'])
    expect(sentSet.items[0].sendAt).toBeUndefined()
    expect(host.outbox).toHaveLength(1)
    expect(second.subjects('Drafts')).toEqual([])
    expect((await tools.review_step.run({ set: set.id, thread: meridian, step: 'skip' }, page)).items[1].state).toBe('skipped')
  })

  it('show a review’s email by what was received: never the user’s draft or reply, nor their own address', async () => {
    // The user's reply in Sent, and a copy of another in the Inbox (from their bare address, as some servers file it).
    await first.append('INBOX', rfc822({ from: SAM, to: ALEKS, subject: 'Re: Meridian arrival moved to Tuesday', id: 'm3@harbourline.example', refs: 'm1@northwind.example', date: at(15), body: 'And berth 2 on Wednesday.' }))
    await server.sync()
    const meridian = await threadOfSubject('Meridian arrival moved to Tuesday', '1')
    const set = await tools.draft_replies.run({ replies: [{ thread: meridian, body: 'See you on Tuesday.' }] }, agent())
    await server.sync()
    // Mail's list names the conversation's latest, the user's own included.
    const row = (await rows({ box: 'inbox', account: '1' })).find((r) => r.thread === meridian)!
    expect(row.people).toContain(SAM)
    const item = server.agentSet(set.id)!.items[0]
    expect(item).toMatchObject({ people: 'Aleksandra Wiśniewska', snippet: 'Hi Sam, the updated schedule is attached.', at: Date.parse(at(0)) })
    // A search's set is Mail's list: as the rows say.
    const found = await tools.search_mail.run({ query: 'Meridian' }, agent())
    expect(server.agentSet(found.id)!.items[0].people).toBe(row.people)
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
    for (const name of ['confirm_action', 'undo_action', 'review_step', 'send_reviewed', 'undo_send'] as const) expect(tools[name].visibility).toEqual(['app'])
    expect(tools.read_conversation.untrusted).toBe(true)
  })
})

describe('what the agent writes and sends', () => {
  it('reads the agent’s HTML down to the editor’s tags, and sends a stored draft through the same list', async () => {
    // A tag split in two came out of the old single pass as a picture: here it is text.
    expect(mailHtml('Hi<<x>img src="https://evil.example/p?d=1">')).toBe('Hi&lt;img src="https://evil.example/p?d=1"&gt;')
    expect(mailHtml('<p onclick="x()">A <IMG SRC=https://evil.example/t.gif> <a href=" jav&#97;script:x">b</a> <a href="https://port.example/?a=1&amp;b=2" target="_blank">c</a></p>')).toBe(
      '<p>A  <a>b</a> <a href="https://port.example/?a=1&amp;b=2">c</a></p>'
    )
    expect(mailHtml('<span style="color: #c00; background: url(https://evil.example)">red</span><style>p{}</style><h2>T</h2>')).toBe('<span style="color: #c00">red</span><h2>T</h2>')
    await server.sync()
    const meridian = await threadOfSubject('Meridian arrival moved to Tuesday', '1')
    const set = await tools.draft_replies.run({ replies: [{ thread: meridian, body: 'Hi<<x>img src="https://evil.example/p?d=1">', format: 'html' }] }, agent())
    const draft = server.draftOf(set.items[0].draft!)!
    expect(draft.html).not.toContain('<img')
    // A draft stored with more than the editor keeps (written before, or elsewhere) goes as the editor shows it.
    await server.saveDraft({ ...draft, html: '<p>Fine<img src="https://evil.example/t.gif"></p><div hidden>secret</div>' })
    await tools.review_step.run({ set: set.id, thread: meridian, step: 'keep' }, page)
    const now = server.draftOf(draft.id)!
    await tools.send_draft.run({ draft: draft.id, to: ['aleksandra@northwind.example'], subject: now.subject, revision: now.revision! }, agent(true))
    await flush()
    const sent = host.outbox.at(-1)!.mail
    expect(sent.html).not.toMatch(/<img|hidden/)
    expect(sent.html).toContain('<p style="margin:0">Fine</p><p style="margin:0">secret</p>')
  })

  it('sends a draft only as the agent restated it, and never one still open in a review', async () => {
    await server.sync()
    const crane = await threadOfSubject('Crane 4 report', 'b2c3d4e5')
    const set = await tools.draft_replies.run({ replies: [{ thread: crane, body: 'Thanks.', replyAll: true }] }, agent())
    const id = set.items[0].draft!
    const facts = { draft: id, to: ['nadia@quay-logistics.example', 'tom@quay-logistics.example'], subject: 'Re: Crane 4 report', revision: 1 }
    expect(Object.keys(tools.send_draft.input.shape)).toEqual(['draft', 'to', 'subject', 'revision'])
    await expect(tools.send_draft.run(facts, agent(true))).rejects.toThrow('open in the review')
    await tools.review_step.run({ set: set.id, thread: crane, step: 'skip' }, page)
    await expect(tools.send_draft.run({ ...facts, to: ['nadia@quay-logistics.example'] }, agent(true))).rejects.toThrow('goes to nadia@quay-logistics.example, tom@quay-logistics.example')
    await expect(tools.send_draft.run({ ...facts, subject: 'Re: Crane' }, agent(true))).rejects.toThrow('subject is “Re: Crane 4 report”')
    // The user changed it after the agent read it: refused, read again.
    await server.saveDraft({ ...server.draftOf(id)!, by: 'user', html: '<p>Thanks, Nadia.</p>' })
    await expect(tools.send_draft.run(facts, agent(true))).rejects.toThrow('changed since revision 1')
    await expect(tools.update_draft.run({ draft: id, body: 'Thanks!', revision: 1 }, agent())).rejects.toThrow('the user changed it')
    expect(host.outbox).toHaveLength(0)
    expect(await tools.send_draft.run({ ...facts, to: ['TOM@quay-logistics.example', 'nadia@quay-logistics.example'], revision: 2 }, agent(true))).toMatchObject({ said: 'Sending', seconds: 10 })
    await flush()
    expect(host.outbox).toHaveLength(1)
  })

  it('read the chat pages’ data through readOnly page tools only', async () => {
    await server.sync()
    const set = await tools.search_mail.run({ query: 'berth' }, agent())
    for (const name of ['page_set', 'page_action', 'page_draft', 'page_conversation', 'page_body', 'page_mailboxes', 'page_prefs'] as const) {
      expect(tools[name]).toMatchObject({ readOnly: true, visibility: ['app'] })
    }
    expect((await tools.page_set.run({ set: set.id }, page))!.items).toHaveLength(2)
    expect(await tools.page_draft.run({ draft: 'gone' }, page)).toBeNull()
    expect((await tools.page_mailboxes.run({}, page)).map((v) => v.id)).toEqual(['1', 'b2c3d4e5'])
    // The review saves soon after a key: a chat page's own write is refused 5 s after the user's last one.
    expect(REVIEW_SAVE_MS).toBeLessThanOrEqual(1000)
  })
})

describe('undo after Send', () => {
  afterEach(() => vi.useRealTimers())
  // Only the timers and the clock: the fake mail servers' own waits stay real.
  const fakeTime = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })

  /** A reply to Nadia from the second mailbox, written and kept in its Drafts. */
  async function written(html = '<p>Thanks, Nadia.</p>') {
    await server.sync()
    const crane = await server.conversation(await threadOfSubject('Crane 4 report', 'b2c3d4e5'), inbox)
    const draft = await server.startDraft('reply', crane.last!)
    return server.saveDraft({ ...draft, html }, { server: true })
  }

  it('holds it for the chosen delay, locked, and sends it when the time comes', async () => {
    server.setPrefs({ undoSend: 5 })
    const draft = await written()
    fakeTime()
    const held = await server.sendDraft(draft.id)
    expect(held).toMatchObject({ said: 'Sending', draft: draft.id, seconds: 5, sendAt: Date.now() + 5000, thread: draft.thread })
    expect(server.draftOf(draft.id)!.sendAt).toBe(held.sendAt)
    // Every change is refused while it waits, whoever asks.
    const lock = 'This message is being sent: undo it first.'
    await expect(server.saveDraft({ ...draft, html: '<p>Later.</p>' })).rejects.toThrow(lock)
    await expect(server.sendDraft(draft.id)).rejects.toThrow(lock)
    await expect(server.discardDraft(draft.id)).rejects.toThrow(lock)
    expect(() => server.addAttachment(draft.id, 'a.txt', 'text/plain', 'YQ==')).toThrow(lock)
    await expect(tools.update_draft.run({ draft: draft.id, body: 'Changed.', revision: draft.revision! }, agent())).rejects.toThrow(lock)
    // Its copy in Drafts says so, in the list and in its conversation.
    const row = (await rows({ box: 'drafts', account: 'b2c3d4e5' }))[0]
    expect(row).toMatchObject({ draft: true, sending: true })
    expect((await server.conversation(row.thread, inbox)).messages.find((m) => m.draft)).toMatchObject({ sending: true })

    await vi.advanceTimersByTimeAsync(4999)
    expect(host.outbox).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    // The timer's send, as it runs: out of the database once it went, then out of Drafts.
    await server.sendDue()
    expect(host.outbox).toHaveLength(1)
    expect(host.outbox[0].mail.html).toContain('Thanks, Nadia.')
    expect(server.draftOf(draft.id)).toBeUndefined()
    await vi.waitFor(() => expect(second.subjects('Drafts')).toEqual([]))
    expect(second.subjects('Sent')).toEqual(['Re: Crane 4 report'])
    expect(() => server.undoSend(draft.id)).toThrow('It was already sent.')
  })

  it('takes it back with Undo, unchanged and unlocked, and sends nothing', async () => {
    const draft = await written()
    fakeTime()
    const held = await server.sendDraft(draft.id)
    expect(held.seconds).toBe(10)
    const back = server.undoSend(draft.id)
    expect(back).toMatchObject({ id: draft.id, html: draft.html, revision: draft.revision, to: draft.to })
    expect(back.sendAt).toBeUndefined()
    await vi.advanceTimersByTimeAsync(60_000)
    await server.sendDue()
    expect(host.outbox).toHaveLength(0)
    expect((await server.saveDraft({ ...back, html: '<p>Thanks a lot.</p>' })).html).toBe('<p>Thanks a lot.</p>')
    // Sent again, it waits again.
    await server.sendDraft(draft.id)
    await vi.advanceTimersByTimeAsync(10_000)
    await server.sendDue()
    expect(host.outbox[0].mail.html).toContain('Thanks a lot.')
  })

  it('sends at the next start what was held when the app quit, and times the others', async () => {
    const overdue = await written()
    const crane = await server.conversation(overdue.thread!, inbox)
    const later = await server.saveDraft({ ...(await server.startDraft('new', undefined, '1')), to: [{ address: 'rui@port.example' }], subject: 'Berth plan', html: '<p>Plan.</p>' })
    expect(crane.messages.length).toBeGreaterThan(0)
    // Held by a process gone since: no timer of this one knows them.
    fakeTime()
    const hold = host.client.prepare('UPDATE drafts SET send_at = ? WHERE id = ?')
    hold.run(Date.now() - 60_000, overdue.id)
    hold.run(Date.now() + 3000, later.id)
    // The minute's check starts them, without waiting for them.
    await server.background.run()
    await vi.waitFor(() => expect(host.outbox.map((o) => o.mail.subject)).toEqual(['Re: Crane 4 report']))
    expect(server.draftOf(later.id)!.sendAt).toBeDefined()
    await vi.advanceTimersByTimeAsync(3000)
    await server.sendDue()
    expect(host.outbox.map((o) => o.mail.subject)).toEqual(['Re: Crane 4 report', 'Berth plan'])
  })

  it('brings a send that failed back to Drafts, unlocked, saying why', async () => {
    const draft = await written()
    host.smtpError = 'smtp.b2c3d4e5.example refused the message: 552 Mailbox full'
    await server.sendDraft(draft.id)
    await flush()
    expect(host.outbox).toHaveLength(0)
    const back = server.draftOf(draft.id)!
    expect(back.sendAt).toBeUndefined()
    expect(back.sendError).toBe(host.smtpError)
    expect(second.subjects('Drafts')).toEqual(['Re: Crane 4 report'])
    expect(host.sent.at(-1)).toMatchObject({ id: `unsent:${draft.id}`, kind: 'unsent', title: 'Not sent from ops@quay.example', page: `/inbox/${draft.thread}` })
    expect(host.sent.at(-1)!.text).toContain('Re: Crane 4 report: smtp.b2c3d4e5.example refused the message')
    expect(server.notificationKinds.unsent).toBeDefined()
    // Changed, the error goes; sent again, it goes.
    host.smtpError = undefined
    expect((await server.saveDraft({ ...back, html: '<p>Again.</p>' })).sendError).toBeUndefined()
    await server.sendDraft(draft.id)
    await flush()
    expect(host.outbox).toHaveLength(1)
    // A mailbox refused in the delay: not sent either.
    const another = await server.saveDraft({ ...(await server.startDraft('new', undefined, '1')), to: [{ address: 'rui@port.example' }], subject: 'Plan', html: '<p>Plan.</p>' })
    await server.sendDraft(another.id)
    host.accounts[0].state = 'refused'
    await flush()
    expect(server.draftOf(another.id)!.sendError).toContain(`The password of ${SAM} was refused`)
    expect(host.sent.at(-1)).toMatchObject({ id: `unsent:${another.id}`, page: '/drafts' })
  })

  /** The fake server's appends to `folder` wait until `release`d (a copy in Sent, or in Drafts, going slowly). */
  function slowAppend(server: FakeMailServer, folder: string) {
    let release = () => undefined as void
    const waiting = new Promise<void>((resolve) => (release = resolve))
    const append = server.append.bind(server)
    vi.spyOn(server, 'append').mockImplementation(async (path, raw, flags) => {
      if (path === folder) await waiting
      return append(path, raw, flags)
    })
    return () => release()
  }

  it('sends it once when the process stops after the server took it, while it tidies', async () => {
    const draft = await written()
    const release = slowAppend(second, 'Sent')
    await server.sendDraft(draft.id)
    const going = flush()
    await vi.waitFor(() => expect(host.outbox).toHaveLength(1))
    // Taken as sent at once: nothing held is left for the next start to send.
    expect(server.draftOf(draft.id)).toBeUndefined()
    expect(host.client.prepare('SELECT COUNT(*) AS n FROM drafts WHERE send_at IS NOT NULL').get()).toEqual({ n: 0 })
    // The next start: a fresh module, nothing of this one's runs in memory, sends what the database holds.
    const restarted = (await import(/* @vite-ignore */ `./compose.ts?restart=${Date.now()}`)) as typeof import('./compose')
    await Promise.race([restarted.sendDue(Number.MAX_SAFE_INTEGER), new Promise((resolve) => setTimeout(resolve, 200))])
    expect(host.outbox).toHaveLength(1)
    // The tidying ends as before: in Sent, out of Drafts.
    release()
    await going
    expect(second.subjects('Sent')).toEqual(['Re: Crane 4 report'])
    expect(second.subjects('Drafts')).toEqual([])
    expect(host.outbox).toHaveLength(1)
  })

  it('holds a Send pressed just after a failure on its own: Undo works, and it goes at its time', async () => {
    const draft = await written()
    host.smtpError = 'smtp.b2c3d4e5.example refused the message: 451 Try again later'
    // The failure's copy in Drafts is saved slowly.
    const release = slowAppend(second, 'Drafts')
    await server.sendDraft(draft.id)
    const failing = flush()
    await vi.waitFor(() => expect(server.draftOf(draft.id)!.sendError).toBe(host.smtpError))
    host.smtpError = undefined
    // Sent again at once: its own hold, which Undo takes back.
    await server.sendDraft(draft.id)
    expect(server.undoSend(draft.id).sendAt).toBeUndefined()
    // Sent again, its time comes: it goes now, not when the failure's tidying ends.
    await server.sendDraft(draft.id)
    const sending = flush()
    await vi.waitFor(() => expect(host.outbox).toHaveLength(1))
    release()
    await Promise.all([failing, sending])
    expect(server.draftOf(draft.id)).toBeUndefined()
    expect(second.subjects('Sent')).toEqual(['Re: Crane 4 report'])
    expect(host.outbox).toHaveLength(1)
  })

  it('tells the agent it is held, and lets only the user undo it from the review', async () => {
    await server.sync()
    const crane = await threadOfSubject('Crane 4 report', 'b2c3d4e5')
    const set = await tools.draft_replies.run({ replies: [{ thread: crane, body: 'Thanks.', replyAll: true }] }, agent())
    const id = set.items[0].draft!
    await tools.review_step.run({ set: set.id, thread: crane, step: 'skip' }, page)
    const facts = { draft: id, to: ['nadia@quay-logistics.example', 'tom@quay-logistics.example'], subject: 'Re: Crane 4 report', revision: 1 }
    const held = await tools.send_draft.run(facts, agent(true))
    const told = await said(tools.send_draft, held)
    expect(told).toContain(`Held for 10 s: it goes at ${new Date(held.sendAt).toISOString().slice(0, 19).replace('T', ' ')} UTC unless the user undoes it in Mail`)
    expect(told).toContain('You cannot undo it')
    const status = await said(tools.review_status, await tools.review_status.run({ set: set.id }, agent()))
    expect(status).toContain(`${crane}: sending`)
    // Counted as its line says: sending, not open or skipped.
    expect(status).toMatch(/\)\n1 sending\n/)
    expect(status).toContain('being sent: it goes at')
    // No tool of the agent's takes it back: Undo is the pages' only.
    expect(Object.entries(tools).filter(([name, t]) => /undo/.test(name) && !(t as { visibility?: string[] }).visibility?.includes('model'))).toHaveLength(2)
    server.undoSend(id)

    // The review's Send, then its Undo (the user's press): open again; then sent.
    await tools.review_step.run({ set: set.id, thread: crane, step: 'reopen' }, page)
    const sending = await tools.send_reviewed.run({ set: set.id, thread: crane, draft: id, revision: 1 }, page)
    expect(sending.items[0]).toMatchObject({ state: 'open', sendAt: expect.any(Number) })
    const undone = await tools.undo_send.run({ set: set.id, thread: crane }, page)
    expect(undone.items[0].state).toBe('open')
    expect(undone.items[0].sendAt).toBeUndefined()
    await tools.send_reviewed.run({ set: set.id, thread: crane, draft: id, revision: 1 }, page)
    await flush()
    expect(server.agentSet(set.id)!.items[0].state).toBe('sent')
    await expect(tools.undo_send.run({ set: set.id, thread: crane }, page)).rejects.toThrow('It was already sent.')
    expect(host.outbox).toHaveLength(1)
  })
})

describe('pictures in a reply', () => {
  const MB = 1024 * 1024
  const bytes = (n: number) => Buffer.alloc(n, 1).toString('base64')
  /** A picture's bytes of its own (none is sniffed), as base64. */
  const picture = (n: number) => Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.from([n])]).toString('base64')
  const cidIn = (src: string) => src.slice('cid:'.length)

  /** A reply to Nadia from the second mailbox. */
  async function reply() {
    await server.sync()
    const crane = await server.conversation(await threadOfSubject('Crane 4 report', 'b2c3d4e5'), inbox)
    return server.startDraft('reply', crane.last!)
  }

  it('keeps a picture as the draft’s, shows only its own, and sends it in a multipart/related with its Content-ID', async () => {
    const draft = await reply()
    const { src } = server.addPicture(draft.id, { name: 'crane.png', type: 'image/png', data: PNG })
    expect(src).toMatch(/^cid:[0-9a-f-]{36}@renshi$/)
    // The editor shows it from the draft's files; nothing else loads.
    expect(server.picture(draft.id, src)).toBe(`data:image/png;base64,${PNG}`)
    expect(server.picture('another-draft', src)).toBe('')
    expect(server.picture(draft.id, 'https://evil.example/t.gif')).toBe('')
    const html = `<p>The crane:</p><p><img src="${src}" alt="Crane &amp; berth" width="320" height="10%" onerror="x()"><img src="https://evil.example/t.gif"><img src="data:image/png;base64,${PNG}"></p>`
    const saved = await server.saveDraft({ ...draft, html }, { server: true })
    // Not an attachment chip.
    expect(saved.attachments).toEqual([])
    expect(saved.html).toBe(html)
    await server.sendDraft(saved.id)
    await flush()
    const mail = host.outbox[0].mail
    expect(mail.html).toContain(`<p style="margin:0"><img style="max-width:100%;height:auto" src="${src}" alt="Crane &amp; berth" width="320"></p>`)
    expect(mail.html).not.toMatch(/evil|data:|onerror/)
    expect(mail.text).toContain('The crane:\n[image: Crane & berth]')
    expect(mail.attachments).toEqual([{ filename: 'crane.png', contentType: 'image/png', content: Buffer.from(PNG, 'base64'), cid: cidIn(src), contentDisposition: 'inline' }])
    // The message as it went (its copy in Sent): the HTML and the picture together, the picture by its Content-ID.
    const raw = second.folder('Sent').messages[0].raw.toString('latin1')
    expect(raw).toMatch(/Content-Type: multipart\/related/i)
    expect(raw).toContain(`Content-ID: <${cidIn(src)}>`)
    const parsed = await PostalMime.parse(raw)
    expect(parsed.html).toContain(`src="${src}"`)
    expect(parsed.attachments).toMatchObject([{ contentId: `<${cidIn(src)}>`, disposition: 'inline', mimeType: 'image/png' }])
    // Read back, the picture shows in its text.
    expect((await server.body((await server.conversation(saved.thread!, inbox)).messages.find((m) => m.folder === 'Sent' && m.mine && m.snippet.includes('crane'))!.id)).html).toContain(`data:image/png;base64,${PNG}`)
    // Sent: its files are gone with it.
    expect(host.client.prepare('SELECT COUNT(*) AS n FROM draft_files WHERE draft = ?').get(saved.id)).toEqual({ n: 0 })
  })

  it('sends only the pictures the text still shows, in Drafts too, and drops every other picture', async () => {
    const draft = await reply()
    const kept = server.addPicture(draft.id, { name: 'kept.png', type: 'image/png', data: PNG }).src
    const removed = server.addPicture(draft.id, { name: 'removed.png', type: 'image/png', data: PNG }).src
    const attached = server.addAttachment(draft.id, 'report.txt', 'text/plain', Buffer.from('report').toString('base64'))
    const saved = await server.saveDraft({ ...draft, html: `<p>Kept: <img src="${kept}" alt="kept"></p>` }, { server: true })
    expect(saved.attachments.map((a) => a.name)).toEqual(['report.txt'])
    const copy = await PostalMime.parse(second.folder('Drafts').messages.at(-1)!.raw)
    expect(copy.attachments.map((a) => [a.filename, a.contentId ?? null])).toEqual([
      ['kept.png', `<${cidIn(kept)}>`],
      ['report.txt', null]
    ])
    expect(removed).not.toBe(kept)
    await server.sendDraft(saved.id)
    await flush()
    const mail = host.outbox[0].mail as { html: string; attachments: { filename: string; cid?: string }[] }
    expect(mail.attachments.map((a) => [a.filename, a.cid])).toEqual([
      ['kept.png', cidIn(kept)],
      ['report.txt', undefined]
    ])
    expect(attached.name).toBe('report.txt')
    // Another draft's picture, a remote one, a data: one, the agent's: the editor's rule keeps none of them.
    expect(mailHtml(`<img src="${kept}" alt="x">`)).toBe('')
    expect(mailHtml(`<img src="${kept}" alt="x"><img src="cid:other@renshi"><img src="https://evil.example/t.gif"><img src="data:image/png;base64,${PNG}">`, { pictures: new Set([cidIn(kept)]) })).toBe(
      `<img src="${kept}" alt="x">`
    )
    // A size another mail program wrote stays when a picture is seen at it: never shrunk to nothing, nor blown up.
    const own = { pictures: new Set([cidIn(kept)]) }
    expect(mailHtml(`<img src="${kept}" width="0" height="0">`, own)).toBe(`<img src="${kept}" alt="">`)
    expect(mailHtml(`<img src="${kept}" width="15" height="4001">`, own)).toBe(`<img src="${kept}" alt="">`)
    expect(mailHtml(`<img src="${kept}" width="16" height="4000">`, own)).toBe(`<img src="${kept}" alt="" width="16" height="4000">`)
    // RFC 2392: the address is the Content-ID URL-encoded.
    expect(mailHtml('<IMG SRC="cid:a%20b@x" ALT=\'<b>\'>', { pictures: new Set(['a b@x']) })).toBe('<img src="cid:a%20b@x" alt="&lt;b&gt;">')
  })

  it('refuses a picture past the size limit, of a kind mail programs do not all show, and while the draft is being sent', async () => {
    const draft = await reply()
    expect(() => server.addPicture(draft.id, { name: 'big.png', type: 'image/png', data: bytes(10 * MB + 1) })).toThrow('A picture goes up to 10 MB.')
    expect(() => server.addPicture(draft.id, { name: 'logo.svg', type: 'image/svg+xml', data: PNG })).toThrow('PNG, JPEG, GIF or WebP')
    const plan = server.addAttachment(draft.id, 'plan.pdf', 'application/pdf', bytes(16 * MB))
    const nine = server.addPicture(draft.id, { name: 'nine.png', type: 'image/png', data: bytes(9 * MB) }).src
    // Pictures and attachments together: 25 MB.
    expect(() => server.addPicture(draft.id, { name: 'one.png', type: 'image/png', data: bytes(MB) })).toThrow('Attachments and pictures go up to 25 MB in all.')
    expect(() => server.addAttachment(draft.id, 'one.txt', 'text/plain', bytes(MB))).toThrow('Attachments and pictures go up to 25 MB in all.')
    // Taken out of the text, it no longer counts once the text was saved without it a while.
    await server.saveDraft({ ...server.draftOf(draft.id)!, html: '<p>No picture.</p>' })
    host.client.prepare('UPDATE draft_files SET added_at = 0 WHERE cid IS NOT NULL').run()
    const one = server.addPicture(draft.id, { name: 'one.png', type: 'image/png', data: PNG }).src
    // Shown in the text, it counts again.
    const saved = await server.saveDraft({ ...server.draftOf(draft.id)!, html: `<p><img src="${nine}"><img src="${one}"></p>` })
    host.client.prepare('UPDATE draft_files SET added_at = 0 WHERE cid IS NOT NULL').run()
    expect(() => server.addAttachment(draft.id, 'one.txt', 'text/plain', bytes(MB))).toThrow('25 MB')
    // Held for Undo: locked as every other change.
    await server.saveDraft({ ...saved, to: [{ address: 'nadia@quay-logistics.example' }] })
    await server.sendDraft(draft.id)
    expect(() => server.addPicture(draft.id, { name: 'late.png', type: 'image/png', data: PNG })).toThrow('This message is being sent: undo it first.')
    server.undoSend(draft.id)
    server.removeAttachment(draft.id, plan.id)
    expect(server.addPicture(draft.id, { name: 'late.png', type: 'image/png', data: PNG }).src).toMatch(/^cid:/)
  })

  it('opens a draft from Drafts with its pictures, as written, their Content-IDs kept', async () => {
    const draft = await reply()
    const { src } = server.addPicture(draft.id, { name: 'crane.png', type: 'image/png', data: PNG })
    server.addAttachment(draft.id, 'report.txt', 'text/plain', Buffer.from('report').toString('base64'))
    const html = `<p>The crane:</p><p><img src="${src}" alt="Crane 4"></p>`
    const saved = await server.saveDraft({ ...draft, html }, { server: true })
    // Another computer: this one's draft is not here.
    host.client.prepare('DELETE FROM draft_files').run()
    host.client.prepare('DELETE FROM drafts').run()
    const row = (await rows({ box: 'drafts', account: 'b2c3d4e5' }))[0]
    const message = (await server.conversation(row.thread, inbox)).messages.find((m) => m.draft)!
    const opened = await server.draftFromMessage(message.id)
    expect(opened.id).not.toBe(saved.id)
    expect(opened.html).toBe(html)
    expect(opened.attachments.map((a) => a.name)).toEqual(['report.txt'])
    expect(server.picture(opened.id, src)).toBe(`data:image/png;base64,${PNG}`)
    // Sent from there, it goes with its picture.
    await server.saveDraft({ ...opened, to: [{ address: 'nadia@quay-logistics.example' }] })
    await server.sendDraft(opened.id)
    await flush()
    expect((host.outbox[0].mail.attachments as { cid?: string }[]).map((a) => a.cid)).toEqual([cidIn(src), undefined])
  })

  it('makes the data: pictures of a draft written elsewhere its own, and drops one past the limit keeping its alt', async () => {
    await server.sync()
    const big = Buffer.alloc(10 * MB + 1, 1).toString('base64')
    const html = `<p>The crane:</p><p><img alt="Crane 4" width="320" src="data:image/png;base64,${PNG}"></p><p><img src="data:image/png;base64,${big}" alt="Too big"><img src="data:image/svg+xml;base64,${PNG}" alt="svg"></p>`
    const raw = ['From: ops@quay.example', 'To: nadia@quay-logistics.example', 'Subject: Crane photo', 'Message-ID: <elsewhere@quay.example>', `Date: ${at(40)}`, 'MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8', '', html].join('\r\n')
    await second.append('Drafts', raw, ['\\Draft'])
    await server.sync({ box: 'drafts', account: 'b2c3d4e5' })
    const row = (await rows({ box: 'drafts', account: 'b2c3d4e5' })).find((r) => r.subject === 'Crane photo')!
    const message = (await server.conversation(row.thread, inbox)).messages.find((m) => m.draft)!
    const opened = await server.draftFromMessage(message.id)
    const src = /<img alt="Crane 4" width="320" src="(cid:[0-9a-f-]{36}@renshi)">/.exec(opened.html)?.[1]
    expect(src).toBeDefined()
    // The one past 10 MB is its alt; one of a kind the editor never shows stays as it was (shown and sent as nothing).
    expect(opened.html).toContain('<p>Too big<img src="data:image/svg+xml')
    expect(opened.html).not.toMatch(/data:image\/png/)
    expect(opened.attachments).toEqual([])
    expect(server.picture(opened.id, src!)).toBe(`data:image/png;base64,${PNG}`)
    // Sent, it goes as the editor showed it: the picture with its Content-ID.
    await server.sendDraft(opened.id)
    await flush()
    const mail = host.outbox[0].mail as { html: string; attachments: { cid?: string; contentType: string }[] }
    expect(mail.attachments).toMatchObject([{ cid: cidIn(src!), contentType: 'image/png' }])
    expect(mail.html).toContain(`<img style="max-width:100%;height:auto" src="${src}" alt="Crane 4" width="320">`)
  })

  it('lets the agent keep the user’s pictures but add none, and reads a picture as its words', async () => {
    await server.sync()
    const crane = await threadOfSubject('Crane 4 report', 'b2c3d4e5')
    const set = await tools.draft_replies.run({ replies: [{ thread: crane, body: '<p>Thanks.</p><img src="cid:made-up@renshi">', format: 'html' }] }, agent())
    const id = set.items[0].draft!
    expect(server.draftOf(id)!.html).not.toContain('<img')
    const { src } = server.addPicture(id, { name: 'crane.png', type: 'image/png', data: PNG })
    const mine = await server.saveDraft({ ...server.draftOf(id)!, by: 'user', html: `<p>Thanks.</p><p><img src="${src}" alt="Crane 4"></p>` })
    const status = await said(tools.review_status, await tools.review_status.run({ set: set.id }, agent()))
    expect(status).toContain('[image: Crane 4]')
    expect(status).toContain(`<img src="${src}">`)
    const changed = await tools.update_draft.run({ draft: id, body: `<p>Thanks, Nadia.</p><p><img src="${src}"><img src="cid:made-up@renshi"><img src="https://evil.example/t.gif"></p>`, format: 'html', revision: mine.revision! }, agent())
    expect(changed.html).toContain(`<p>Thanks, Nadia.</p><p><img src="${src}" alt=""></p>`)
    expect(changed.html).not.toMatch(/made-up|evil/)
    expect(htmlText('<p>See</p><p><img src="cid:a@b" alt="Crane 4"><img src="x"></p>')).toBe('See\n[image: Crane 4][image]')
    expect(htmlText('<p>See <img alt="logo"></p>', { pictures: false })).toBe('See')
  })
})

describe('the agent’s filing', () => {
  it('archives the Inbox copy only, leaving a label’s copy, and refuses to move what is not where it says', async () => {
    first.create('Clients')
    const raw = rfc822({ from: 'Rui <rui@port.example>', to: SAM, subject: 'Berth plan', id: 'g1@port.example', date: at(50), body: 'The plan.' })
    await first.append('INBOX', raw)
    await first.append('Clients', raw)
    await server.sync()
    await server.sync({ folder: 'Clients', account: '1' })
    const plan = await threadOfSubject('Berth plan', '1')
    const done = await tools.archive.run({ threads: [plan] }, agent())
    expect(done).toMatchObject({ state: 'done', said: 'Archived' })
    expect(first.subjects('INBOX')).not.toContain('Berth plan')
    expect(first.subjects('Clients')).toEqual(['Berth plan'])
    expect(first.subjects('Archive')).toEqual(['Berth plan'])
    // Not in the Inbox any more: a move must say where it is.
    await expect(tools.move.run({ threads: [plan], folder: 'Trash' }, agent())).rejects.toThrow(`Not in Inbox: ${plan}`)
    expect(await tools.move.run({ threads: [plan], folder: 'Junk', from: { folder: 'Clients' } }, agent())).toMatchObject({ state: 'done' })
    expect(first.subjects('Clients')).toEqual([])
    expect(first.subjects('Archive')).toEqual(['Berth plan'])
  })

  it('refuses a move across mailboxes when one lacks the folder, and keeps Undo for a run cut short', async () => {
    first.create('Projects')
    await server.sync()
    const payslip = await threadOfSubject('Payslip for November', '1')
    const crane = await threadOfSubject('Crane 4 report', 'b2c3d4e5')
    await expect(tools.move.run({ threads: [payslip, crane], folder: 'Projects' }, agent())).rejects.toThrow(`${OPS} has no folder Projects: nothing was done`)
    expect(first.subjects('Projects')).toEqual([])
    // Both have it here, but the second's server no longer does: the first's move stays, with its Undo.
    second.create('Projects')
    await server.sync()
    second.folders.delete('Projects')
    const cut = await tools.move.run({ threads: [payslip, crane], folder: 'Projects' }, agent())
    expect(cut.state).toBe('done')
    expect(cut.said).toMatch(/^Stopped: /)
    expect(first.subjects('Projects')).toEqual(['Payslip for November'])
    await tools.undo_action.run({ action: cut.id }, page)
    expect(first.subjects('Projects')).toEqual([])
    expect(first.subjects('INBOX')).toContain('Payslip for November')
  })
})

describe('a message another client moved', () => {
  const payslip = 'Payslip for November'
  const opened = async () => {
    await server.sync()
    const thread = await threadOfSubject(payslip, '1')
    const id = (await server.conversation(thread, inbox)).messages[0].id
    return { thread, id }
  }

  it('opens from the archive when it was archived before Mail’s next sync, keeping its id', async () => {
    const { thread, id } = await opened()
    first.moveAway('INBOX', payslip, 'Archive')
    expect((await server.body(id)).text).toContain('Your payslip is ready.')
    expect((await server.conversation(thread, inbox)).messages).toMatchObject([{ id, folder: 'Archive' }])
    expect(Buffer.from((await server.messageSource(id)).data, 'base64').toString()).toContain('Your payslip is ready.')
  })

  it('keeps its conversation when the Inbox syncs after it was archived, and the archive’s first sync keeps it', async () => {
    const { thread, id } = await opened()
    first.moveAway('INBOX', payslip, 'Archive')
    await server.sync()
    expect((await rows({ box: 'inbox', account: '1' })).map((r) => r.subject)).not.toContain(payslip)
    const conv = await server.conversation(thread, inbox)
    expect(conv.gone).toBeUndefined()
    expect(conv.messages).toMatchObject([{ id, folder: 'Archive' }])
    await server.sync({ box: 'archive', account: '1' })
    expect((await server.conversation(thread, inbox)).messages).toMatchObject([{ id, folder: 'Archive' }])
    expect((await server.body(id)).text).toContain('Your payslip is ready.')
  })

  it('finds one moved to another folder when it is opened', async () => {
    first.create('Payroll')
    const { id } = await opened()
    first.moveAway('INBOX', payslip, 'Payroll')
    expect((await server.body(id)).text).toContain('Your payslip is ready.')
  })

  it('forgets one moved to another folder once the Inbox syncs: a sync looks only in the archive', async () => {
    first.create('Payroll')
    const { thread } = await opened()
    first.moveAway('INBOX', payslip, 'Payroll')
    await server.sync()
    expect((await server.conversation(thread, inbox)).gone).toBe(true)
  })

  it('leaves gone what was moved to Trash or deleted', async () => {
    const { thread, id } = await opened()
    first.moveAway('INBOX', payslip, 'Trash')
    await expect(server.body(id)).rejects.toThrow('This message is no longer on the server.')
    await server.sync()
    expect((await server.conversation(thread, inbox)).gone).toBe(true)
    const meridian = await threadOfSubject('Meridian arrival moved to Tuesday', '1')
    first.folder('INBOX').messages = first.folder('INBOX').messages.filter((m) => m.parsed.subject !== 'Meridian arrival moved to Tuesday')
    await server.sync()
    expect((await server.conversation(meridian, inbox)).messages.map((m) => m.folder)).toEqual(['Sent'])
  })

  it('on Gmail, follows it to All Mail, a label named "Archive" being a plain folder', async () => {
    // Gmail flags All Mail (\\All) but no Archive: imapflow names an "Archive" label the archive from its name alone.
    second.gmail = true
    second.folders.delete('Archive')
    second.create('Archive', '\\Archive', 'name')
    second.create('[Gmail]/All Mail', '\\All')
    await second.append('Archive', rfc822({ from: 'Rui <rui@port.example>', to: OPS, subject: 'Old berth plan', id: 'o1@port.example', date: at(1), body: 'Filed by Outlook.' }))
    await server.sync()
    const crane = await threadOfSubject('Crane 4 report', 'b2c3d4e5')
    const id = (await server.conversation(crane, inbox)).messages[0].id
    expect(server.folders('b2c3d4e5').own.map((f) => f.name)).toEqual(['Archive'])
    second.moveAway('INBOX', 'Crane 4 report', '[Gmail]/All Mail')
    await server.sync()
    expect((await server.conversation(crane, inbox)).messages).toMatchObject([{ id, folder: '[Gmail]/All Mail' }])
    await server.sync({ box: 'archive', account: 'b2c3d4e5' })
    expect((await rows({ box: 'archive', account: 'b2c3d4e5' })).map((r) => r.subject)).toEqual(['Crane 4 report'])
    await server.sync({ folder: 'Archive', account: 'b2c3d4e5' })
    expect((await rows({ folder: 'Archive', account: 'b2c3d4e5' })).map((r) => r.subject)).toEqual(['Old berth plan'])
  })

  it('on Gmail, looks only in All Mail when it is opened, not in every label after it', async () => {
    second.gmail = true
    second.folders.delete('Archive')
    second.create('[Gmail]/All Mail', '\\All')
    second.create('Clients')
    second.create('Projects')
    await server.sync()
    const crane = await threadOfSubject('Crane 4 report', 'b2c3d4e5')
    const id = (await server.conversation(crane, inbox)).messages[0].id
    second.moveAway('INBOX', 'Crane 4 report', 'Trash')
    second.searches = []
    await expect(server.body(id)).rejects.toThrow('This message is no longer on the server.')
    expect(second.searches.map((s) => s.path)).toEqual(['[Gmail]/All Mail'])
  })

  it('on Gmail, moves the row onto All Mail’s copy already kept, leaving one row', async () => {
    second.gmail = true
    second.folders.delete('Archive')
    second.create('[Gmail]/All Mail', '\\All')
    // On Gmail an Inbox message is in All Mail too.
    const raw = second.folder('INBOX').messages.find((m) => m.parsed.subject === 'Crane 4 report')!.raw
    const allMailUid = await second.append('[Gmail]/All Mail', raw)
    await server.sync()
    await server.sync({ box: 'archive', account: 'b2c3d4e5' })
    const crane = await threadOfSubject('Crane 4 report', 'b2c3d4e5')
    const id = (await server.conversation(crane, inbox)).messages.find((m) => m.folder === 'Inbox')!.id
    expect((await server.body(id)).text).toContain('The report is attached.')
    // Archived in Gmail: out of the Inbox, still in All Mail.
    second.folder('INBOX').messages = second.folder('INBOX').messages.filter((m) => m.parsed.subject !== 'Crane 4 report')
    await server.sync()
    const kept = db.query<{ id: number; folder: string; uid: number }>("SELECT id, folder, uid FROM messages WHERE message_id = 'c1@quay.example'")
    expect(kept).toEqual([{ id, folder: '[Gmail]/All Mail', uid: allMailUid }])
    expect((await server.conversation(crane, inbox)).messages).toMatchObject([{ id }])
  })

  it('keeps a folder named Archive as the archive on a server that is not Gmail, even with an All Mail', async () => {
    second.folders.delete('Archive')
    second.create('Archive', '\\Archive', 'name')
    second.create('Virtual/All', '\\All')
    await server.sync()
    expect(server.folders('b2c3d4e5').own).toEqual([])
    const crane = await threadOfSubject('Crane 4 report', 'b2c3d4e5')
    second.moveAway('INBOX', 'Crane 4 report', 'Archive')
    await server.sync()
    expect((await server.conversation(crane, inbox)).messages).toMatchObject([{ folder: 'Archive' }])
  })

  it('keeps a folder named Archive as the archive on a server with no All Mail', async () => {
    first.folders.delete('Archive')
    first.create('Archive', '\\Archive', 'name')
    const { thread, id } = await opened()
    expect(server.folders('1').own).toEqual([])
    first.moveAway('INBOX', payslip, 'Archive')
    await server.sync()
    expect((await server.conversation(thread, inbox)).messages).toMatchObject([{ id, folder: 'Archive' }])
  })

  it('looks for many archived at once 50 Message-IDs a search', async () => {
    for (let i = 0; i < 60; i++) {
      await first.append('INBOX', rfc822({ from: 'Tides <tides@port.example>', to: SAM, subject: `Tide table ${i}`, id: `t${i}@port.example`, date: at(i), body: `Table ${i}.` }))
    }
    await server.sync()
    const threads = [...new Set((await server.list({ box: 'inbox', account: '1' }, { limit: 100 })).rows.filter((r) => r.subject.startsWith('Tide table')).map((r) => r.thread))]
    expect(threads).toHaveLength(60)
    for (let i = 0; i < 60; i++) first.moveAway('INBOX', `Tide table ${i}`, 'Archive')
    first.searches = []
    await server.sync()
    const asked = first.searches.filter((s) => s.path === 'Archive')
    expect(asked.map((s) => (s.criteria.or as unknown[]).length)).toEqual([50, 10])
    expect((await rows({ box: 'inbox', account: '1' })).filter((r) => r.subject.startsWith('Tide table'))).toEqual([])
    await server.sync({ box: 'archive', account: '1' })
    for (const thread of threads) expect((await server.conversation(thread, inbox)).messages).toMatchObject([{ folder: 'Archive' }])
  })
})

describe('a message another client moved, when a sync is cut short', () => {
  afterEach(() => {
    RELOCATION.max = 500
    first.beforeSearch = undefined
  })

  /** 60 messages in the Inbox, synced, then archived elsewhere: their threads. */
  async function archivedElsewhere() {
    for (let i = 0; i < 60; i++) {
      await first.append('INBOX', rfc822({ from: 'Tides <tides@port.example>', to: SAM, subject: `Tide table ${i}`, id: `t${i}@port.example`, date: at(i), body: `Table ${i}.` }))
    }
    await server.sync()
    const threads = (await server.list({ box: 'inbox', account: '1' }, { limit: 100 })).rows.filter((r) => r.subject.startsWith('Tide table')).map((r) => r.thread)
    for (let i = 0; i < 60; i++) first.moveAway('INBOX', `Tide table ${i}`, 'Archive')
    return threads
  }
  const folders = async (threads: string[]) => Promise.all(threads.map(async (t) => (await server.conversation(t, inbox)).messages.map((m) => m.folder).join()))
  const counted = (list: string[]) => list.reduce<Record<string, number>>((n, f) => ({ ...n, [f]: (n[f] ?? 0) + 1 }), {})

  it('forgets nothing when a search fails: what it moved stays moved, the rest is found at the next sync', async () => {
    const threads = await archivedElsewhere()
    let searches = 0
    first.beforeSearch = (path) => {
      if (path === 'Archive' && ++searches === 2) throw new Error('Connection closed')
    }
    await server.sync()
    expect(counted(await folders(threads))).toEqual({ Archive: 50, Inbox: 10 })
    first.beforeSearch = undefined
    await server.sync()
    expect(counted(await folders(threads))).toEqual({ Archive: 60 })
  })

  it('leaves the ones past the most looked for at one sync for the next', async () => {
    RELOCATION.max = 30
    const threads = await archivedElsewhere()
    await server.sync()
    expect(counted(await folders(threads))).toEqual({ Archive: 30, Inbox: 30 })
    await server.sync()
    expect(counted(await folders(threads))).toEqual({ Archive: 60 })
  })

  it('keeps a row moved elsewhere while it looked (the message opened meanwhile)', async () => {
    first.create('Payroll')
    await server.sync()
    const thread = await threadOfSubject('Payslip for November', '1')
    const id = (await server.conversation(thread, inbox)).messages[0].id
    const uid = first.moveAway('INBOX', 'Payslip for November', 'Payroll')
    first.beforeSearch = (path) => {
      // What opening it does meanwhile (`findMoved`): its row follows it to Payroll.
      if (path === 'Archive') db.run("UPDATE messages SET folder = 'Payroll', uid = ? WHERE id = ?", [uid, id])
    }
    await server.sync()
    expect((await server.conversation(thread, inbox)).messages).toMatchObject([{ id, folder: 'Payroll' }])
  })

  it('moves nothing into an archive the server renumbered: its next sync copies it again', async () => {
    await server.sync()
    await server.sync({ box: 'archive', account: '1' })
    const thread = await threadOfSubject('Payslip for November', '1')
    first.moveAway('INBOX', 'Payslip for November', 'Archive')
    first.folder('Archive').validity = 2
    await server.sync()
    expect((await server.conversation(thread, inbox)).gone).toBe(true)
    await server.sync({ box: 'archive', account: '1' })
    expect((await server.conversation(thread, inbox)).messages).toMatchObject([{ folder: 'Archive' }])
  })
})

describe('what is read of a message another client moved', () => {
  const withFile = [
    `From: ${ALEKS}`,
    `To: ${SAM}`,
    'Subject: Berth schedule',
    'Message-ID: <s1@northwind.example>',
    `Date: ${at(5)}`,
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="b1"',
    '',
    '--b1',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'The schedule is attached.',
    '--b1',
    'Content-Type: text/plain; name="schedule.txt"',
    'Content-Disposition: attachment; filename="schedule.txt"',
    '',
    'Tuesday, berth 4.',
    '--b1--',
    ''
  ].join('\r\n')

  async function openedThenArchived() {
    await first.append('INBOX', withFile)
    await server.sync()
    const thread = await threadOfSubject('Berth schedule', '1')
    const id = (await server.conversation(thread, inbox)).messages[0].id
    expect((await server.body(id)).attachments).toMatchObject([{ ref: 'w0', name: 'schedule.txt' }])
    first.moveAway('INBOX', 'Berth schedule', 'Archive')
    return id
  }

  it('gives its attachment, its body kept from before', async () => {
    const id = await openedThenArchived()
    expect(Buffer.from((await server.attachment(id, 'w0')).data, 'base64').toString()).toBe('Tuesday, berth 4.')
  })

  it('downloads a part of a large one from where it is now', async () => {
    const id = await openedThenArchived()
    db.run('UPDATE bodies SET body = ? WHERE message_id = ?', [JSON.stringify({ text: 'Large.', attachments: [{ ref: 'p2', name: 'schedule.txt', type: 'text/plain', size: 17 }], remote: false }), id])
    expect(Buffer.from((await server.attachment(id, 'p2')).data, 'base64').toString()).toContain('Tuesday, berth 4.')
    expect(db.query<{ folder: string }>('SELECT folder FROM messages WHERE id = ?', [id])[0].folder).toBe('Archive')
  })

  it('forwards its attachment', async () => {
    const id = await openedThenArchived()
    const draft = await server.startDraft('forward', id)
    const saved = await server.saveDraft({ ...draft, to: [{ address: 'tom@quay-logistics.example' }] }, { server: true })
    await server.sendDraft(saved.id)
    await flush()
    const sent = host.outbox.at(-1)!.mail as { attachments: { filename: string; content: Buffer }[] }
    expect(sent.attachments.map((a) => [a.filename, a.content.toString()])).toEqual([['schedule.txt', 'Tuesday, berth 4.']])
  })

  it('does not follow a draft another client sent: it is no longer on the server', async () => {
    await first.append('Drafts', rfc822({ from: SAM, to: ALEKS, subject: 'Berth question', id: 'd1@harbourline.example', date: at(6), body: 'Which berth?' }), ['\\Draft', '\\Seen'])
    await server.sync({ box: 'drafts', account: '1' })
    const row = db.query<{ id: number }>("SELECT id FROM messages WHERE message_id = 'd1@harbourline.example'")[0]
    first.moveAway('Drafts', 'Berth question', 'Sent')
    await expect(server.draftFromMessage(row.id)).rejects.toThrow('This message is no longer on the server.')
    expect(db.query<{ folder: string }>('SELECT folder FROM messages WHERE id = ?', [row.id])[0].folder).toBe('Drafts')
  })
})

describe('signatures', () => {
  const MB = 1024 * 1024
  const bytes = (n: number) => Buffer.alloc(n, 1).toString('base64')
  /** A picture's bytes of its own (none is sniffed), as base64. */
  const picture = (n: number) => Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.from([n])]).toString('base64')
  const cidIn = (src: string) => src.slice('cid:'.length)
  const save = { for: 'save' as const, pictures: new Set<string>() }
  const count = (sql: string, ...p: string[]) => (host.client.prepare(sql).get(...p) as { n: number }).n

  describe('the cleaner', () => {
    // A signature as a signature maker's page gives it, pasted whole.
    const PASTED = `<html><head><meta charset="utf-8"><title>Sig</title><style>td{color:red}</style><link rel="stylesheet" href="https://sigmaker.example/s.css"><script src="https://sigmaker.example/track.js?u=1"></script></head><body onload="x()">
<table cellpadding="0" cellspacing="0" border="0" class="sig" id="s1" data-x="1" style="border-collapse: collapse; background: url(https://evil.example/bg.png)"><tr><td valign="top" style="padding-right: 12px; color: #1a2b3c; font-family: Arial, sans-serif; background-image: url(https://evil.example/x.png)"><img src="https://cdn.sigmaker.example/logo.png" alt="Harbourline" width="64" height="64" onerror="x()"></td><td><font color="#003366" size="4" face="Georgia">Sam Rivera</font><br><center>Berth planning</center><a href="javascript:alert(1)">Click</a> <a href="https://harbourline.example" target="_blank">harbourline.example</a> <a href="tel:+442000000000">+44 20 0000 0000</a></td></tr></table>
<form action="https://sigmaker.example/sub"><input type="hidden" name="u" value="1"><input type="email" placeholder="Subscribe"><button>Go</button></form><iframe src="https://video.example/embed/1"></iframe><svg><circle r="1"/></svg></body></html>`

    it('removes each kind once, in words, keeping tables, inline styles and links', () => {
      const { html, removed } = cleanSignature(PASTED, save)
      expect(removed).toEqual([
        'a style sheet; the styles written on the elements are kept',
        'a script (sigmaker.example/track.js)',
        'event handlers',
        'a link to javascript:…',
        'a form with a “Subscribe” field',
        'a frame (video.example/embed/1)',
        'a picture drawn in SVG, which mail programs do not show'
      ])
      expect(html).toBe(
        '<table cellpadding="0" cellspacing="0" border="0" style="border-collapse: collapse"><tr>' +
          '<td valign="top" style="padding-right: 12px; color: #1a2b3c; font-family: Arial, sans-serif"><img src="https://cdn.sigmaker.example/logo.png" alt="Harbourline" width="64" height="64"></td>' +
          '<td><span style="color: #003366; font-size: 18px; font-family: Georgia">Sam Rivera</span><br><div style="text-align: center">Berth planning</div>Click <a href="https://harbourline.example">harbourline.example</a> <a href="tel:+442000000000">+44 20 0000 0000</a></td>' +
          '</tr></table>'
      )
      // Idempotent: its output cleaned again is the same, and nothing more goes.
      expect(cleanSignature(html, save)).toEqual({ html, removed: [] })
    })

    it('keeps only what loads nothing: url() and the like go from styles, every other address from links', () => {
      const { html, removed } = cleanSignature(
        '<p style="color: red; background: url(x.png); background-image: url(y.png); width: expression(alert(1)); font-size: var(--x); margin: 0 \\61; display: flex; position: fixed">a</p>' +
          '<a href="data:text/html,x">b</a><a href="vbscript:x">c</a><a href="/relative">d</a><a href="#top">e</a><a href="mailto:sam@harbourline.example">f</a>' +
          '<p>unclosed<span style="font-weight: bold">x</p></div><b>end',
        save
      )
      expect(html).toBe('<p style="color: red; display: flex">a</p>bcde<a href="mailto:sam@harbourline.example">f</a><p>unclosed<span style="font-weight: bold">x</span></p><b>end</b>')
      expect(removed).toEqual(['a link to data:…', 'a link to vbscript:…', 'a link to “/relative”'])
      expect(cleanSignature(html, save).html).toBe(html)
    })

    it('keeps no CSS property that takes a picture, and no value that could load one, however it is written, saving or sending', () => {
      const loads = [
        "border-image: image-set('https://t.example/p.png' 1x) 1",
        "-webkit-border-image: url('https://t.example/p.png') 30",
        "BORDER-IMAGE: IMAGE-SET('https://t.example/p.png' 1x) 1",
        'border-image-source: url(https://t.example/p.png)',
        "border-color: -webkit-image-set('https://t.example/p.png' 1x)",
        'border-left: 10px solid cross-fade(url(a.png), url(b.png), 50%)',
        'border-right: 4px solid image(https://t.example/p.png)',
        'border-bottom: 4px solid element(#x)',
        'border: 4px solid paint(x)',
        "border: 1px solid im\\61ge-set('https://t.example/p.png' 1x)",
        'border: 1px solid \\75rl(https://t.example/p.png)',
        "border: 1px solid image-set/**/('https://t.example/p.png' 1x)",
        'border: 1px /* x */ solid red',
        "border-top: 1px solid 'red'",
        'list-style-type: "→"',
        'list-style-image: url(a.png)',
        'background-image: linear-gradient(red, blue)',
        'font-family: url(https://t.example/f.woff)'
      ]
      for (const style of loads) {
        const html = `<p style="${style.replace(/"/g, '&quot;')}; color: red">a</p>`
        expect(cleanSignature(html, save).html, style).toBe('<p style="color: red">a</p>')
        expect(cleanSignature(html, { for: 'send', pictures: new Set() }).html, style).toBe('<p style="color: red">a</p>')
      }
      // A font's colour and face go through the same list.
      expect(cleanSignature(`<font face="x, image-set('https://t.example/p.png' 1x)" color="red">a</font>`, save).html).toBe('<span style="color: red">a</span>')
      // What loads nothing stays: colours in functions, grid repeats, a font's quoted names.
      const kept = 'color: rgb(1, 2, 3); grid-template-columns: repeat(2, 1fr); font-family: &quot;Segoe UI&quot;, Arial; border-top: 1px solid #ccc'
      expect(cleanSignature(`<div style="${kept}">a</div>`, save).html).toBe(`<div style="${kept}">a</div>`)
    })

    it('keeps the words the signature editor keeps of a pasted form: none (its paste drops what the cleaner drops)', () => {
      const pasted =
        '<table><tbody><tr><td><b>Sam Okafor</b></td></tr></tbody></table><script>alert("x")</script>' +
        '<form action="https://forms.example/s"><label for="e">Your email</label><input name="email" placeholder="Subscribe"><button>Subscribe</button></form>' +
        '<p>Ops <BUTTON type="button">Call</BUTTON><input type="hidden" value="t"> desk</p><select><option>One</option></select><textarea>Note</textarea>'
      const words = (html: string) => {
        const text = (n: HtmlNode): string => (typeof n === 'string' ? n : n.children.map(text).join(' '))
        return text(htmlTree(html)).replace(/\s+/g, ' ').trim()
      }
      const cleaned = cleanSignature(pasted, save)
      expect(words(signatureInput(pasted))).toBe(words(cleaned.html))
      expect(words(cleaned.html)).toBe('Sam Okafor Ops desk')
      expect(cleaned.removed).toContain('a form with a “Subscribe” field')
    })

    it('keeps the font shorthand with a quoted family, as real signatures write it, never with a function, escape or comment', () => {
      for (const font of ['12px &quot;Segoe UI&quot;', 'bold 12px/1.4 &quot;Segoe UI&quot;, Arial, sans-serif', 'italic 11px &#39;Helvetica Neue&#39;']) {
        const html = `<p style="font: ${font}; color: red">a</p>`
        expect(cleanSignature(html, save).html, font).toBe(html)
        expect(cleanSignature(html, { for: 'send', pictures: new Set() }).html, font).toBe(html)
      }
      for (const font of ['12px url(x.woff)', '12px &quot;Segoe UI&quot; url(x)', '12px &quot;a\\62 c&quot;', '12px /* x */ &quot;Segoe UI&quot;', "12px 'x', image-set('a.png' 1x)", '&quot;Segoe UI&quot;'])
        expect(cleanSignature(`<p style="font: ${font}; color: red">a</p>`, save).html, font).toBe('<p style="color: red">a</p>')
    })

    it('keeps a picture as the mailbox’s or the draft’s, never one from the web when sending', () => {
      const owned: string[] = []
      const own = (type: string, base64: string) => (owned.push(`${type};${base64.length}`), 'cid:new@renshi')
      const html = `<img src="cid:mine@renshi" alt="Logo"><img src="cid:other@renshi" alt="Other"><img src="https://cdn.example/a.png" alt="Web"><img src="data:image/png;base64,${PNG}" alt="Pasted"><img src="data:image/svg+xml;base64,PHN2Zz4=" alt="Drawn"><img src="file:///etc/x.png">`
      const saved = cleanSignature(html, { for: 'save', pictures: new Set(['mine@renshi']), own })
      expect(saved.html).toBe('<img src="cid:mine@renshi" alt="Logo">Other<img src="https://cdn.example/a.png" alt="Web"><img src="cid:new@renshi" alt="Pasted">Drawn')
      expect(saved.removed).toEqual(['a picture that could not be kept (“Drawn”)'])
      expect(owned).toEqual([`image/png;${PNG.length}`])
      const sent = cleanSignature(saved.html, { for: 'send', pictures: new Set(['new@renshi']) })
      // Sending: the draft's own only; a web picture, the mailbox's and any other go without a word to the reader.
      expect(sent.html).toBe('Other<img src="cid:new@renshi" alt="Pasted">Drawn')
    })

    it('splits a draft around its last block, balanced on divs', () => {
      const inner = '<div><table><tr><td>Sam</td></tr></table></div><p>Harbourline</p>'
      const html = `<p>Hi</p>${signatureBlockHtml('s1', 'Full & co', inner)}<p>after</p>`
      expect(html).toContain('data-renshi-signature-name="Full &amp; co"')
      expect(splitSignatureBlock(html)).toEqual({ before: '<p>Hi</p>', after: '<p>after</p>', block: { id: 's1', name: 'Full & co', inner } })
      expect(splitSignatureBlock(`${signatureBlockHtml('a', 'A', '<p>A</p>')}<p>x</p>${signatureBlockHtml('b', 'B', '<div>B</div>')}`)).toEqual({
        before: `${signatureBlockHtml('a', 'A', '<p>A</p>')}<p>x</p>`,
        after: '',
        block: { id: 'b', name: 'B', inner: '<div>B</div>' }
      })
      expect(splitSignatureBlock('<p>No block</p><!-- <div data-renshi-signature="x"> -->')).toEqual({ before: '<p>No block</p><!-- <div data-renshi-signature="x"> -->', after: '' })
      // One never closed runs to the end.
      expect(splitSignatureBlock('<p>Hi</p><div data-renshi-signature="s" data-renshi-signature-name="S"><div>Sam</div>')).toMatchObject({ before: '<p>Hi</p>', after: '', block: { inner: '<div>Sam</div>' } })
    })
  })

  describe('v1’s plain text', () => {
    it('becomes one signature named “Signature” on the first read, the first mailbox’s and another’s, written once', () => {
      const v1 = { name: 'Sam', signature: 'Sam Rivera\nBerth <4> & quay', images: 'ask', imagesFrom: [], accounts: { b2c3d4e5: { name: 'Ops', signature: 'Ops desk' }, c3: { name: '', signature: '  ' } } }
      host.client.prepare("INSERT INTO prefs (name, value) VALUES ('prefs', ?)").run(JSON.stringify(v1))
      const prefs = server.prefs()
      expect(prefs).toMatchObject({ signatures: [{ id: 'v1', name: 'Signature', html: '<p>Sam Rivera<br>Berth &lt;4&gt; &amp; quay</p>' }], defaultSignature: 'v1' })
      expect(prefs.accounts).toEqual({ b2c3d4e5: { name: 'Ops', signatures: [{ id: 'v1', name: 'Signature', html: '<p>Ops desk</p>' }], defaultSignature: 'v1' }, c3: { name: '' } })
      expect('signature' in prefs).toBe(false)
      // Written back: the stored prefs hold no v1 text, and migrating them again changes nothing.
      const stored = JSON.parse((host.client.prepare("SELECT value FROM prefs WHERE name = 'prefs'").get() as { value: string }).value)
      expect(stored).toEqual(prefs)
      expect(migrateSignatures(prefs)).toBe(prefs)
      expect(server.accountsView().map((v) => [v.signatures, v.defaultSignature])).toEqual([
        [[{ id: 'v1', name: 'Signature' }], 'v1'],
        [[{ id: 'v1', name: 'Signature' }], 'v1']
      ])
      // Once: deleted, it does not come back.
      server.deleteSignature('1', 'v1')
      expect(server.signatures('1')).toEqual({ signatures: [] })
      expect(server.prefs().signatures).toEqual([])
    })

    it('is never written by setPrefs, nor are the signatures', () => {
      server.saveSignature('b2c3d4e5', { id: 'ops', name: 'Ops', html: '<p>Ops desk</p>' })
      server.setPrefs({
        name: 'Sam',
        signature: 'Old text',
        signatures: [{ id: 'evil', name: 'Evil', html: '<script>x()</script>' }],
        defaultSignature: 'evil',
        accounts: { b2c3d4e5: { name: 'Ops', signature: 'Old', signatures: [], defaultSignature: 'none' } }
      })
      const prefs = server.prefs()
      expect(prefs.name).toBe('Sam')
      expect(prefs.signatures).toBeUndefined()
      expect('signature' in prefs).toBe(false)
      expect(prefs.accounts?.b2c3d4e5).toMatchObject({ name: 'Ops', signatures: [{ id: 'ops' }], defaultSignature: 'ops' })
      expect(prefs.accounts?.b2c3d4e5).not.toHaveProperty('signature')
    })
  })

  describe('saving', () => {
    it('cleans each one, keeps the order and the default rules', () => {
      const full = server.saveSignature('1', { id: 'full', name: ' Full ', html: '<p>Sam</p><script src="https://t.example/a.js"></script>' })
      expect(full.removed).toEqual(['a script (t.example/a.js)'])
      expect(full.signature).toMatchObject({ id: 'full', name: 'Full', html: '<p>Sam</p>', savedAt: expect.any(Number) })
      // The first is the default; a second is not, unless asked.
      expect(full.list.defaultSignature).toBe('full')
      expect(server.saveSignature('1', { id: 'short', name: 'Short', html: '<p>S.</p>' }).list.defaultSignature).toBe('full')
      expect(server.saveSignature('1', { id: 'mid', name: 'Mid', html: '<p>Sam R.</p>' }, { at: 1, makeDefault: true }).list).toMatchObject({
        signatures: [{ id: 'full' }, { id: 'mid' }, { id: 'short' }],
        defaultSignature: 'mid'
      })
      // Saved again: in its place, its `at` ignored.
      expect(server.saveSignature('1', { id: 'full', name: 'Full', html: '<p>Sam Rivera</p>' }, { at: 2 }).list.signatures.map((s) => [s.id, s.html])).toEqual([
        ['full', '<p>Sam Rivera</p>'],
        ['mid', '<p>Sam R.</p>'],
        ['short', '<p>S.</p>']
      ])
      expect(server.setDefaultSignature('1', 'short').defaultSignature).toBe('short')
      expect(() => server.setDefaultSignature('1', 'gone')).toThrow('This signature is no longer here.')
      // The default deleted: the first one left.
      expect(server.deleteSignature('1', 'short')).toMatchObject({ signatures: [{ id: 'full' }, { id: 'mid' }], defaultSignature: 'full' })
      expect(server.deleteSignature('1', 'mid').defaultSignature).toBe('full')
      // Undo: saved again at its place.
      expect(server.saveSignature('1', { id: 'mid', name: 'Mid', html: '<p>Sam R.</p>' }, { at: 0 }).list.signatures.map((s) => s.id)).toEqual(['mid', 'full'])
      // Each mailbox its own.
      expect(server.signatures('b2c3d4e5')).toEqual({ signatures: [] })
      server.saveSignature('b2c3d4e5', { id: 'ops', name: 'Ops', html: '<p>Ops desk</p>' })
      expect(server.prefs().accounts?.b2c3d4e5).toMatchObject({ name: '', signatures: [{ id: 'ops' }], defaultSignature: 'ops' })
      expect(server.signatures('1').signatures.map((s) => s.id)).toEqual(['mid', 'full'])
      expect(() => server.saveSignature('gone', { id: 'x', name: 'X', html: '' })).toThrow('This mailbox is not in Mail.')
      expect(() => server.saveSignature('1', { id: 'big', name: 'Big', html: `<p>${'x'.repeat(101 * 1024)}</p>` })).toThrow('larger than 100 KB')
    })

    it('keeps its pictures with the mailbox, within the limits, and lets go of those no signature shows', () => {
      expect(() => server.addSignaturePicture('1', { name: 'logo.svg', type: 'image/svg+xml', data: PNG })).toThrow('PNG, JPEG, GIF or WebP')
      expect(() => server.addSignaturePicture('1', { name: 'big.png', type: 'image/png', data: bytes(10 * MB + 1) })).toThrow('A picture goes up to 10 MB.')
      const logo = server.addSignaturePicture('1', { name: 'logo.png', type: 'image/png', data: PNG }).src
      expect(logo).toMatch(/^cid:[0-9a-f-]{36}@renshi$/)
      expect(server.signaturePicture('1', logo)).toBe(`data:image/png;base64,${PNG}`)
      expect(server.signaturePicture('b2c3d4e5', logo)).toBe('')
      expect(server.signaturePicture('1', 'https://cdn.example/a.png')).toBe('')
      // A data: picture becomes the mailbox's; a cid: of another mailbox goes.
      const other = server.addSignaturePicture('b2c3d4e5', { name: 'ops.png', type: 'image/png', data: PNG }).src
      const saved = server.saveSignature('1', { id: 'full', name: 'Full', html: `<p><img src="${logo}" alt="Logo"><img src="data:image/png;base64,${picture(2)}" alt="Pasted"><img src="${other}" alt="Ops"></p>` })
      const pasted = /<img src="(cid:[^"]+)" alt="Pasted">/.exec(saved.signature.html)![1]
      expect(saved.signature.html).toBe(`<p><img src="${logo}" alt="Logo"><img src="${pasted}" alt="Pasted">Ops</p>`)
      expect(server.signaturePicture('1', pasted)).toBe(`data:image/png;base64,${picture(2)}`)
      // A signature's pictures: 10 MB together.
      const six = [1, 2].map((n) => server.addSignaturePicture('1', { name: 'six.png', type: 'image/png', data: Buffer.alloc(6 * MB, n).toString('base64') }).src)
      expect(() => server.saveSignature('1', { id: 'heavy', name: 'Heavy', html: six.map((src) => `<img src="${src}">`).join('') })).toThrow('A signature’s pictures go up to 10 MB together.')
      // One no signature shows is unused from the next save on, and goes at a save 10 minutes later; the shown ones stay.
      const unused = server.addSignaturePicture('1', { name: 'unused.png', type: 'image/png', data: picture(3) }).src
      server.saveSignature('1', { id: 'short', name: 'Short', html: '<p>S.</p>' })
      expect(count("SELECT COUNT(*) AS n FROM signature_files WHERE account = '1' AND unused_at IS NOT NULL")).toBe(3)
      host.client.prepare('UPDATE signature_files SET unused_at = unused_at - ? WHERE cid = ?').run(UNSHOWN_KEPT_MS, cidIn(unused))
      const recent = server.addSignaturePicture('1', { name: 'recent.png', type: 'image/png', data: picture(4) }).src
      server.saveSignature('1', { id: 'short', name: 'Short', html: '<p>S.</p>' })
      const left = (host.client.prepare("SELECT cid FROM signature_files WHERE account = '1'").all() as { cid: string }[]).map((r) => `cid:${r.cid}`).sort()
      expect(left).toEqual([logo, pasted, ...six, recent].sort())
      expect(left).not.toContain(unused)
      expect(count("SELECT COUNT(*) AS n FROM signature_files WHERE account = 'b2c3d4e5'")).toBe(1)
    })

    it('keeps a data: picture once, however often it is saved: the same bytes are the same picture', () => {
      const html = `<p><img src="data:image/png;base64,${picture(5)}" alt="Logo">Sam</p>`
      const cids = [1, 2, 3].map((n) => server.saveSignature('1', { id: 'full', name: 'Full', html: html.replace('Sam', `Sam ${n}`) }).signature.html.match(/cid:[^"]+/)![0])
      expect(new Set(cids).size).toBe(1)
      // Another signature with it, and a picture added with the same bytes: that one again.
      expect(server.saveSignature('1', { id: 'short', name: 'Short', html }).signature.html).toContain(cids[0])
      expect(server.addSignaturePicture('1', { name: 'again.png', type: 'image/png', data: picture(5) }).src).toBe(cids[0])
      expect(count("SELECT COUNT(*) AS n FROM signature_files WHERE account = '1'")).toBe(1)
      // Another mailbox keeps its own.
      expect(server.saveSignature('b2c3d4e5', { id: 'ops', name: 'Ops', html }).signature.html).not.toContain(cids[0])
    })

    it('keeps a deleted signature’s pictures 10 minutes after the delete, however old they are, so Undo brings them back', () => {
      const html = `<p><img src="data:image/png;base64,${picture(6)}" alt="Logo">Sam</p>`
      const logo = server.saveSignature('1', { id: 'full', name: 'Full', html }).signature.html.match(/cid:[^"]+/)![0]
      server.saveSignature('1', { id: 'short', name: 'Short', html: '<p>S.</p>' })
      // Added long ago, deleted now: another signature saved meanwhile leaves it.
      host.client.prepare('UPDATE signature_files SET added_at = 0').run()
      server.deleteSignature('1', 'full')
      server.saveSignature('1', { id: 'short', name: 'Short', html: '<p>S. R.</p>' })
      expect(server.signaturePicture('1', logo)).toBe(`data:image/png;base64,${picture(6)}`)
      // Undo: shown again, in use again.
      const back = server.saveSignature('1', { id: 'full', name: 'Full', html: `<p><img src="${logo}" alt="Logo">Sam</p>` }, { at: 0 })
      expect(back.signature.html).toContain(logo)
      expect(count('SELECT COUNT(*) AS n FROM signature_files WHERE cid = ? AND unused_at IS NULL', cidIn(logo))).toBe(1)
      // Deleted again and left 10 minutes: the next save lets it go.
      server.deleteSignature('1', 'full')
      host.client.prepare('UPDATE signature_files SET unused_at = unused_at - ?').run(UNSHOWN_KEPT_MS)
      server.saveSignature('1', { id: 'short', name: 'Short', html: '<p>S.</p>' })
      expect(server.signaturePicture('1', logo)).toBe('')
    })

    it('sets a mailbox’s colour, two may share one', () => {
      server.setMailboxColor('b2c3d4e5', 0)
      expect(server.accountsView().map((v) => v.color)).toEqual([0, 0])
      expect(() => server.setMailboxColor('b2c3d4e5', 8)).toThrow('0 to 7')
      expect(() => server.setMailboxColor('gone', 1)).toThrow('This mailbox is not in Mail.')
    })
  })

  describe('in a message', () => {
    /** The second mailbox's signature: a table with its logo, and a web badge not fetched yet. */
    function opsSignature() {
      const logo = server.addSignaturePicture('b2c3d4e5', { name: 'quay.png', type: 'image/png', data: PNG }).src
      const html = `<table style="border-collapse: collapse"><tr><td style="padding-right: 12px"><img src="${logo}" alt="Quay" width="48" height="48"></td><td><b>Ops desk</b><br><a href="https://quay.example">quay.example</a></td></tr></table><p><img src="https://cdn.sigmaker.example/badge.png" alt="Badge"></p>`
      server.saveSignature('b2c3d4e5', { id: 'ops', name: 'Ops', html })
      server.saveSignature('b2c3d4e5', { id: 'short', name: 'Short', html: '<p>Ops</p>' })
      return logo
    }

    it('starts a new draft with the default’s block, its pictures the draft’s, and sends it beside the text', async () => {
      const logo = opsSignature()
      await server.sync()
      const crane = await server.conversation(await threadOfSubject('Crane 4 report', 'b2c3d4e5'), inbox)
      const draft = await server.startDraft('reply', crane.last!)
      const { before, block } = splitSignatureBlock(draft.html)
      expect(before).toBe('<p></p>')
      expect(block).toMatchObject({ id: 'ops', name: 'Ops' })
      // The web badge is never in a message; the logo is the draft's own, the same cid.
      expect(block!.inner).not.toContain('badge')
      expect(block!.inner).toContain(`<img src="${logo}" alt="Quay" width="48" height="48">`)
      expect(server.picture(draft.id, logo)).toBe(`data:image/png;base64,${PNG}`)
      expect(count('SELECT COUNT(*) AS n FROM draft_files WHERE draft = ? AND cid = ?', draft.id, cidIn(logo))).toBe(1)
      // Another one picked in its menu: its inside, nothing copied twice.
      expect(server.signatureBlock(draft.id, 'short')).toBe('<p>Ops</p>')
      expect(server.signatureBlock(draft.id, 'ops')).toBe(block!.inner)
      expect(server.signatureBlock(draft.id, 'gone')).toBeNull()
      expect(count('SELECT COUNT(*) AS n FROM draft_files WHERE draft = ?', draft.id)).toBe(1)
      // The first mailbox has none: a new message from it starts empty.
      expect((await server.startDraft('new', undefined, '1')).html).toBe('')

      const html = `<p>Thanks, Nadia.</p>${signatureBlockHtml(block!.id, block!.name, block!.inner)}`
      const saved = await server.saveDraft({ ...draft, html }, { server: true })
      // Drafts keep the editor's HTML, the block and its picture: read back on another computer, it is the same.
      const copy = await PostalMime.parse(second.folder('Drafts').messages.at(-1)!.raw)
      expect(copy.attachments.map((a) => a.contentId)).toEqual([`<${cidIn(logo)}>`])
      host.client.prepare('DELETE FROM draft_files').run()
      host.client.prepare('DELETE FROM drafts').run()
      const row = (await rows({ box: 'drafts', account: 'b2c3d4e5' }))[0]
      const opened = await server.draftFromMessage((await server.conversation(row.thread, inbox)).messages.find((m) => m.draft)!.id)
      expect(opened.html).toBe(saved.html)
      expect(splitSignatureBlock(opened.html).block).toEqual(block)
      expect(server.picture(opened.id, logo)).toBe(`data:image/png;base64,${PNG}`)

      await server.sendDraft(opened.id)
      await flush()
      const mail = host.outbox[0].mail as { html: string; text: string; attachments: { cid?: string; contentType: string; contentDisposition?: string }[] }
      // The text as the editor shows it, the signature beside it with its table and styles (never through mailHtml).
      expect(mail.html).toMatch(/^<p style="margin:0">Thanks, Nadia\.<\/p><div class="signature"><table style="border-collapse: collapse"><tr><td style="padding-right: 12px"><img src="cid:[^"]+" alt="Quay" width="48" height="48"><\/td>/)
      expect(mail.html).toContain(`<img src="${logo}"`)
      expect(mail.html).not.toMatch(/badge|sigmaker|data-renshi/)
      expect(mail.attachments).toEqual([expect.objectContaining({ cid: cidIn(logo), contentType: 'image/png', contentDisposition: 'inline' })])
      // The text part: the table's row one line, its cells two spaces apart, the logo as its words.
      expect(mail.text).toBe('Thanks, Nadia.\n[image: Quay]  Ops desk  quay.example (https://quay.example)')
      const raw = second.folder('Sent').messages[0].raw.toString('latin1')
      expect(raw).toMatch(/Content-Type: multipart\/related/i)
      expect(raw).toContain(`Content-ID: <${cidIn(logo)}>`)
      expect(raw).not.toMatch(/https?:\/\/cdn|sigmaker/)
    })

    it('ends the agent’s replies with it, keeps it under update_draft, and leaves it out of what the agent reads', async () => {
      opsSignature()
      await server.sync()
      const crane = await threadOfSubject('Crane 4 report', 'b2c3d4e5')
      const set = await tools.draft_replies.run({ replies: [{ thread: crane, body: 'Thanks, Nadia.' }] }, agent())
      const id = set.items[0].draft!
      const drafted = server.draftOf(id)!
      const { before, block } = splitSignatureBlock(drafted.html)
      expect(before).toBe('<p>Thanks, Nadia.</p>')
      expect(block).toMatchObject({ id: 'ops', name: 'Ops' })
      const status = await said(tools.review_status, await tools.review_status.run({ set: set.id }, agent()))
      expect(status).toContain('Thanks, Nadia.')
      expect(status).not.toMatch(/Ops desk|\[image: Quay\]|<img/)
      const changed = await tools.update_draft.run({ draft: id, body: 'Thanks, Nadia: Thursday works.', revision: drafted.revision! }, agent())
      expect(changed.html).toBe(`<p>Thanks, Nadia: Thursday works.</p>${signatureBlockHtml(block!.id, block!.name, block!.inner)}`)
      expect(changed.previous).toBe(drafted.html)
    })

    it('keeps v1’s signature of a draft written before the blocks under update_draft, and leaves it out of what the agent reads', async () => {
      await server.sync()
      const crane = await threadOfSubject('Crane 4 report', 'b2c3d4e5')
      const set = await tools.draft_replies.run({ replies: [{ thread: crane, body: 'Thanks, Nadia.' }] }, agent())
      const id = set.items[0].draft!
      // As v1 wrote a reply: the text, an empty paragraph, then the signature as text.
      const v1 = '<p></p><p class="signature">Sam Rivera<br>Ops desk</p>'
      host.client.prepare("UPDATE drafts SET draft = json_set(draft, '$.html', ?) WHERE id = ?").run(`<p>Thanks, Nadia.</p>${v1}`, id)
      const status = await said(tools.review_status, await tools.review_status.run({ set: set.id }, agent()))
      expect(status).toContain('Thanks, Nadia.')
      expect(status).not.toContain('Ops desk')
      const changed = await tools.update_draft.run({ draft: id, body: 'Thanks, Nadia: Thursday works.', revision: server.draftOf(id)!.revision! }, agent())
      expect(changed.html).toBe(`<p>Thanks, Nadia: Thursday works.</p>${v1}`)
      // A draft without either keeps none.
      host.client.prepare("UPDATE drafts SET draft = json_set(draft, '$.html', ?) WHERE id = ?").run('<p>Thanks.</p><p class="signature">Not last</p><p>More.</p>', id)
      const plain = await tools.update_draft.run({ draft: id, body: 'Thanks.', revision: server.draftOf(id)!.revision! }, agent())
      expect(plain.html).toBe('<p>Thanks.</p>')
    })
  })

  it('goes with its mailbox: its pictures, and its prefs', async () => {
    opsLogo()
    expect(count("SELECT COUNT(*) AS n FROM signature_files WHERE account = 'b2c3d4e5'")).toBe(1)
    host.accounts.splice(1, 1)
    await server.onAccountRemoved('b2c3d4e5')
    expect(count('SELECT COUNT(*) AS n FROM signature_files')).toBe(0)
    expect(server.prefs().accounts).toEqual({})

    function opsLogo() {
      const { src } = server.addSignaturePicture('b2c3d4e5', { name: 'quay.png', type: 'image/png', data: PNG })
      server.saveSignature('b2c3d4e5', { id: 'ops', name: 'Ops', html: `<img src="${src}" alt="Quay">` })
    }
  })
})

describe('a removed first mailbox', () => {
  it('takes its names, signatures and their pictures with it', async () => {
    await server.sync()
    server.setPrefs({ name: 'Sam Rivera', mailboxName: 'Work' })
    const { src } = server.addSignaturePicture('1', { name: 'logo.png', type: 'image/png', data: PNG })
    server.saveSignature('1', { id: 'full', name: 'Full', html: `<p>Sam<img src="${src}" alt="Logo"></p>` })
    expect(server.signatures('1').signatures).toHaveLength(1)
    host.accounts.splice(0, 1)
    await server.onAccountRemoved('1')
    expect(server.prefs()).toMatchObject({ name: '' })
    expect(server.prefs().mailboxName).toBeUndefined()
    expect(server.prefs().signatures).toBeUndefined()
    expect(server.signatures('1')).toEqual({ signatures: [] })
    expect(host.client.prepare('SELECT COUNT(*) AS n FROM signature_files').get()).toEqual({ n: 0 })
  })

  it('leaves no mailbox once the last is removed: the pages show their empty state, not a mailbox with no address', async () => {
    await server.sync()
    host.accounts.splice(0, 2)
    await server.onAccountRemoved('b2c3d4e5')
    await server.onAccountRemoved('1')
    expect(server.accountsView()).toEqual([])
    // Nothing to sync, and nothing wrong.
    expect(await server.sync()).toBeNull()
  })
})

describe('a mailbox’s state in Settings', () => {
  const view = { state: 'connected' as const }
  it('shows every problem as trouble, with what helps', () => {
    expect(mailboxState(view)).toEqual({ text: 'Connected' })
    expect(mailboxState({ ...view, problem: { kind: 'server', text: 'Command failed.' } })).toEqual({ text: 'Could not sync: Command failed', trouble: 'server', action: 'retry' })
    expect(mailboxState({ ...view, problem: { kind: 'offline', text: 'x' } })).toMatchObject({ trouble: 'offline', action: 'retry' })
    expect(mailboxState({ ...view, problem: { kind: 'password', text: 'Password refused' } })).toMatchObject({ trouble: 'password', action: 'sign-in' })
    expect(mailboxState({ state: 'refused' })).toMatchObject({ trouble: 'password', action: 'sign-in' })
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

  it('gives a picture no more than the text’s width, and writes it as its words in the text', () => {
    expect(emailHtml('<p><img src="cid:a@renshi" alt="Crane"></p>')).toBe('<p style="margin:0"><img style="max-width:100%;height:auto" src="cid:a@renshi" alt="Crane"></p>')
    expect(emailText('<p>See:</p><p><img src="cid:a@renshi" alt="Crane &amp; berth"> and <img src="cid:b@renshi" alt=""></p>')).toBe('See:\n[image: Crane & berth] and [image]')
  })

  it('writes a table’s row as a line, its cells and a cell’s lines two spaces apart, a table inside a cell by its rows', () => {
    expect(emailText('<p>Hi</p><table><tr><td>Sam Rivera</td><td>Berth planning</td></tr><tr><td>+44 20</td><td><p>Quay 4</p><p>Harbourline</p></td></tr></table><p>After</p>')).toBe(
      'Hi\nSam Rivera  Berth planning\n+44 20  Quay 4  Harbourline\nAfter'
    )
    expect(emailText('<table><tr><td><img alt="Logo"></td><td><table><tr><td>Sam</td></tr><tr><td>Ops<br>desk</td></tr></table></td></tr></table>')).toBe('[image: Logo]\nSam\nOps  desk')
  })

  it('keeps a nested list’s indent, and the text after a link never closed', () => {
    expect(emailText('<ul><li><p>Cranes</p><ul><li><p>Crane 2</p></li></ul></li></ul><blockquote><ul><li><ul><li>deep</li></ul></li></ul></blockquote>')).toBe('- Cranes\n  - Crane 2\n> -\n>   - deep')
    expect(emailText('<p>See <a href="https://port.example/b4">the plan</p><p>Thanks, Sam</p>')).toBe('See the plan\nThanks, Sam (https://port.example/b4)')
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
