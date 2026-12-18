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
const { threadOf, hash } = await import('./sync')
const { emailHtml, emailText } = await import('./compose')
const { htmlText, mailHtml } = await import('./text')
const { mailboxState } = await import('./format')
const { REVIEW_SAVE_MS } = await import('./agent/data')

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

describe('a mailbox’s name in Mail', () => {
  it('is kept per mailbox (the first one’s at the top, as v1’s fields), shown for it, and goes with it', async () => {
    server.setPrefs({ mailboxName: 'Work', accounts: { b2c3d4e5: { name: 'Ops desk', signature: '', mailboxName: ' Quay ' } } })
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
    server.setPrefs({ accounts: { b2c3d4e5: { name: '', signature: '', mailboxName: 'work' } } })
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
  // A PNG of one pixel.
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  const MB = 1024 * 1024
  const bytes = (n: number) => Buffer.alloc(n, 1).toString('base64')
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

describe('a removed first mailbox', () => {
  it('takes its names and signature with it', async () => {
    await server.sync()
    server.setPrefs({ name: 'Sam Rivera', signature: 'Sam\nHarbourline', mailboxName: 'Work' })
    host.accounts.splice(0, 1)
    await server.onAccountRemoved('1')
    expect(server.prefs()).toMatchObject({ name: '', signature: '' })
    expect(server.prefs().mailboxName).toBeUndefined()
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
