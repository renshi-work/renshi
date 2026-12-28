import { describe, expect, it } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { WorkspaceTab } from '../../../shared/core/workspace'
import {
  INITIAL_PILLS,
  dispatchPills,
  draftPillDisabled,
  launchFooter,
  launchItems,
  launcherGap,
  launcherShows,
  launcherShowsNames,
  newAgentItems,
  pillTarget,
  pillsReducer,
  readPills,
  recordingsRose,
  subscribePills,
  type PillKey,
  type PillsAction,
  type PillsState
} from './pills'

const run = (actions: PillsAction[], state: PillsState = INITIAL_PILLS) => actions.reduce(pillsReducer, state)
const open = (...keys: PillKey[]): PillsAction[] => keys.map((key) => ({ type: 'open', key }))

describe('pillsReducer', () => {
  it('starts with no pills and the workspace hidden', () => {
    expect(INITIAL_PILLS).toMatchObject({ order: [], shown: null, previous: null, hidden: true, userHid: false, seen: null })
  })

  it('open appends a pill and shows it with the workspace', () => {
    const s = run(open('tab:changes', 'tab:artifacts'))
    expect(s).toMatchObject({ order: ['tab:changes', 'tab:artifacts'], shown: 'tab:artifacts', hidden: false })
  })

  it('opening an existing pill only shows it', () => {
    const s = run(open('tab:changes', 'tab:artifacts', 'tab:changes'))
    expect(s.order).toEqual(['tab:changes', 'tab:artifacts'])
    expect(s.shown).toBe('tab:changes')
  })

  it('showing a pill shows the workspace with it; the shown one stays shown', () => {
    const s = run([...open('tab:changes', 'tab:files'), { type: 'show', key: 'tab:changes' }])
    expect(s).toMatchObject({ shown: 'tab:changes', hidden: false })
    expect(run([{ type: 'show', key: 'tab:changes' }], s)).toBe(s)
  })

  it('showing a pill while the workspace is hidden shows it again, userHid cleared', () => {
    const s = run([...open('tab:changes'), { type: 'hide' }, { type: 'show', key: 'tab:changes' }])
    expect(s).toMatchObject({ hidden: false, userHid: false })
  })

  it('show ignores a pill that is not open; without a key it shows the workspace', () => {
    const s = run(open('tab:changes'))
    expect(pillsReducer(s, { type: 'show', key: 'tab:files' })).toBe(s)
    const hidden = run([{ type: 'hide' }], s)
    expect(run([{ type: 'show' }], hidden)).toMatchObject({ shown: 'tab:changes', hidden: false, userHid: false })
  })

  it('closing the shown pill shows the one after it, else the one before', () => {
    const s = run(open('tab:changes', 'tab:files', 'tab:notes', 'tab:files'))
    expect(run([{ type: 'close', key: 'tab:files' }], s)).toMatchObject({ order: ['tab:changes', 'tab:notes'], shown: 'tab:notes' })
    const last = run([{ type: 'show', key: 'tab:notes' }, { type: 'close', key: 'tab:notes' }], s)
    expect(last).toMatchObject({ order: ['tab:changes', 'tab:files'], shown: 'tab:files', hidden: false })
  })

  it('closing another pill keeps the shown one', () => {
    const s = run([...open('tab:changes', 'tab:files'), { type: 'close', key: 'tab:changes' }])
    expect(s).toMatchObject({ order: ['tab:files'], shown: 'tab:files' })
  })

  it('closing the last pill hides the workspace and clears shown, without userHid', () => {
    const s = run([...open('tab:changes'), { type: 'close', key: 'tab:changes' }])
    expect(s).toMatchObject({ order: [], shown: null, hidden: true, userHid: false })
  })

  it('the Terminal is a pill: opened, shown and closed like a tab', () => {
    const s = run(open('terminal'))
    expect(s).toMatchObject({ order: ['terminal'], shown: 'terminal', hidden: false, userHid: false })
    const hid = run([...open('tab:changes'), { type: 'hide' }, ...open('terminal')])
    expect(hid).toMatchObject({ order: ['tab:changes', 'terminal'], shown: 'terminal', hidden: false, userHid: false })
    expect(run([{ type: 'close', key: 'terminal' }], s)).toMatchObject({ order: [], shown: null, hidden: true })
  })

  it('shells found give the Terminal its pill without showing it; none closes it', () => {
    const found = run([{ type: 'terminal', open: true }])
    expect(found).toMatchObject({ order: ['terminal'], shown: 'terminal', hidden: true })
    expect(pillsReducer(found, { type: 'terminal', open: true })).toBe(found)
    const behind = run([...open('tab:files'), { type: 'terminal', open: true }])
    expect(behind).toMatchObject({ order: ['tab:files', 'terminal'], shown: 'tab:files', hidden: false })
    expect(run([{ type: 'terminal', open: false }], behind)).toMatchObject({ order: ['tab:files'], shown: 'tab:files', hidden: false })
    expect(pillsReducer(INITIAL_PILLS, { type: 'terminal', open: false })).toBe(INITIAL_PILLS)
  })

  it('the last shell closed with the Terminal alone hides the workspace, not as the user', () => {
    const s = run([...open('terminal'), { type: 'terminal', open: false }])
    expect(s).toMatchObject({ order: [], hidden: true, userHid: false })
    const withPill = run([...open('tab:files', 'terminal'), { type: 'terminal', open: false }])
    expect(withPill).toMatchObject({ order: ['tab:files'], shown: 'tab:files', hidden: false })
  })

  it('back shows the pill shown before (⌘J leaving the Terminal), and toggles between the two', () => {
    const s = run(open('browser:a', 'tab:files', 'terminal'))
    const back = run([{ type: 'back' }], s)
    expect(back).toMatchObject({ shown: 'tab:files', previous: 'terminal', hidden: false })
    expect(run([{ type: 'back' }], back)).toMatchObject({ shown: 'terminal', previous: 'tab:files' })
  })

  it('back with no earlier pill still open hides the workspace, not as the user', () => {
    expect(run([...open('terminal'), { type: 'back' }])).toMatchObject({ shown: 'terminal', hidden: true, userHid: false })
    const closed = run([...open('tab:files', 'terminal'), { type: 'close', key: 'tab:files' }, { type: 'back' }])
    expect(closed).toMatchObject({ order: ['terminal'], hidden: true, userHid: false })
  })

  it('the launcher shows only with no pills and the workspace hidden', () => {
    expect(launcherShows(INITIAL_PILLS)).toBe(true)
    expect(launcherShows(run(open('terminal')))).toBe(false)
    expect(launcherShows(run([...open('terminal'), { type: 'hide' }]))).toBe(false)
    expect(launcherShows(run([...open('tab:files'), { type: 'hide' }]))).toBe(false)
  })

  it('the agent opening something shows the workspace, unless the user hid it', () => {
    const seen = new Set<PillKey>(['browser:b1'])
    expect(run([{ type: 'agentOpened', keys: ['browser:b1'], seen }])).toMatchObject({ order: ['browser:b1'], shown: 'browser:b1', hidden: false, seen })
    const hid = run([...open('tab:changes'), { type: 'hide' }, { type: 'agentOpened', keys: ['browser:b1'], seen }])
    expect(hid).toMatchObject({ order: ['tab:changes', 'browser:b1'], shown: 'browser:b1', hidden: true, userHid: true })
  })

  it('in the browser\'s full screen the agent\'s item joins the pills without taking the screen', () => {
    const seen = new Set<PillKey>(['browser:b1', 'tab:artifacts'])
    const before = run([...open('browser:b1')])
    const held = run([{ type: 'agentOpened', keys: ['tab:artifacts'], seen, hold: true }], before)
    expect(held).toMatchObject({ order: ['browser:b1', 'tab:artifacts'], shown: 'browser:b1', hidden: false, seen })
    const hidden = run([{ type: 'agentOpened', keys: ['tab:artifacts'], seen, hold: true }], { ...before, hidden: true })
    expect(hidden).toMatchObject({ shown: 'browser:b1', hidden: true })
  })

  it('the agent opening several shows the one asked for, and leaves what it had open as seen', () => {
    const seen = new Set<PillKey>(['browser:b1'])
    const s = run([{ type: 'agentOpened', keys: ['app:page:1', 'app:page:2', 'app:page:1'], shown: 'app:page:1' }], { ...INITIAL_PILLS, seen })
    expect(s).toMatchObject({ order: ['app:page:1', 'app:page:2'], shown: 'app:page:1', hidden: false, seen })
    const hid = run([{ type: 'hide' }, { type: 'agentOpened', keys: ['app:page:2'], shown: 'app:page:2' }], s)
    expect(hid).toMatchObject({ shown: 'app:page:2', hidden: true, userHid: true })
  })

  it('a pill replaced by another gives it its place, shown', () => {
    const s = run(open('tab:files', 'app:page:1', 'tab:changes', 'app:page:1'))
    const kept = run([{ type: 'replace', key: 'app:page:1', by: 'app:view' }], s)
    expect(kept).toMatchObject({ order: ['tab:files', 'app:view', 'tab:changes'], shown: 'app:view', previous: 'tab:changes', hidden: false })
    const behind = run([{ type: 'show', key: 'tab:files' }, { type: 'replace', key: 'app:page:1', by: 'app:view' }], s)
    expect(behind).toMatchObject({ order: ['tab:files', 'app:view', 'tab:changes'], shown: 'app:view', previous: 'tab:files' })
    expect(pillsReducer(s, { type: 'replace', key: 'app:page:9', by: 'app:view' })).toBe(s)
  })

  it('the agent still opens a workspace emptied by closing its last pill', () => {
    // Closing the last pill is no hide by the user: the agent may show the workspace again.
    const s = run([...open('tab:changes'), { type: 'close', key: 'tab:changes' }, { type: 'agentOpened', keys: ['tab:artifacts'], seen: new Set() }])
    expect(s).toMatchObject({ hidden: false, shown: 'tab:artifacts' })
  })

  it('an explicit open clears userHid', () => {
    const s = run([...open('tab:changes'), { type: 'hide' }, ...open('tab:files')])
    expect(s).toMatchObject({ hidden: false, userHid: false, shown: 'tab:files' })
  })

  it('syncBrowsers appends new browsers without showing the workspace and closes gone ones', () => {
    const s = run([{ type: 'syncBrowsers', ids: ['a', 'b'] }])
    expect(s).toMatchObject({ order: ['browser:a', 'browser:b'], hidden: true })
    const t = run([...open('tab:changes', 'browser:b'), { type: 'syncBrowsers', ids: ['a', 'c'] }], s)
    expect(t).toMatchObject({ order: ['browser:a', 'tab:changes', 'browser:c'], shown: 'tab:changes' })
    expect(run([{ type: 'syncBrowsers', ids: [] }], s)).toMatchObject({ order: [], shown: null, hidden: true, userHid: false })
  })

  it('pruneAbsent closes the pills of absent tabs and gone app views', () => {
    const s = run([...open('tab:batches', 'app:v1', 'app:v2', 'tab:files', 'tab:tests'), { type: 'pruneAbsent', absent: ['tests', 'batches'], appViews: ['app:v2'] }])
    expect(s).toMatchObject({ order: ['app:v2', 'tab:files'], shown: 'tab:files' })
    const keep = run([...open('app:v1'), { type: 'pruneAbsent', absent: [] }])
    expect(keep.order).toEqual(['app:v1'])
  })

  it('reorder moves a pill before or after another', () => {
    const s = run(open('tab:changes', 'tab:files', 'browser:a'))
    expect(run([{ type: 'reorder', key: 'browser:a', target: 'tab:changes', side: 'before' }], s).order).toEqual(['browser:a', 'tab:changes', 'tab:files'])
    expect(run([{ type: 'reorder', key: 'tab:changes', target: 'tab:files', side: 'after' }], s).order).toEqual(['tab:files', 'tab:changes', 'browser:a'])
    expect(pillsReducer(s, { type: 'reorder', key: 'tab:notes', target: 'tab:files', side: 'after' })).toBe(s)
  })

  it('launcher names: the chevron wins, else a list before the first message', () => {
    expect(launcherShowsNames(INITIAL_PILLS, true)).toBe(true)
    expect(launcherShowsNames(INITIAL_PILLS, false)).toBe(false)
    const s = run([{ type: 'setLauncherNames', names: true }])
    expect(launcherShowsNames(s, false)).toBe(true)
    expect(run([{ type: 'setLauncherNames', names: undefined }], s).launcherNames).toBeUndefined()
  })
})

