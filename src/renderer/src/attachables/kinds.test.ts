import '../test-window-api'
import { describe, expect, it, vi } from 'vitest'
import { AppWindowIcon, DownloadIcon, FileCodeIcon, FileTextIcon, FileUpIcon, FlaskConicalIcon, ImageIcon, ListChecksIcon, MessageSquareTextIcon, TextQuoteIcon, TextSelectIcon, VideoIcon, PlugIcon } from 'lucide-react'
import {
  attachableKindIcon,
  attachableKindLabel,
  attachableSummary,
  attachableTabLabel,
  attachableThumbnail,
  attachableWithheld,
  hasInlineText,
  KINDS,
  mentionGroup,
  openAction,
  paperclipGroup,
  paperclipGroups,
  pendingComments,
  refersTo,
  rendererKind,
  wholeRefs,
  withholds
} from '.'
import type { CommentedSession } from './kind'
import { DEFAULT_SETTINGS } from '../../../shared/settings'
import { FIXTURE_KINDS, FIXTURES, FROM_NEWER } from '../../../shared/attachables/test-fixtures'
import { SHARED_KINDS, type Attachable, type AttachableKind } from '../../../shared/attachables'

/** The snapshots were taken from the per-kind switches and tables this registry replaced (lib/artifacts.ts, Chat.tsx). */
const each = <T>(f: (a: Attachable) => T) => Object.fromEntries(FIXTURES.map((a) => [a.id, f(a)]))
describe('renderer Attachable kinds', () => {
  it('has an entry for every kind', () => {
    expect(Object.keys(KINDS).sort()).toEqual(Object.keys(SHARED_KINDS).sort())
    expect([...FIXTURE_KINDS].sort()).toEqual(Object.keys(KINDS).sort())
  })
  it('labels', () => expect(each((a) => attachableKindLabel(a.kind))).toMatchSnapshot())
  it('tab labels', () => {
    mocked.readSettings.mockReturnValue(DEFAULT_SETTINGS)
    expect(each(attachableTabLabel)).toMatchSnapshot()
  })
  it('summaries', () => expect(each(attachableSummary)).toMatchSnapshot())
  it('thumbnails', () => expect(each((a) => attachableThumbnail(a) ?? null)).toMatchSnapshot())
  it('mention groups', () => expect(each(mentionGroup)).toMatchSnapshot())
  it('icons', () => {
    const icons: Record<AttachableKind, unknown> = {
      recording: VideoIcon,
      annotation: MessageSquareTextIcon,
      screenshot: ImageIcon,
      clip: TextSelectIcon,
      'test-batch': FlaskConicalIcon,
      'test-cases': ListChecksIcon,
      download: DownloadIcon,
      'artifact-ref': FileTextIcon,
      upload: FileUpIcon,
      'upload-ref': FileUpIcon,
      'file-ref': FileCodeIcon,
      'plugin-ref': PlugIcon,
      'app-item': AppWindowIcon,
      quote: TextQuoteIcon
    }
    for (const kind of FIXTURE_KINDS) expect(attachableKindIcon(kind)).toBe(icons[kind])
  })
})

// ---- the questions Chat, the paperclip, the message box and the transcript used to ask with `kind ===` ----
// The snapshots were taken from those branches (Chat.tsx, ArtifactPicker, MessageEditor, TranscriptItems) before the
// kinds answered them.
const ALL: Attachable[] = [
  ...FIXTURES,
  // A sent folder upload whose copy is there: its pill opens the Uploads tab.
  { ...(FIXTURES.find((a) => a.id === 'up-big') as Attachable), id: 'up-dir', sent: true, file: 'logs', problem: undefined } as Attachable
]
const mocked = vi.hoisted(() => ({ openAppPages: vi.fn(), openAbsentAppPage: vi.fn(), openTakenOverPage: vi.fn(), readSettings: vi.fn(), readProjects: vi.fn(() => [{ path: '/repo', git: true }]) }))
vi.mock('@/hooks/use-projects', async (original) => ({ ...(await original<object>()), readProjects: mocked.readProjects }))
vi.mock('@/hooks/use-settings', async (original) => ({ ...(await original<object>()), readSettings: mocked.readSettings }))
vi.mock('../../../features/apps/renderer/pages/app-pages', async (original) => ({
  ...(await original<object>()),
  openAppPages: mocked.openAppPages,
  openAbsentAppPage: mocked.openAbsentAppPage,
  openTakenOverPage: mocked.openTakenOverPage
}))
const eachAll = <T>(f: (a: Attachable) => T) => Object.fromEntries(ALL.map((a) => [a.id, f(a)]))
const opened = (a: Attachable, sent: boolean) => {
  const action = openAction(a, { sent, sessionId: 's1', project: '/repo', openExternal: () => {} })
  return typeof action === 'function' ? 'thunk' : action
}

