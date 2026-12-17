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
      legacyApi: { name: 'listProjects', args: [] },
      legacyEvents: { on: true },
      report: { report: { at: 1, settled: true, errors: [], requests: [{ method: 'GET', url: 'u', status: 200, ms: 3 }] } },
      startSession: { item: null, options: { prompt: 'hi' } },
      openSession: { session: 's1', chat: 's1-c2' },
      attach: { item: { title: 't', text: 'x' }, chat: 'new' },
      addView: { view: { name: 'Mine', path: '/issues', place: 'sidebar' } },
      renameView: { view: 'v', name: 'n' },
      removeView: { view: 'v' },
      openAppSettings: {},
      openUrl: { url: 'https://linear.app' },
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
      dragInEffect: { effect: 'copy' }
    }
    for (const [op, payload] of Object.entries(samples)) {
      const parsed = parseFrameOp({ op, ...(ASKING_OPS.has(op as keyof typeof FRAME_OPS) && { id: 7 }), ...payload })
      expect(parsed, op).toMatchObject({ ok: true, op: { op } })
    }
  })

  it("checks a command's keys: one with mod, ctrl or alt is dropped, the rest written the one way", () => {
    const parsed = parseFrameOp({
      op: 'commands',
      groups: [{ title: 'Mail', commands: [{ id: 'go-inbox', label: 'Go to Inbox', keys: ['G  I', 'mod+k', 'Shift+U', 'ctrl+e', 'alt+x', 'e', 'E'], run: 'x' }] }]
    })
    expect(parsed).toEqual({ ok: true, op: { op: 'commands', groups: [{ title: 'Mail', commands: [{ id: 'go-inbox', label: 'Go to Inbox', keys: ['g i', 'shift+u', 'e'] }] }] } })
  })
})
