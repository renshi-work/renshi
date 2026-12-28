import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Settings } from '../../../shared/app-settings'
import type { Project } from '../../../shared/core/projects'
import type { ChatMeta, SessionMeta } from '../../../shared/core/sessions'
import { QA_PROFILE_ID, STARTER_PROFILES } from '../../../shared/profiles'
import type { DynamicWorkspaceTab } from '@/workspace/tab-entry'
import type { PaletteFocus } from './focus'
import { rankRows } from './rank'
import type * as Rows from './rows'
import type { RowSources } from './rows'

/** Something any property of which, called or not, answers again: what the rows' modules read when they load. */
const anything: unknown = new Proxy(() => anything, { get: () => anything })
let { messageRows, openRows, openingGroups, pageGroups, paletteRows } = {} as typeof Rows
beforeAll(async () => {
  vi.stubGlobal('window', { api: anything, addEventListener: () => undefined })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  ;({ messageRows, openRows, openingGroups, pageGroups, paletteRows } = await import('./rows'))
})

// The design's examples (DUC-1490): the same text gives the same rows first.
const chat = (slot: number, name: string, more: Partial<ChatMeta> = {}) => ({ id: `c${slot}`, name, slot, provider: 'claude', status: 'idle', profile: QA_PROFILE_ID, ...more }) as ChatMeta
const session = (id: string, title: string, project: string, chats: ChatMeta[], at: number) =>
  ({ id, title, project, chats, activeChat: chats[0].id, createdAt: at, updatedAt: at, activityAt: at }) as unknown as SessionMeta
const project = (name: string) => ({ path: `/code/${name}`, name, addedAt: 0 }) as Project

const active = session('s1', 'Column order in the orders table', '/code/renshi-web', [chat(42, 'Column order', { status: 'running' }), chat(43, 'Event log filters'), chat(44, 'Tests')], 90)
const waiting = session('s2', 'Refund webhook retries twice', '/code/checkout-api', [chat(1, 'Refund', { waiting: true, status: 'running' })], 80)
const sessions = [
  active,
  waiting,
  session('s3', 'Newsletter signup form', '/code/renshi-web', [chat(1, 'Newsletter')], 70),
  session('s4', 'Sales export times out', '/code/checkout-api', [chat(1, 'Sales')], 60)
]
const view = (name: string, app: string) => ({ value: `app:${name}`, name, app, icon: () => null }) as unknown as DynamicWorkspaceTab
const sources = (more: Partial<RowSources> = {}): RowSources => ({
  settings: { projects: {}, profiles: STARTER_PROFILES, apps: [] } as unknown as Settings,
  sessions,
  chip: null,
  projects: [project('renshi-web'), project('checkout-api')],
  active,
  artifacts: [],
  openInApps: [],
  absent: [],
  unoffered: ['tests', 'batches', 'downloads'],
  views: [view('Sales dashboard', 'Metrics'), view('Release checklist', 'Checklists')],
  listToggle: null,
  browserShown: true,
  find: true,
  save: true,
  feedback: false,
  ...more
})
const CHAT = { area: 'chat' } as PaletteFocus
const BROWSER = { area: 'browser', id: 'b' } as PaletteFocus
const search = (text: string, { recent = [] as string[], here = CHAT, src = sources() } = {}) =>
  rankRows(paletteRows(src), text, { recent, here: here.area === 'app' ? 'page' : here.area }).map((r) => r.label)
const opening = (src: RowSources, { recent = [] as string[], focus = CHAT } = {}) =>
  openingGroups(paletteRows(src), { open: openRows(src), recent, focus, active: src.active, page: pageGroups(src.page) }).map((g) => [g.heading, g.rows.map((r) => r.label)])

// An app's page on screen (Mail, the design's), as the window's command store gives it.
const mail: RowSources['page'] = {
  place: 'p1',
  installation: 'mail-1',
  name: 'Mail',
  title: 'Meridian arrival moved to Tuesday',
  groups: [
    {
      title: 'This conversation',
      commands: [
        { id: 'reply', label: 'Reply', icon: 'reply', keys: ['r'] },
        { id: 'archive', label: 'Archive', icon: 'archive', keys: ['e'] },
        { id: 'attach', label: 'Attach to chat…', icon: 'paperclip' }
      ]
    },
    { title: 'Mail', commands: [{ id: 'new', label: 'New message', keys: ['c'] }, { id: 'inbox', label: 'Go to Inbox', keys: ['g i'] }] }
  ]
}
const APP = { area: 'app', place: 'p1', installation: 'mail-1' } as PaletteFocus