describe('renderer kind questions (K1)', () => {
  it('paperclip', () => expect(eachAll((a) => ({ detached: paperclipGroup(a, []), attached: paperclipGroup(a, [a.id]) }))).toMatchSnapshot())
  it('paperclip groups', () => {
    const groups = paperclipGroups(ALL, ['cases'])
    expect({ Uploads: groups.Uploads.map((a) => a.id), Captures: groups.Captures.map((a) => a.id) }).toMatchSnapshot()
  })
  it('open', () => {
    mocked.readSettings.mockReturnValue(DEFAULT_SETTINGS)
    expect(eachAll((a) => ({ unsent: opened(a, false), sent: opened(a, true) }))).toMatchSnapshot()
  })
  it('open: a test batch or test cases of before the Testing app open in Testing, or in their tab while it stands in', () => {
    const batch = ALL.find((a) => a.kind === 'test-batch')!
    const cases = ALL.find((a) => a.kind === 'test-cases')!
    const testing = (error?: string) => ({ id: 't', app: 'vqa/testing', name: 'Testing', views: [{ id: 'v', name: 'Testing', path: '/', place: 'sessions' }], connectors: { tests: { tools: [], ...(error && { error }) } } })
    mocked.readSettings.mockReturnValue({ ...DEFAULT_SETTINGS, apps: [testing()] })
    const ctx = { sent: true, sessionId: 's1', project: '/repo', openExternal: () => {} }
    ;(openAction(batch, ctx) as () => void)()
    ;(openAction(cases, ctx) as () => void)()
    const { number } = batch as Extract<Attachable, { kind: 'test-batch' }>
    expect(mocked.openTakenOverPage.mock.calls).toEqual([
      ['s1', { app: 'vqa/testing', appName: 'Testing', path: `/batches/${number}`, kept: `Batch ${number}` }],
      ['s1', expect.objectContaining({ app: 'vqa/testing', path: '/cases' })]
    ])
    // Installed and down: the tabs of before are back, and open them.
    mocked.readSettings.mockReturnValue({ ...DEFAULT_SETTINGS, apps: [testing('It did not build.')] })
    expect(openAction(batch, ctx)).toBe('reveal')
    expect([attachableTabLabel(batch), attachableTabLabel(cases)]).toEqual(['Test Results', 'Test Cases'])
    // A project that is no Git repository has Testing too: down there, the tabs of before stand in as well.
    mocked.readProjects.mockReturnValueOnce([{ path: '/repo', git: false }])
    expect(openAction(batch, ctx)).toBe('reveal')
  })
  it('open: an app item opens in its app, a tab of the session its chip is in', () => {
    const issue = ALL.find((a) => a.id === 'issue') as Extract<Attachable, { kind: 'app-item' }>
    const installation = { id: 'linear', app: 'vqa/linear', name: 'Linear', createdAt: 0, views: [] }
    mocked.readSettings.mockReturnValue({ ...DEFAULT_SETTINGS, apps: [installation] })
    const urls: string[] = []
    const ctx = { sent: true, sessionId: 'chips', project: '/repo', openExternal: (url: string) => urls.push(url) }
    const item = { ...issue.item, path: '/issues/ACM-142' }
    const click = (a: Attachable) => (openAction(a, ctx) as () => void)()
    click({ ...issue, installation: { id: 'linear', name: 'Linear' }, item })
    expect(mocked.openAppPages).toHaveBeenCalledWith('chips', [{ installationId: 'linear', path: '/issues/ACM-142', url: item.url, name: `${item.key} ${item.title}` }], 'user')
    expect(urls).toEqual([])
    // Uninstalled since: a tab saying so, with what the session keeps of it.
    click({ ...issue, installation: { id: 'gone', name: 'Linear' }, item })
    expect(mocked.openAbsentAppPage).toHaveBeenCalledWith('chips', {
      installationId: 'gone',
      path: '/issues/ACM-142',
      url: item.url,
      name: `${item.key} ${item.title}`,
      absent: { app: issue.app.id, appName: issue.app.name, kept: `${item.key} ${item.title}` }
    })
    expect(mocked.openAppPages).toHaveBeenCalledTimes(1)
    // One with no page in the app: its page on the web.
    click({ ...issue, installation: { id: 'gone', name: 'Linear' }, item: { ...item, path: undefined } })
    expect(urls).toEqual([item.url])
  })
  it('open: an app item without an installation opens its page on the web', () => {
    const issue = ALL.find((a) => a.id === 'issue') as Extract<Attachable, { kind: 'app-item' }>
    const urls: string[] = []
    const action = openAction({ ...issue, installation: undefined }, { sent: false, sessionId: 's1', project: '/repo', openExternal: (url) => urls.push(url) })
    if (typeof action === 'function') action()
    expect(urls).toEqual(['https://linear.app/acme/issue/ACM-142'])
  })
  it('open: a plugin\'s pill has no tab to show it in, so a click does nothing', () => {
    const sowhat = ALL.find((a) => a.kind === 'plugin-ref')!
    const urls: string[] = []
    const action = openAction(sowhat, { sent: true, sessionId: 's1', project: '/repo', openExternal: (url) => urls.push(url) })
    expect(typeof action).toBe('function')
    ;(action as () => void)()
    expect(urls).toEqual([])
    expect([paperclipGroup(sowhat, []), paperclipGroup(sowhat, [sowhat.id]), mentionGroup(sowhat)]).toEqual([null, null, null])
  })
  it('inline text', () => expect(eachAll(hasInlineText)).toMatchSnapshot())
  it('refers to', () => expect(eachAll((a) => refersTo(a) ?? null)).toMatchSnapshot())
  it('whole refs', () => expect([...wholeRefs(ALL)]).toMatchSnapshot())
  it('pending comments: the unsent ones on a whole artifact, and on a file of the session\'s folder', () => {
    const comments = [{ artifactId: 'doc', status: 'open' }, { artifactId: 'doc', status: 'sent' }, { artifactId: 'app', status: 'open' }]
    const fileComments = [{ path: 'src/pay.ts', status: 'open' }, { path: 'src/pay.ts', status: 'open' }, { path: 'src/pay.ts', status: 'resolved' }, { path: 'src', status: 'open' }]
    const session = { meta: { cwd: '/repo' }, comments, fileComments } as unknown as CommentedSession
    const counts = (s: CommentedSession) => Object.fromEntries(Object.entries(eachAll((a) => pendingComments(a, s))).filter(([, n]) => n))
    expect(counts(session)).toEqual({ ref: 1, src: 2 })
    // The same name in the app repository is another file.
    expect(counts({ ...session, meta: { cwd: '/other' } } as CommentedSession)).toEqual({ ref: 1 })
  })
  it('a comment count: what went with the message, else what would go', () => {
    const count = (id: string, pending: number) => {
      const a = ALL.find((x) => x.id === id)!
      return rendererKind(a).pill.count!(a, pending)
    }
    expect([count('src', 2), count('src', 0), count('src-commented', 0), count('ref', 5)]).toEqual([2, 0, 2, 1])
  })
  it('withheld (the struck-through pill)', () => {
    expect(ALL.filter(withholds).map((a) => a.kind)).toEqual(['upload', 'upload', 'upload', 'upload'])
    expect(eachAll((a) => attachableWithheld(a) ?? null)['up-big']).toBe('too large')
  })
})

describe('an Attachable only a newer Renshi knows', () => {
  it('is a quiet pill, offered nowhere, whose click does nothing', () => {
    expect(attachableKindLabel(FROM_NEWER.kind)).toBe('Needs a newer Renshi')
    expect(attachableKindIcon(FROM_NEWER.kind)).toBe(rendererKind(FROM_NEWER).icon)
    expect([attachableSummary(FROM_NEWER), attachableTabLabel(FROM_NEWER), attachableThumbnail(FROM_NEWER)]).toEqual(['', '', undefined])
    expect([mentionGroup(FROM_NEWER), paperclipGroup(FROM_NEWER, ['newer']), refersTo(FROM_NEWER), hasInlineText(FROM_NEWER)]).toEqual([null, null, undefined, false])
    expect(openAction(FROM_NEWER, { sent: true, sessionId: 's', project: '/repo', openExternal: () => {} })).toBeTypeOf('function')
  })
})
