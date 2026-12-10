import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NotesSlice } from './slice'
import { createNotesStore, type NotesStore } from './store'

const textDoc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
const emptyDoc = { type: 'doc', content: [{ type: 'paragraph' }] }

describe('the notes store', () => {
  let root: string
  let dir: string
  let store: NotesStore
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'renshi-notes-'))
    // The folder does not exist until the first save.
    dir = join(root, 'notes')
    store = createNotesStore(() => dir)
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('saves a session\'s notes as one file and loads them back', () => {
    expect(store.load('s1')).toBeNull()
    store.save('s1', textDoc('Ask about the cart'))
    expect(readdirSync(dir)).toEqual(['s1.json'])
    const notes = store.load('s1')
    expect(notes?.doc).toEqual(textDoc('Ask about the cart'))
    expect(notes?.updatedAt).toBeGreaterThan(0)
  })

  it('removes them with the session, and copies them to a session made again', () => {
    store.save('old', textDoc('keep me'))
    store.copy('old', 'new')
    store.copy('none', 'other')
    store.remove('old')
    store.remove('never-saved')
    expect(readdirSync(dir)).toEqual(['new.json'])
    expect(store.load('new')?.doc).toEqual(textDoc('keep me'))
  })

  it('counts notes as written only when they hold text; a broken file is no notes', () => {
    store.save('empty', emptyDoc)
    store.save('full', textDoc('x'))
    writeFileSync(join(dir, 'broken.json'), '{')
    expect(store.written('empty')).toBe(false)
    expect(store.written('full')).toBe(true)
    expect(store.written('missing')).toBe(false)
    expect(store.load('broken')).toBeNull()
  })

  it('keeps a broken file aside, so the next save never writes over the notes it held', () => {
    store.save('s1', textDoc('first'))
    writeFileSync(join(dir, 's1.json'), '{"doc": {"type": "doc", "content": [')
    expect(store.load('s1')).toBeNull()
    const [copy] = readdirSync(dir).filter((f) => f.startsWith('s1.json.corrupt-'))
    expect(copy).toBeDefined()
    store.save('s1', textDoc('second'))
    expect(readFileSync(join(dir, copy!), 'utf8')).toBe('{"doc": {"type": "doc", "content": [')
    expect(store.load('s1')?.doc).toEqual(textDoc('second'))
  })

  it('keeps a session with written notes from being blank (NotesSlice)', () => {
    const slice = new NotesSlice({ written: () => store.written('s1') })
    store.save('s1', emptyDoc)
    expect(slice.blocksBlank()).toBe(false)
    store.save('s1', textDoc('now it counts'))
    expect(slice.blocksBlank()).toBe(true)
  })
})