describe('add (a saved recording puts Captures in the bar)', () => {
  const add: PillsAction = { type: 'add', key: 'tab:captures' }

  it('puts the pill in the bar without showing it', () => {
    const s = run([...open('browser:b1'), add])
    expect(s).toMatchObject({ order: ['browser:b1', 'tab:captures'], shown: 'browser:b1', hidden: false })
  })

  it('makes it the shown pill only when nothing is shown, and never shows the workspace', () => {
    expect(run([add])).toMatchObject({ order: ['tab:captures'], shown: 'tab:captures', hidden: true })
    const hid = run([...open('browser:b1'), { type: 'hide' }, add])
    expect(hid).toMatchObject({ shown: 'browser:b1', hidden: true, userHid: true })
  })

  it('adds no second pill', () => {
    const s = run([...open('tab:captures', 'browser:b1')])
    expect(pillsReducer(s, add)).toBe(s)
  })
})

describe('recordingsRose (when a saved recording adds the Captures pill)', () => {
  it('adds nothing on the first sight of a session', () => {
    expect(recordingsRose(new Map(), 's1', 3)).toBe(false)
  })

  it('adds on a rise, not on a fall or the same count', () => {
    const seen = new Map<string, number>()
    recordingsRose(seen, 's1', 1)
    expect(recordingsRose(seen, 's1', 2)).toBe(true)
    expect(recordingsRose(seen, 's1', 2)).toBe(false)
    expect(recordingsRose(seen, 's1', 1)).toBe(false)
  })

  it('adds nothing when switching to another session and back', () => {
    const seen = new Map<string, number>()
    recordingsRose(seen, 's1', 2)
    expect(recordingsRose(seen, 's2', 5)).toBe(false)
    expect(recordingsRose(seen, 's1', 2)).toBe(false)
    expect(recordingsRose(seen, 's2', 5)).toBe(false)
  })
})

