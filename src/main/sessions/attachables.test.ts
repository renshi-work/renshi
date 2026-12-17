import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Attachable } from '../../shared/attachables'
import type { ChatId } from '../../shared/core/ids'
import { Attachables, type LedgerData } from './attachables'

const ONE = 'chat-1' as ChatId
const TWO = 'chat-2' as ChatId

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'renshi-attachables-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** An attachable of `kind` with its own folder on disk (only the fields the ledger reads matter). */
function make(kind: Attachable['kind'], id: string, extra: Record<string, unknown> = {}): Attachable {
  const dir = join(root, id)
  mkdirSync(dir, { recursive: true })
  return { kind, id, dir, createdAt: 0, ...extra } as unknown as Attachable
}

/** A session file with two chats, and a host that records what the ledger told it, in order. */
function ledger(artifacts: Attachable[] = [], data: Partial<LedgerData> = {}) {
  const file: LedgerData = {
    artifacts,
    chats: {
      [ONE]: { items: [], attached: [] },
      [TWO]: { items: [], attached: [] }
    },
    ...data
  }
  const calls: string[] = []
  let onDeleted = (_a: Attachable) => {}
  const attachables = new Attachables(file, {
    deleted: (a) => {
      calls.push(`deleted ${a.id} (in list: ${file.artifacts.includes(a)}, folder: ${existsSync(a.dir)})`)
      onDeleted(a)
    },
    forget: (id) => calls.push(`forget ${id}`),
    changed: () => calls.push('changed'),
    filesDir: () => join(root, '.renshi', 'sessions', 's1')
  })
  return { file, attachables, calls, whenDeleted: (f: (a: Attachable) => void) => (onDeleted = f) }
}

/** A user message of `chat` that carried `attachables`. */
const sentMessage = (...attachables: Attachable[]) => ({ id: 'm', kind: 'user' as const, text: '', ts: 0, artifacts: attachables })