describe('typing', () => {
  it('“ne”: the chat’s commands first, the last picked before them, the app’s, sessions’ and browser’s, then things', () => {
    const found = search('ne', { recent: ['cmd:nextChat'] })
    expect(found.slice(0, 3)).toEqual(['Next chat', 'New chat', 'Next turn'])
    const at = (label: string) => found.indexOf(label)
    const order = ['New session', 'Next session', 'Next browser tab', 'Newsletter signup form', 'Name branches after the session'].map(at)
    expect(order.slice(0, 4)).not.toContain(-1)
    expect(order.slice(0, 4)).toEqual([...order.slice(0, 4)].sort((a, b) => a - b))
  })
  it('“ne” with the browser focused: its commands first', () => {
    expect(search('ne', { here: BROWSER })[0]).toMatch(/browser tab$/)
  })
  it('“cls”: letters in order', () => {
    const idle = { ...active, chats: active.chats.map((c) => ({ ...c, status: 'idle' as const })) }
    const found = search('cls', { src: sources({ active: idle }) })
    expect(found[0]).toBe('Close chat')
    expect(found).toContain('Close browser tab')
    // Its agent works: it cannot close.
    expect(search('cls')).not.toContain('Close chat')
  })
  it('“open”: every view of the session, as its + menu lists them', () => {
    const views = openRows(sources()).map((r) => r.label)
    expect(views).toContain('Open Sales dashboard')
    expect(search('open').slice(0, views.length)).toEqual(views)
  })
  it('a view held back by the + menu is found by its name, one the session lacks is not', () => {
    expect(search('downloads')[0]).toBe('Open downloads')
    expect(search('downloads', { src: sources({ absent: ['downloads'] }) })).not.toContain('Open downloads')
  })
  it('a view by what its app does; named after its app, no grey word', () => {
    const testing = { ...view('Testing', 'Testing'), description: 'List, run and set up the Playwright tests of a project' } as DynamicWorkspaceTab
    const src = sources({ views: [testing] })
    expect(search('playwright', { src })).toContain('Open Testing')
    const row = paletteRows(src).find((r) => r.label === 'Open Testing')
    expect([row?.detail, row?.named, row?.unavailable]).toEqual(['', undefined, undefined])
  })
  it('a view its app cannot show in this project: found greyed, saying why, never in the Open group', () => {
    const off = { ...view('Testing', 'Testing'), value: 'app:off:t', unavailable: 'Needs a Git repository' } as DynamicWorkspaceTab
    const src = sources({ views: [off] })
    expect(paletteRows(src).find((r) => r.label === 'Open Testing')?.unavailable).toBe('Needs a Git repository')
    expect(search('testing', { src })[0]).toBe('Open Testing')
    expect(openRows(src).map((r) => r.label)).not.toContain('Open Testing')
  })
  it('a site view: in the Open group after the apps’ views, found by its site; one on a gone identity is not listed', () => {
    const siteViews = [
      { id: 'v1', identity: 'work', url: 'https://tidemail.example/mail/inbox', name: 'Tidemail' },
      { id: 'v2', identity: 'gone', url: 'https://wiki.example/', name: 'Quayside Wiki' }
    ]
    const settings = { ...sources().settings, browserIdentities: [{ id: 'work', name: 'Work', createdAt: 0 }], projects: { '/code/renshi-web': { siteViews } } } as unknown as Settings
    const src = sources({ settings })
    const open = openRows(src)
    expect(open.map((r) => r.label).slice(open.findIndex((r) => r.label === 'Open Release checklist'), -1)).toEqual(['Open Release checklist', 'Open Tidemail', 'Open files', 'Open changes', 'Open notes', 'Open context'])
    expect(open.find((r) => r.label === 'Open Tidemail')?.command).toEqual({ type: 'open-site-view', id: 'v1' })
    expect(search('tidemail', { src })[0]).toBe('Open Tidemail')
    expect(search('quayside', { src })).not.toContain('Open Quayside Wiki')
  })
  it('“Add page as a view” only while the browser on screen is on an identity’s page the project has no view of', () => {
    expect(search('add page as a view', { src: sources({ pageView: true }) })[0]).toBe('Add page as a view')
    expect(search('add page as a view')).not.toContain('Add page as a view')
  })
  it('“sales”: the view, then the session', () => {
    expect(search('sales').slice(0, 2)).toEqual(['Open Sales dashboard', 'Sales export times out'])
  })
  it('“tab”: what is named tab, and what has the Tab key', () => {
    const found = search('tab')
    expect(found.slice(0, 2)).toEqual(['Next chat', 'Previous chat'])
    expect(found).toContain('New browser tab')
  })
  it('“keys”: the shortcuts page, once, then the key that sends', () => {
    const found = search('keys').filter((l) => l === 'Keyboard shortcuts' || l === 'Send messages with')
    expect(found).toEqual(['Keyboard shortcuts', 'Send messages with'])
  })
  it('in the terminal, its commands first', () => {
    const src = sources({ settings: { projects: { '/code/renshi-web': { runScript: 'pnpm dev' } }, profiles: STARTER_PROFILES, apps: [] } as unknown as Settings })
    const recent = ['cmd:newChat']
    expect(search('open', { src, here: { area: 'terminal' } })[0]).toBe('Open terminal')
    expect(search('run', { src, recent, here: { area: 'terminal' } })[0]).toBe('Run pnpm dev')
  })
  it('finds an open chat of the session', () => {
    expect(search('event')).toContain('Event log filters')
  })
  it('gives nothing for a sentence, which can become a message', () => {
    expect(search('rebase onto main')).toEqual([])
    expect(messageRows('rebase onto main', active, [project('renshi-web')]).map((r) => r.label)).toEqual(['Write in Chat 42', 'New session'])
    expect(messageRows('x', null, []).map((r) => r.label)).toEqual(['New session'])
    // The project is named when there is only one: else New session asks for it.
    expect(messageRows('x', null, [project('renshi-web')])[0]).toMatchObject({ detail: 'renshi-web' })
    expect(messageRows('x', null, [project('renshi-web'), project('docs')])[0]).toMatchObject({ detail: '', project: undefined })
  })
  it('gives every row its own id', () => {
    const ids = paletteRows(sources()).map((r) => r.id)
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })
})