describe('pillTarget', () => {
  it('reads a key', () => {
    expect(pillTarget('tab:changes')).toEqual({ kind: 'tab', tab: 'changes' })
    expect(pillTarget('browser:b1')).toEqual({ kind: 'browser', id: 'b1' })
    expect(pillTarget('app:v1')).toEqual({ kind: 'app', value: 'app:v1' })
    expect(pillTarget('terminal')).toEqual({ kind: 'terminal' })
  })
})

describe('launchItems', () => {
  const views = [{ value: 'app:v1' }, { value: 'app:v2' }]
  it('lists New browser, the tabs offered in order with the apps before Files, Terminal', () => {
    // A tab that is only ever open (an app's page), or that cannot open here, is not listed.
    const items = launchItems({
      unoffered: ['tests', 'batches'],
      appViews: [...views, { value: 'app:page:1', unlisted: true }, { value: 'app:off:v3', unavailable: 'Needs a Git repository' }]
    })
    expect(items.map((i) => (i.kind === 'tab' || i.kind === 'app' ? i.key : i.kind))).toEqual([
      'new-browser',
      'tab:artifacts',
      'tab:captures',
      'tab:downloads',
      'tab:uploads',
      'app:v1',
      'app:v2',
      'tab:files',
      'tab:changes',
      'tab:notes',
      'tab:context',
      'terminal'
    ])
  })
  it('puts the apps after the test tabs when they are offered, and last when Files and those after it are not', () => {
    const keys = (unoffered: WorkspaceTab[]) => launchItems({ unoffered, appViews: views }).flatMap((i) => (i.kind === 'tab' || i.kind === 'app' ? [i.key] : []))
    expect(keys([]).slice(3, 9)).toEqual(['tab:uploads', 'tab:tests', 'tab:batches', 'app:v1', 'app:v2', 'tab:files'])
    expect(keys(['files', 'changes', 'notes', 'context']).slice(-2)).toEqual(['app:v1', 'app:v2'])
  })
  it('lists the project’s site views after the apps’ views, before Files', () => {
    const tidemail = { id: 'v1', identity: 'work', url: 'https://tidemail.example/', name: 'Tidemail' }
    const items = launchItems({ unoffered: ['tests', 'batches'], appViews: [{ value: 'app:mail' }], siteViews: [tidemail], withRun: true })
    const rows = items.map((i) => (i.kind === 'tab' || i.kind === 'app' ? i.key : i.kind === 'site-view' ? `site:${i.view.name}` : i.kind))
    expect(rows.slice(4, 8)).toEqual(['tab:uploads', 'app:mail', 'site:Tidemail', 'tab:files'])
    // With nothing after them, they come last before Terminal.
    const last = launchItems({ unoffered: ['files', 'changes', 'notes', 'context'], appViews: [], siteViews: [tidemail] })
    expect(last.slice(-2).map((i) => i.kind)).toEqual(['site-view', 'terminal'])
  })
  it('adds Run for the + menu', () => {
    const items = launchItems({ unoffered: [], appViews: [], withRun: true })
    expect(items.slice(-2).map((i) => i.kind)).toEqual(['terminal', 'run'])
    expect(items.filter((i) => i.kind === 'tab')).toHaveLength(10)
  })

  describe('on a draft', () => {
    const tidemail = { id: 'v1', identity: 'work', url: 'https://tidemail.example/', name: 'Tidemail' }
    const appViews = [{ value: 'app:linear' }, { value: 'app:testing', needsSession: true }]
    const row = (i: ReturnType<typeof launchItems<{ value: string }>>[number]) => (i.kind === 'tab' || i.kind === 'app' ? i.key : i.kind === 'site-view' ? `site:${i.view.name}` : i.kind)
    const rows = (separateCopy: boolean) =>
      launchItems({ unoffered: ['tests', 'batches'], appViews, siteViews: [tidemail], withRun: true, draft: { separateCopy } }).map((i) => [row(i), i.disabled ?? 'open'])

    it('lists every row; only the views, New browser and Files open, an app needing its session aside', () => {
      expect(rows(false)).toEqual([
        ['new-browser', 'open'],
        ['tab:artifacts', 'first-message'],
        ['tab:captures', 'first-message'],
        ['tab:downloads', 'first-message'],
        ['tab:uploads', 'first-message'],
        ['app:linear', 'open'],
        ['app:testing', 'first-message'],
        ['site:Tidemail', 'open'],
        ['tab:files', 'open'],
        ['tab:changes', 'first-message'],
        ['tab:notes', 'first-message'],
        ['tab:context', 'first-message'],
        ['terminal', 'first-message'],
        ['run', 'first-message']
      ])
    })
    it('greys Files while a separate copy is chosen, saying why', () => {
      expect(rows(true).find(([key]) => key === 'tab:files')).toEqual(['tab:files', 'separate-copy'])
    })
    it('a session has nothing disabled, and no field for it', () => {
      const items = launchItems({ unoffered: [], appViews, siteViews: [tidemail], withRun: true })
      expect(items.some((i) => 'disabled' in i)).toBe(false)
      expect(launchFooter(items)).toEqual([])
    })
    it('the footer says why once, and adds the separate copy for Files', () => {
      const items = (separateCopy: boolean) => launchItems({ unoffered: [], appViews, draft: { separateCopy } })
      expect(launchFooter(items(false))).toEqual(['Greyed items come with the first message'])
      expect(launchFooter(items(true))).toEqual(['Greyed items come with the first message', 'Files: in a separate copy, made when the message is sent'])
    })
    it('a pill opened another way (a shortcut, a request) is refused as its row is greyed', () => {
      const disabled = (key: Parameters<typeof draftPillDisabled>[0], separateCopy = false) => draftPillDisabled(key, { separateCopy }, (k) => k === 'app:testing')
      expect(disabled('browser:b1')).toBeUndefined()
      expect(disabled('app:linear')).toBeUndefined()
      expect(disabled('app:testing')).toBe('first-message')
      expect(disabled('tab:files')).toBeUndefined()
      expect(disabled('tab:files', true)).toBe('separate-copy')
      expect(disabled('tab:changes')).toBe('first-message')
      expect(disabled('terminal')).toBe('first-message')
    })
  })
})