describe('Attachables', () => {
  it("works on the session file's own arrays: what it adds and attaches is what the session saves", () => {
    const { file, attachables } = ledger()
    const shot = make('screenshot', 's1')
    attachables.add(shot, ONE)
    expect(file.artifacts).toEqual([shot])
    expect(file.chats[ONE].attached).toEqual(['s1'])
    expect(attachables.list).toBe(file.artifacts)
    expect(attachables.attached(ONE)).toBe(file.chats[ONE].attached)
  })

  it('adds to no chat when none is given, and refuses a chat that does not exist without keeping anything', () => {
    const { file, attachables } = ledger()
    attachables.add(make('download', 'd1'))
    expect(file.chats[ONE].attached).toEqual([])
    expect(() => attachables.add(make('upload', 'u1'), 'gone' as ChatId)).toThrow('That chat no longer exists.')
    expect(file.artifacts.map((a) => a.id)).toEqual(['d1'])
  })

  it('attaches and detaches per chat, saying whether anything changed, and shows only what changed', () => {
    const { file, attachables, calls } = ledger([make('screenshot', 's1')])
    expect(attachables.attach(ONE, 's1', true)).toBe(true)
    expect(attachables.attach(ONE, 's1', true)).toBe(false)
    expect(attachables.attach(TWO, 's1', true)).toBe(true)
    expect(attachables.attach(ONE, 's1', false)).toBe(true)
    expect(attachables.attach(ONE, 's1', false)).toBe(false)
    expect(calls).toEqual(['changed', 'changed', 'changed'])
    expect(file.chats[ONE].attached).toEqual([])
    expect(file.chats[TWO].attached).toEqual(['s1'])
    expect(() => attachables.attach(ONE, 'nope', true)).toThrow('That artifact no longer exists.')
    expect(calls).toHaveLength(3)
  })

  it('requires a kept one, else the copy a sent message holds, and refuses one whose folder is gone', () => {
    const kept = make('screenshot', 's1')
    const sentOnly = make('upload', 'u1', { sent: true })
    const { file, attachables } = ledger([kept])
    // A closed chat's sent message counts too: the ledger reads the file.
    file.chats[TWO].items.push(sentMessage(sentOnly))
    expect(attachables.require('s1')).toBe(kept)
    expect(attachables.require('u1')).toBe(sentOnly)
    expect(() => attachables.require('nope')).toThrow('That artifact was deleted.')
    rmSync(kept.dir, { recursive: true })
    expect(() => attachables.require('s1')).toThrow('That artifact was deleted.')
  })

  it("replaces one in its place in the session's list, showing nothing until changed", () => {
    const first = make('screenshot', 's1')
    const last = make('download', 'd1')
    const { file, attachables, calls } = ledger([first, last])
    const next = { ...first, dir: join(root, 's1-v2') }
    attachables.replace(first, next)
    expect(file.artifacts).toEqual([next, last])
    expect(file.artifacts[0]).toBe(next)
    expect(calls).toEqual([])
    expect(() => attachables.replace(first, next)).toThrow('That artifact no longer exists.')
  })

  it("counts what every chat's draft and queued messages carry as attached", () => {
    const { attachables } = ledger([], {
      chats: {
        [ONE]: { items: [], attached: ['a'], queue: [{ id: 'q', parts: [{ text: 'hi' }, { artifactId: 'b' }], createdAt: 0 }] },
        [TWO]: { items: [], attached: ['c'] }
      }
    })
    expect([...attachables.attachedIds()].sort()).toEqual(['a', 'b', 'c'])
  })

  it('marks only one-message kinds sent', () => {
    const upload = make('upload', 'u1')
    const shot = make('screenshot', 's1')
    const { attachables } = ledger([upload, shot])
    attachables.markSent([upload, shot])
    expect(upload).toMatchObject({ sent: true })
    expect(shot).not.toHaveProperty('sent')
  })

  it('knows what was sent: marked so, or carried by a message of any chat', () => {
    const marked = make('upload', 'u1', { sent: true })
    const carried = make('screenshot', 's1')
    const fresh = make('upload', 'u2')
    const { file, attachables } = ledger([marked, carried, fresh])
    file.chats[TWO].items.push(sentMessage(carried))
    expect(attachables.wasSent(marked)).toBe(true)
    expect(attachables.wasSent(carried)).toBe(true)
    expect(attachables.wasSent(fresh)).toBe(false)
  })

  it('marks one-message items found in a sent message as sent when it loads (files from before `sent`)', () => {
    const upload = make('upload', 'u1')
    const chats: LedgerData['chats'] = { [ONE]: { items: [sentMessage(upload)], attached: [] } }
    ledger([upload], { chats })
    expect(upload).toMatchObject({ sent: true })
  })

  it('marks the one it keeps as sent when the message took a copy of it', () => {
    const ref = make('file-ref', 'r1')
    const { attachables } = ledger([ref])
    const copy = { ...ref }
    attachables.markSent([copy])
    expect([copy, ref].map((a) => (a as { sent?: true }).sent)).toEqual([true, true])
  })

  describe('sweepDetached', () => {
    it('deletes the one-message items attached to no chat and never sent, and keeps everything else', () => {
      const detached = make('upload', 'detached')
      const sent = make('upload', 'sent', { sent: true })
      const inMessage = make('artifact-ref', 'in-message')
      const attached = make('test-cases', 'attached')
      const queued = make('file-ref', 'queued')
      const held = make('app-item', 'held')
      const capture = make('screenshot', 'capture')
      const { file, attachables } = ledger([detached, sent, inMessage, attached, queued, held, capture], {
        chats: {
          [ONE]: { items: [sentMessage(inMessage)], attached: [] },
          // A closed chat's draft counts as well: the ledger reads the file, not the open chats.
          [TWO]: { items: [], attached: ['attached'], queue: [{ id: 'q', parts: [{ artifactId: 'queued' }], createdAt: 0 }] }
        }
      })
      attachables.hold(['held'])
      attachables.sweepDetached()
      expect(file.artifacts.map((a) => a.id)).toEqual(['sent', 'in-message', 'attached', 'queued', 'held', 'capture'])
      expect(existsSync(detached.dir)).toBe(false)
      expect(existsSync(capture.dir)).toBe(true)
    })

    it('sweeps what the clipboard held once another copy released it', () => {
      const cut = make('upload-ref', 'cut')
      const { file, attachables } = ledger([cut])
      attachables.hold(['cut'])
      attachables.sweepDetached()
      expect(file.artifacts).toEqual([cut])
      attachables.release()
      attachables.sweepDetached()
      expect(file.artifacts).toEqual([])
    })

    it('holds only the last copy', () => {
      const first = make('upload', 'first')
      const second = make('upload', 'second')
      const { file, attachables } = ledger([first, second])
      attachables.hold(['first'])
      attachables.hold(['second'])
      attachables.sweepDetached()
      expect(file.artifacts).toEqual([second])
    })
  })

  describe('delete', () => {
    it('runs the hooks in order: out of the list, deleted, out of every draft, forget, folder removed, changed', () => {
      const shot = make('screenshot', 's1')
      const { file, attachables, calls } = ledger([shot])
      file.chats[ONE].attached.push('s1')
      file.chats[TWO].attached.push('other', 's1')
      expect(attachables.delete('s1')).toBe(shot)
      expect(calls).toEqual(['deleted s1 (in list: false, folder: true)', 'forget s1', 'changed'])
      expect([file.chats[ONE].attached, file.chats[TWO].attached]).toEqual([[], ['other']])
      expect(existsSync(shot.dir)).toBe(false)
    })

    it('takes it out of the drafts only after the deleted hook ran', () => {
      const shot = make('screenshot', 's1')
      const { file, attachables, whenDeleted } = ledger([shot])
      file.chats[ONE].attached.push('s1')
      let draftDuringHook: string[] = []
      whenDeleted(() => (draftDuringHook = [...file.chats[ONE].attached]))
      attachables.delete('s1')
      expect(draftDuringHook).toEqual(['s1'])
      expect(file.chats[ONE].attached).toEqual([])
    })

    it('does nothing for an id it does not hold', () => {
      const { attachables, calls } = ledger()
      expect(attachables.delete('nope')).toBeUndefined()
      expect(calls).toEqual([])
    })

    it('lets a hook delete others (an upload taking its unsent parts), each one in full before the first ends', () => {
      const upload = make('upload', 'u1')
      const part = make('upload-ref', 'r1', { uploadId: 'u1' })
      const sentPart = make('upload-ref', 'r2', { uploadId: 'u1', sent: true })
      const { file, attachables, calls, whenDeleted } = ledger([upload, part, sentPart])
      whenDeleted((a) => {
        if (a.kind !== 'upload') return
        for (const ref of file.artifacts.filter((r) => r.kind === 'upload-ref' && r.uploadId === a.id)) {
          if (!attachables.wasSent(ref)) attachables.delete(ref.id)
        }
      })
      attachables.delete('u1')
      expect(file.artifacts).toEqual([sentPart])
      expect(calls).toEqual([
        'deleted u1 (in list: false, folder: true)',
        'deleted r1 (in list: false, folder: true)',
        'forget r1',
        'changed',
        'forget u1',
        'changed'
      ])
    })

    it('sweeping an item another sweep deletion already took is a no-op', () => {
      const upload = make('upload', 'u1')
      const part = make('upload-ref', 'r1', { uploadId: 'u1' })
      const { file, attachables, calls, whenDeleted } = ledger([upload, part])
      whenDeleted((a) => {
        if (a.kind === 'upload') attachables.delete('r1')
      })
      attachables.sweepDetached()
      expect(file.artifacts).toEqual([])
      expect(calls.filter((c) => c.startsWith('deleted'))).toHaveLength(2)
    })
  })

  it("gives a slice a view of its own kinds over the same objects, adding to no chat and showing through the session's hook", () => {
    const download = make('download', 'd1')
    const { file, attachables, calls } = ledger([make('upload', 'u1'), download])
    const view = attachables.view('download')
    expect(view.list()).toEqual([download])
    expect(view.list()[0]).toBe(download)
    const next = make('download', 'd2') as Extract<Attachable, { kind: 'download' }>
    view.add(next)
    expect(file.artifacts.at(-1)).toBe(next)
    expect(file.chats[ONE].attached).toEqual([])
    expect(calls).toEqual([])
    view.changed()
    expect(calls).toEqual(['changed'])
  })

  it("lists a view's kinds a chat's next message carries, in the message's order", () => {
    const item = make('app-item', 'i1')
    const later = make('app-item', 'i2')
    const shot = make('screenshot', 's1')
    const { file, attachables } = ledger([item, later, shot, make('app-item', 'i3')])
    file.chats[ONE].attached.push('i2', 's1', 'i1')
    const view = attachables.view('app-item')
    expect(view.attachedTo(ONE)).toEqual([later, item])
    expect(view.attachedTo(TWO)).toEqual([])
    expect(() => view.attachedTo('gone' as ChatId)).toThrow('That chat no longer exists.')
  })

  it("gives a view the ledger's require, replace, delete and wasSent", () => {
    const shot = make('screenshot', 's1')
    const upload = make('upload', 'u1', { sent: true })
    const { file, attachables, calls } = ledger([shot, upload])
    const view = attachables.view('screenshot')
    expect(view.require('u1')).toBe(upload)
    expect(view.wasSent(shot as Extract<Attachable, { kind: 'screenshot' }>)).toBe(false)
    const next = { ...shot } as Extract<Attachable, { kind: 'screenshot' }>
    view.replace(shot as Extract<Attachable, { kind: 'screenshot' }>, next)
    expect(file.artifacts[0]).toBe(next)
    view.delete('u1')
    expect(file.artifacts).toEqual([next])
    expect(calls).toEqual(['deleted u1 (in list: false, folder: true)', 'forget u1', 'changed'])
  })

  it("makes a new folder in its kind's group of the host's files folder", () => {
    const { attachables } = ledger()
    const filesDir = join(root, '.renshi', 'sessions', 's1')
    const at = Date.UTC(2026, 11, 6, 9, 30, 15)
    const download = attachables.view('download').folder('download', 'abcdef123456', at)
    expect(download).toBe(join(filesDir, 'downloads', '2026-12-06T09-30-15-abcdef12'))
    expect(existsSync(download)).toBe(true)
    expect(attachables.view('upload', 'upload-ref').folder('upload-ref', 'r1', at)).toBe(join(filesDir, 'upload-refs', '2026-12-06T09-30-15-r1'))
  })
})

describe('an Attachable only a newer Renshi knows', () => {
  it('stays in the session as it was saved: marked, swept and changed by nothing', () => {
    const newer = make('hologram' as never, 'newer', { beam: 3 })
    const saved = JSON.stringify(newer)
    const { file, attachables } = ledger([newer], { chats: { [ONE]: { items: [sentMessage(newer)], attached: [] }, [TWO]: { items: [], attached: [] } } })
    attachables.markSent([newer])
    attachables.sweepDetached()
    expect(JSON.stringify(file.artifacts)).toBe(`[${saved}]`)
    expect(existsSync(newer.dir)).toBe(true)
    expect(attachables.require('newer')).toBe(newer)
  })
})
