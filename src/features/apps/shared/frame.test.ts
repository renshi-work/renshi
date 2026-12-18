import { describe, expect, it } from 'vitest'
import type { FRAME_OPS} from './frame'
import { ASKING_OPS, parseFrameOp } from './frame'

describe('parseFrameOp', () => {
  it('refuses what is not an op, and an op the table does not name', () => {
    expect(parseFrameOp(null).ok).toBe(false)
    expect(parseFrameOp('fetch').ok).toBe(false)
    expect(parseFrameOp({ op: 'applySettings', id: 1 })).toEqual({ ok: false, error: 'Unknown op "applySettings".' })
    // Not an own key of the table.
    expect(parseFrameOp({ op: 'toString', id: 1 }).ok).toBe(false)
    expect(parseFrameOp({ op: '__proto__', id: 1 }).ok).toBe(false)
  })

  it('refuses a payload that does not match its op', () => {
    expect(parseFrameOp({ op: 'fetch', id: 1, request: { url: 42 } }).ok).toBe(false)
    expect(parseFrameOp({ op: 'sql', id: 1, request: { op: 'drop', sql: 'x' } }).ok).toBe(false)
    expect(parseFrameOp({ op: 'attach', id: 1, item: { title: 'x' } }).ok).toBe(false)
  })

  it('refuses an asking op without an id', () => {
    expect(parseFrameOp({ op: 'call', name: 'list', args: [] })).toEqual({ ok: false, error: '"call" needs an id.' })
    // attach answers the chat it went into (the button's toast names it).
    expect(parseFrameOp({ op: 'attach', item: { title: 't', text: 'x' } })).toEqual({ ok: false, error: '"attach" needs an id.' })
  })

  it("attach names a chat, 'new' (a new session with the item) or none (the chat on screen); openSession may name its chat", () => {
    for (const chat of ['c1', 'new', undefined])
      expect(parseFrameOp({ op: 'attach', id: 1, item: { title: 't', text: 'x' }, ...(chat && { chat }) })).toEqual({
        ok: true,
        op: { op: 'attach', id: 1, item: { title: 't', text: 'x' }, ...(chat && { chat }) }
      })
    expect(parseFrameOp({ op: 'attach', id: 1, item: { title: 't', text: 'x' }, chat: 7 }).ok).toBe(false)
    expect(parseFrameOp({ op: 'openSession', session: 's1', chat: 's1-c2' })).toEqual({ ok: true, op: { op: 'openSession', session: 's1', chat: 's1-c2' } })
  })

  it('keeps only the fields the op names: a page never sends a source', () => {
    const parsed = parseFrameOp({
      op: 'attach',
      id: 4,
      item: { title: 'ACM-1', text: 'body', source: { kind: 'installation', installationId: 'other' } },
      source: { kind: 'installation', installationId: 'other' }
    })
    expect(parsed).toEqual({ ok: true, op: { op: 'attach', id: 4, item: { title: 'ACM-1', text: 'body' } } })
    const fetched = parseFrameOp({ op: 'fetch', id: 3, request: { url: 'https://api.linear.app/graphql', method: 'POST', body: '{}' }, key: 'installation:x' })
    expect(fetched).toEqual({ ok: true, op: { op: 'fetch', id: 3, request: { url: 'https://api.linear.app/graphql', method: 'POST', body: '{}' } } })
  })

  it('takes every op of the table with a payload of its shape', () => {
    const samples: Record<keyof typeof FRAME_OPS, object> = {
      fetch: { request: { url: 'https://x.test' } },
      fetchDataUrl: { url: 'https://x.test/a.png' },
      sql: { request: { op: 'query', sql: 'SELECT 1', params: [1] } },
      call: { name: 'assign', args: [1, 'a'] },
      tool: { server: 'tests', name: 'run_tests', input: { all: true } },
      legacyApi: { name: 'listProjects', args: [] },
      legacyEvents: { on: true },
      report: { report: { at: 1, settled: true, errors: [], requests: [{ method: 'GET', url: 'u', status: 200, ms: 3 }] } },
      startSession: { item: null, options: { prompt: 'hi' } },
      openSession: { session: 's1', chat: 's1-c2' },
      attach: { item: { title: 't', text: 'x' }, chat: 'new' },
      composeSkill: { skill: 'set-up', text: 'Start with the basket' },
      addView: { view: { name: 'Mine', path: '/issues', place: 'sidebar' } },
      renameView: { view: 'v', name: 'n' },
      removeView: { view: 'v' },
      openAppSettings: {},
      openVariables: { names: ['BASE_URL'], environment: 'staging' },
      openEnvironments: {},
      openUrl: { url: 'https://linear.app' },
      readFile: { path: 'runs/1/out.log' },
      showInFiles: { path: 'src/pay.ts', line: 12 },
      showInFolder: { path: 'runs/1' },
      saveFile: { file: { name: 'a.pdf', type: 'application/pdf', data: 'JVBERi0=' } },
      saveFiles: { files: [{ name: 'a.pdf', data: 'JVBERi0=' }] },
      filePress: {},
      picturePress: { count: 2 },
      webPictures: { urls: ['https://harbourline.example/logo.png'] },
      openFile: { file: { name: 'a.pdf', data: 'JVBERi0=' } },
      setCount: { count: 3 },
      setTitle: { title: 'Issues' },
      commands: { groups: [{ title: 'This conversation', commands: [{ id: 'archive', label: 'Archive', icon: 'archive', keys: ['e'] }] }] },
      shortcuts: {},
      stored: { name: 'teams', value: ['a'] },
      viewState: { name: 'collapsed', value: true },
      query: { step: 'answer', key: 'issues:[]', lease: 2, shared: true, data: [1] },
      favicon: { url: 'https://linear.app/x' },
      browsers: {},
      defaultBrowser: {},
      openIn: { url: 'https://linear.app/x', app: 'com.google.Chrome' },
      link: { href: 'renshi://settings/skills', watch: true },
      openLink: { href: 'renshi://settings/skills', rect: { x: 1, y: 2, width: 3, height: 4 } },
      overlay: { overlay: { rects: [{ x: 0, y: 0, width: 10, height: 10 }], modal: false, popup: true } },
      height: { height: 400 },
      focus: {},
      key: { key: 'j', code: 'KeyJ', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false },
      history: { action: 'undo' },
      modality: { pointer: true },
      rendered: {},
      missing: { missing: true },
      step: { step: -1 },
      location: { key: 'k1', type: 'PUSH', path: '/issues/1' },
      leave: { path: '/issues/1' },
      dragStart: { item: { title: 't', text: 'x' }, data: { text: 'hello' }, allowed: 'copy' },
      dragOver: { x: 1, y: 2 },
      dragLeave: {},
      drop: { x: 1, y: 2 },
      dragEnd: {},
      dragInEffect: { effect: 'copy' },
      openAccount: { account: 'k3j9x2qa', remove: true },
      screen: { context: { kind: 'search', label: 'Search in Inbox', count: 248, query: 'invoice', scope: 'Inbox', ids: ['t1'] } },
      screenItem: { request: 3, item: { title: '12 selected', text: 'x', set: { of: 'selection', count: 12, at: 1, rows: [{ id: 't1', title: 'Hi' }] } } },
      ask: { item: { title: 't', text: 'x' }, prompt: 'Draft replies' },
      toolCall: {},
      chatMessage: { text: 'Make the reply to Mara shorter' },
      modelContext: { text: '4 of 8 · 2 sent' },
      write: { request: { instruction: 'Shorter', text: '<p>Hello</p>', context: [{ label: 'Subject', text: 'Q3' }], format: 'html', preset: 'shorter' }, stream: true },
      writeCancel: { write: 7 },
      writeOutcome: { write: 7, outcome: 'accepted' },
      editorKeys: { keys: ['bold', 'ask'] }
    }
    for (const [op, payload] of Object.entries(samples)) {
      const parsed = parseFrameOp({ op, ...(ASKING_OPS.has(op as keyof typeof FRAME_OPS) && { id: 7 }), ...payload })
      expect(parsed, op).toMatchObject({ ok: true, op: { op } })
    }
  })

  it("carries an item's file and SDK 1.4's files as a name, a type and base64 bytes, nothing else", () => {
    const file = { name: 'Q3 plan.pdf', type: 'application/pdf', data: 'JVBERi0xLjQ=' }
    expect(parseFrameOp({ op: 'attach', id: 1, item: { title: 'Q3 plan.pdf', text: '', file: { ...file, path: '/etc/passwd' } } })).toEqual({
      ok: true,
      op: { op: 'attach', id: 1, item: { title: 'Q3 plan.pdf', text: '', file } }
    })
    expect(parseFrameOp({ op: 'saveFile', id: 2, file: { ...file, folder: '/tmp' } })).toEqual({ ok: true, op: { op: 'saveFile', id: 2, file } })
    // Asking: the page hears whether it was saved, or why not.
    expect(parseFrameOp({ op: 'openFile', file })).toEqual({ ok: false, error: '"openFile" needs an id.' })
    // Not base64, or no bytes at all.
    expect(parseFrameOp({ op: 'saveFile', id: 3, file: { name: 'a.pdf', data: 'not base64!' } }).ok).toBe(false)
    expect(parseFrameOp({ op: 'saveFile', id: 3, file: { name: 'a.pdf' } }).ok).toBe(false)
    expect(parseFrameOp({ op: 'saveFiles', id: 4, files: [] }).ok).toBe(false)
  })

  it("holds SDK 1.6's ops to their limits", () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, title: `${i}` }))
    const set = (extra: object) => ({ op: 'ask', id: 1, item: { title: 's', text: 'x', set: { of: 'search', count: 9_000, at: 1, rows: rows(50), ...extra } } })
    expect(parseFrameOp(set({})).ok).toBe(true)
    expect(parseFrameOp(set({ rows: rows(51) })).ok).toBe(false)
    expect(parseFrameOp(set({ ids: Array.from({ length: 10_001 }, (_, i) => `${i}`) })).ok).toBe(false)
    expect(parseFrameOp({ op: 'screen', context: { kind: 'selection', label: 'x', ids: Array.from({ length: 51 }, (_, i) => `${i}`) } }).ok).toBe(false)
    expect(parseFrameOp({ op: 'screen', context: null }).ok).toBe(true)
    expect(parseFrameOp({ op: 'chatMessage', id: 1, text: 'x'.repeat(4_001) }).ok).toBe(false)
    expect(parseFrameOp({ op: 'chatMessage', id: 1, text: '  ' }).ok).toBe(false)
    expect(parseFrameOp({ op: 'modelContext', text: 'x'.repeat(2_001) }).ok).toBe(false)
    const write = (request: object) => parseFrameOp({ op: 'write', id: 1, stream: false, request: { instruction: 'Shorter', format: 'html', ...request } })
    expect(write({}).ok).toBe(true)
    expect(write({ instruction: 'x'.repeat(2_001) }).ok).toBe(false)
    expect(write({ text: 'x'.repeat(20_001) }).ok).toBe(false)
    expect(write({ context: [{ label: 'a', text: 'x'.repeat(30_000) }, { label: 'b', text: 'x'.repeat(10_000) }] }).ok).toBe(false)
    expect(write({ format: 'markdown' }).ok).toBe(false)
    expect(parseFrameOp({ op: 'editorKeys', keys: ['italic'] }).ok).toBe(false)
    // A paste's web pictures: 1 to 20 addresses, each a string, answered.
    const urls = (n: number) => Array.from({ length: n }, (_, i) => `https://harbourline.example/${i}.png`)
    expect(parseFrameOp({ op: 'webPictures', id: 1, urls: urls(20) }).ok).toBe(true)
    expect(parseFrameOp({ op: 'webPictures', id: 1, urls: urls(21) }).ok).toBe(false)
    expect(parseFrameOp({ op: 'webPictures', id: 1, urls: [] }).ok).toBe(false)
    expect(parseFrameOp({ op: 'webPictures', id: 1, urls: [42] }).ok).toBe(false)
    expect(parseFrameOp({ op: 'webPictures', urls: urls(1) })).toEqual({ ok: false, error: '"webPictures" needs an id.' })
    for (const op of ['openAccount', 'ask', 'toolCall', 'chatMessage', 'write', 'webPictures']) expect(ASKING_OPS.has(op as keyof typeof FRAME_OPS), op).toBe(true)
  })

  it('refuses a file over 50 MB, and files over 200 MB in all', () => {
    const big = 'A'.repeat(Math.ceil((50 * 1024 * 1024 + 3) / 3) * 4)
    const parsed = parseFrameOp({ op: 'openFile', id: 1, file: { name: 'a.pdf', data: big } })
    expect(parsed).toMatchObject({ ok: false, error: expect.stringContaining('over 50 MB') })
    const part = 'A'.repeat(Math.ceil((40 * 1024 * 1024) / 3) * 4)
    expect(parseFrameOp({ op: 'saveFiles', id: 2, files: Array.from({ length: 6 }, (_, i) => ({ name: `${i}.bin`, data: part })) })).toMatchObject({
      ok: false,
      error: expect.stringContaining('over 200 MB in all')
    })
  })

  it("checks a command's keys: one with mod, ctrl or alt is dropped, the rest written the one way", () => {
    const parsed = parseFrameOp({
      op: 'commands',
      groups: [{ title: 'Mail', commands: [{ id: 'go-inbox', label: 'Go to Inbox', keys: ['G  I', 'mod+k', 'Shift+U', 'ctrl+e', 'alt+x', 'e', 'E'], run: 'x' }] }]
    })
    expect(parsed).toEqual({ ok: true, op: { op: 'commands', groups: [{ title: 'Mail', commands: [{ id: 'go-inbox', label: 'Go to Inbox', keys: ['g i', 'shift+u', 'e'] }] }] } })
  })
})