describe('newAgentItems', () => {
  const C1 = 'c1' as ChatId
  const browser = (id: string, openedBy: 'user' | ChatId = C1) => ({ id: id as BrowserId, openedBy })

  it('the first look sees everything and opens nothing', () => {
    const { open, seen } = newAgentItems(null, [browser('a'), browser('u', 'user')], 2)
    expect(open).toEqual([])
    expect([...seen].sort()).toEqual(['browser:a', 'browser:u', 'tab:artifacts'])
  })

  it("an agent's new browser and the first artifact open, once", () => {
    const first = newAgentItems(null, [], 0)
    const next = newAgentItems(first.seen, [browser('a'), browser('u', 'user')], 1)
    expect(next.open).toEqual(['browser:a', 'tab:artifacts'])
    const again = newAgentItems(next.seen, [browser('a'), browser('u', 'user')], 3)
    expect(again.open).toEqual([])
    expect(again.seen).toBe(next.seen)
  })

  it('items in seen never count', () => {
    const seen = new Set<PillKey>(['browser:a', 'tab:artifacts'])
    expect(newAgentItems(seen, [browser('a')], 5)).toEqual({ open: [], seen })
  })

  it("a user's browser never counts", () => {
    expect(newAgentItems(new Set(), [browser('u', 'user')], 0).open).toEqual([])
  })
})