describe('the opening list', () => {
  it('in a chat: recent, who waits, the chat, the views', () => {
    const groups = opening(sources(), { recent: ['cmd:nextChat', 'session:gone', 'session:s3', 'session:s4'] })
    expect(groups.slice(0, 3)).toEqual([
      ['Recent', ['Next chat', 'Newsletter signup form']],
      ['Needs you', ['Refund webhook retries twice']],
      ['Chat 42', ['New chat', 'Stop agent']]
    ])
    expect(groups[3][0]).toBe('Open')
    expect(groups[3][1]).toContain('Open terminal')
    expect(groups).toHaveLength(4)
  })
  it('Stop agent only while the chat on screen works', () => {
    const chats = active.chats.map((c) => ({ ...c, status: c.slot === 43 ? ('running' as const) : ('idle' as const) }))
    const groups = opening(sources({ active: { ...active, chats } }))
    expect(groups.find(([heading]) => heading === 'Chat 42')).toEqual(['Chat 42', ['New chat']])
    expect(search('stop agent', { src: sources({ active: { ...active, chats } }) })).not.toContain('Stop agent')
  })
  it('in the browser: that tab’s commands, New chat still there', () => {
    const groups = opening(sources(), { focus: BROWSER })
    expect(groups[1]).toEqual(['This tab', ['Take screenshot', 'Comment on an element', 'Reload page', 'Find']])
    expect(groups[2][1]).toContain('New chat')
  })
  it('without a session: where to start', () => {
    const groups = opening(sources({ active: null, views: [] }), {})
    expect(groups.map((g) => g[0])).toEqual(['Needs you', 'Start'])
    expect(groups[1][1]).toEqual(['New session', 'Add project folder…'])
  })
  it('the first time: the app’s first steps', () => {
    expect(opening(sources({ active: null, views: [], sessions: [], projects: [] }))).toEqual([['Start', ['New session', 'Add project folder…', 'Keyboard shortcuts', 'Settings']]])
  })
})

