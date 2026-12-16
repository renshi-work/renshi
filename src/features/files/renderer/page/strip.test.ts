import { describe, expect, it } from 'vitest'
import type { OpenFile } from './open-files'
import { stripOf } from './strip'

const text = (text: string, version = 'v1') => ({ kind: 'text' as const, text, version, size: text.length })
const file = (over: Partial<OpenFile> = {}): OpenFile => ({
  id: 'a', disk: text('one\ntwo\nthree\n'), text: 'one\ntwo\nthree\n', revision: 1, dirty: false, saving: false, savedAt: 0, error: null, theirs: null, deleted: false, writing: false, ...over
})
const said = (f: OpenFile, comparing = false, noun: 'file' | 'document' = 'file') => {
  const strip = stripOf(f, { noun, comparing })
  return strip && [strip.tone, strip.message, ...strip.actions.map((a) => a.label)]
}
const conflict = (mine: string, theirs: string, by: 'agent' | 'other' = 'agent') => file({ text: mine, dirty: true, theirs: { disk: text(theirs, 'v2'), by, at: 0 } })
const apart = conflict('ONE\ntwo\nthree\n', 'one\ntwo\nTHREE\n')
const overlap = conflict('MINE\ntwo\nthree\n', 'THEIRS\ntwo\nthree\n')

describe('the state strip', () => {
  it('says nothing at rest, or while edits are only unsaved', () => {
    expect(said(file())).toBeNull()
    expect(said(file({ dirty: true, text: 'x' }))).toBeNull()
  })

  it('offers Keep both when the edits are apart, and leads with Compare when they are not', () => {
    expect(said(apart)).toEqual(['agent', 'The agent changed this file while you were editing.', 'Keep both', 'Keep mine', 'Use the agent’s', 'Compare'])
    expect(said(overlap)).toEqual(['agent', 'The agent changed the same lines you were editing.', 'Compare', 'Keep mine', 'Use the agent’s'])
    expect(said(apart, true)).toEqual(['agent', 'Your edits and the agent’s are on different lines.', 'Keep both', 'Close'])
    expect(said(overlap, true)).toEqual(['agent', 'Your edits and the agent’s touch the same lines.', 'Close'])
    expect(said(conflict('MINE\n', 'THEIRS\n', 'other'))).toEqual(['neutral', 'Another app changed the same lines you were editing.', 'Compare', 'Keep mine', 'Use theirs'])
  })

  it('tells a deletion first, then the writing, a conflict and a failed save', () => {
    const error = { doing: 'save' as const, message: 'This file is read-only on disk' }
    expect(said({ ...apart, writing: true }, false, 'document')).toEqual(['agent', 'The agent is writing this document.'])
    expect(said(file({ deleted: true, writing: true }))).toEqual(['neutral', 'This file was deleted on disk.', 'Save it again', 'Close'])
    expect(said(file({ deleted: true, dirty: true, error }))).toEqual(['error', 'Not saved: this file is read-only on disk.', 'Save it again', 'Close'])
    expect(said(file({ dirty: true, error }))).toEqual(['error', 'Not saved: this file is read-only on disk.', 'Try again'])
    expect(said(file({ dirty: true, error: { doing: 'save', message: 'EACCES: permission denied' } }))).toEqual(['error', 'Not saved: EACCES: permission denied.', 'Try again'])
  })

  it('says why a file is read-only, and how much of a large one shows', () => {
    expect(said(file({ disk: { kind: 'too-large', version: 'v', size: 6.4 * 1024 * 1024, text: 'x' } }))).toEqual(['neutral', 'Showing the first 1 MB of 6.4 MB. Read-only.', 'Open'])
    expect(said(file({ disk: { ...text('x'), readOnly: 'encoding' } }))).toEqual(['neutral', 'This file is not UTF-8 text. Read-only.'])
    const linked = file({ disk: { ...text('x'), linkedTo: '/etc/shop.yaml' } })
    expect(stripOf(linked, { noun: 'file', comparing: false })).toMatchObject({ message: 'A link: saving changes', path: '/etc/shop.yaml' })
  })
})