describe('as the workspace runs them (syncBrowsers, then newAgentItems)', () => {
  type B = { id: BrowserId; openedBy: 'user' | ChatId }
  const browser = (id: string, openedBy: 'user' | ChatId = 'user'): B => ({ id: id as BrowserId, openedBy })
  /** One change of the session's browsers and artifacts, as `WorkspacePanel`'s effects dispatch it. */
  const look = (state: PillsState, browsers: B[], artifacts = 0) => {
    const synced = pillsReducer(state, { type: 'syncBrowsers', ids: browsers.map((b) => b.id) })
    const { open: keys, seen } = newAgentItems(synced.seen, browsers, artifacts)
    return seen === synced.seen ? synced : pillsReducer(synced, { type: 'agentOpened', keys, seen })
  }

  it('a session shown again gets its browsers as pills, the workspace hidden', () => {
    const s = look(INITIAL_PILLS, [browser('a'), browser('b', 'c1' as ChatId)], 2)
    expect(s).toMatchObject({ order: ['browser:a', 'browser:b'], hidden: true })
  })

  it('a browser the agent opens later shows, with the workspace; Artifacts opens with the first artifact', () => {
    const first = look(INITIAL_PILLS, [browser('a')])
    const agent = look(first, [browser('a'), browser('b', 'c1' as ChatId)])
    expect(agent).toMatchObject({ order: ['browser:a', 'browser:b'], shown: 'browser:b', hidden: false })
    const artifact = look(agent, [browser('a'), browser('b', 'c1' as ChatId)], 1)
    expect(artifact).toMatchObject({ order: ['browser:a', 'browser:b', 'tab:artifacts'], shown: 'tab:artifacts' })
  })

  it('once the user hid the workspace, what the agent opens gets its pill and the workspace stays hidden', () => {
    const hid = run([...open('tab:changes'), { type: 'hide' }], look(INITIAL_PILLS, []))
    const s = look(hid, [browser('b', 'c1' as ChatId)])
    expect(s).toMatchObject({ order: ['tab:changes', 'browser:b'], hidden: true, userHid: true })
  })

  it("the user's new browser is shown by its own open, whichever comes first", () => {
    const seen = look(INITIAL_PILLS, [])
    const openedFirst = look(pillsReducer(seen, { type: 'open', key: 'browser:n' }), [browser('n')])
    const syncedFirst = pillsReducer(look(seen, [browser('n')]), { type: 'open', key: 'browser:n' })
    for (const s of [openedFirst, syncedFirst]) expect(s).toMatchObject({ order: ['browser:n'], shown: 'browser:n', hidden: false })
  })
})