describe('the new session page (a draft)', () => {
  const page = (separate = false) =>
    ({ ...session('d1', 'New session', '/code/renshi-web', [chat(1, 'Chat 1')], 95), draft: { separate, git: true } }) as SessionMeta
  const onPage = (separate = false) => sources({ active: null, newPage: page(separate), unoffered: ['tests', 'batches'] })
  const opens = (src: RowSources) => openRows(src).filter((r) => !r.disabled).map((r) => r.label)

  it('lists every row of its + menu in that order, only what opens there plain, the rest greyed with no words of their own', () => {
    const open = openRows(onPage())
    expect(open.map((r) => r.label)).toEqual(openRows(sources({ unoffered: ['tests', 'batches'] })).map((r) => r.label))
    expect(opens(onPage())).toEqual(['Open browser', 'Open Sales dashboard', 'Open Release checklist', 'Open files'])
    expect(open.find((r) => r.label === 'Open terminal')).toMatchObject({ disabled: 'first-message' })
    expect(open.every((r) => !r.unavailable)).toBe(true)
  })

  it('opens on that group, one muted line saying why the greyed rows are, then where to start', () => {
    const src = onPage()
    const groups = openingGroups(paletteRows(src), { open: openRows(src), recent: [], focus: CHAT, active: null })
    expect(groups.map((g) => [g.heading, g.footer])).toEqual([
      ['Needs you', undefined],
      ['Open', ['Greyed items come with the first message']],
      ['Start', undefined]
    ])
  })

  it('with a separate copy chosen: Files greyed too, with its own line', () => {
    const src = onPage(true)
    expect(opens(src)).not.toContain('Open files')
    expect(openRows(src).find((r) => r.label === 'Open files')?.disabled).toBe('separate-copy')
    const groups = openingGroups(paletteRows(src), { open: openRows(src), recent: [], focus: CHAT, active: null })
    expect(groups.find((g) => g.id === 'open')?.footer).toEqual(['Greyed items come with the first message', 'Files: in a separate copy, made when the message is sent'])
  })

  it('typed: its rows are found, the greyed ones too, and none of a session’s; a greyed pick is not offered again', () => {
    const src = onPage()
    expect(search('terminal', { src })[0]).toBe('Open terminal')
    expect(search('new chat', { src })).not.toContain('New chat')
    const groups = openingGroups(paletteRows(src), { open: openRows(src), recent: ['view:terminal', 'view:files'], focus: CHAT, active: null })
    expect(groups.find((g) => g.id === 'recent')?.rows.map((r) => r.label)).toEqual(['Open files'])
  })
})

describe("an app's page on screen", () => {
  it('opens on its groups, in its order, each row with its key, the last ending with its keyboard shortcuts', () => {
    const groups = pageGroups(mail)
    expect(groups.map((g) => [g.heading, g.rows.map((r) => [r.label, r.keys])])).toEqual([
      ['This conversation', [['Reply', 'r'], ['Archive', 'e'], ['Attach to chat…', undefined]]],
      ['Mail', [['New message', 'c'], ['Go to Inbox', 'g i'], ['Mail’s keyboard shortcuts', '?']]]
    ])
    expect(groups[0].rows[1]).toMatchObject({ id: 'app-command:mail-1:This conversation:archive', command: { type: 'app-command', place: 'p1', id: 'archive', group: 'This conversation' } })
    expect(groups[1].rows[2].command).toEqual({ type: 'app-shortcuts', place: 'p1' })
    // A page without keys has no sheet to open.
    expect(pageGroups({ ...mail, groups: [{ title: 'Mail', commands: [{ id: 'new', label: 'New message' }] }] })[0].rows.map((r) => r.label)).toEqual(['New message'])
  })
  it('as the screen (a sidebar view, the full app): its groups, then Renshi’s', () => {
    const groups = opening(sources({ active: null, views: [], page: mail }), { focus: APP })
    expect(groups.map((g) => g[0])).toEqual(['This conversation', 'Mail', 'Needs you', 'Start'])
  })
  it('in a session, the keyboard in the page: its groups first; in the chat: after the chat’s', () => {
    expect(opening(sources({ page: mail }), { focus: APP }).map((g) => g[0])).toEqual(['This conversation', 'Mail', 'Needs you', 'Chat 42', 'Open'])
    expect(opening(sources({ page: mail })).map((g) => g[0])).toEqual(['Needs you', 'Chat 42', 'This conversation', 'Mail', 'Open'])
  })
  it('typing ranks its commands with the rest, saying where they act', () => {
    const src = sources({ page: mail })
    const found = rankRows(paletteRows(src), 'arch', { recent: [], here: 'page' })
    expect(found[0]).toMatchObject({ label: 'Archive', detail: 'Mail · this conversation', keys: 'e' })
    // Found by its key's name too.
    expect(search('inbox', { src, here: APP })[0]).toBe('Go to Inbox')
  })
})