describe('the store', () => {
  it('keeps each session apart and tells listeners about changes only', () => {
    let calls = 0
    const stop = subscribePills(() => calls++)
    dispatchPills('s1', { type: 'open', key: 'tab:changes' })
    expect(readPills('s1').shown).toBe('tab:changes')
    expect(readPills('s2')).toBe(INITIAL_PILLS)
    dispatchPills('s1', { type: 'show', key: 'tab:files' })
    expect(calls).toBe(1)
    stop()
    dispatchPills('s1', { type: 'hide' })
    expect(calls).toBe(1)
  })
})

describe('hiding and showing with nothing or only the Terminal', () => {
  it('a show with nothing open does nothing: the launcher stays', () => {
    expect(run([{ type: 'show' }])).toBe(INITIAL_PILLS)
  })

  it('putting a lone Terminal away is not the user hiding the workspace', () => {
    const away = run([...open('terminal'), { type: 'back' }])
    expect(away).toMatchObject({ hidden: true, userHid: false })
    const agent = pillsReducer(away, { type: 'agentOpened', keys: ['browser:b1'], seen: new Set(['browser:b1' as PillKey]) })
    expect(agent).toMatchObject({ hidden: false, shown: 'browser:b1' })
  })
})

describe('launcherGap', () => {
  const narrow = { rail: true, list: true }
  it('leaves the rail its room after the first message, and the list its room when names are shown', () => {
    expect(launcherGap(INITIAL_PILLS, false, narrow)).toBe('rail')
    expect(launcherGap(run([{ type: 'setLauncherNames', names: true }]), false, narrow)).toBe('list')
    expect(launcherGap(INITIAL_PILLS, true, narrow)).toBe('list')
  })

  it('leaves nothing with room enough, or with no launcher', () => {
    expect(launcherGap(INITIAL_PILLS, false, { rail: false, list: true })).toBeNull()
    expect(launcherGap(INITIAL_PILLS, true, { rail: true, list: false })).toBeNull()
    expect(launcherGap(run(open('tab:changes')), false, narrow)).toBeNull()
  })
})
