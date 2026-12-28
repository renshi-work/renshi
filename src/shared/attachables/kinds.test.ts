import { describe, expect, it } from 'vitest'
import { attachableKey, attachablePageUrl, attachableProblems, attachableTitle, attachableWithheld, isChatBound, isSingleUse, movesWithSession, recordsChat, SHARED_KINDS, type AttachableKind } from '.'
import { FIXTURE_KINDS, FIXTURES, FROM_NEWER } from './test-fixtures'

/** The snapshots were taken from the per-kind switches this registry replaced (`artifactTitle`, the renderer's `artifactUrl` and `artifactProblems`). */
const each = <T>(f: (a: (typeof FIXTURES)[number]) => T) => Object.fromEntries(FIXTURES.map((a) => [a.id, f(a)]))
const kinds = (test: (kind: AttachableKind) => boolean) => (Object.keys(SHARED_KINDS) as AttachableKind[]).filter(test).sort()

describe('shared Attachable kinds', () => {
  it('has an entry for every kind the fixtures hold', () => expect(Object.keys(SHARED_KINDS).sort()).toEqual([...FIXTURE_KINDS].sort()))
  it('titles', () => expect(each(attachableTitle)).toMatchSnapshot())
  it('page urls', () => expect(each(attachablePageUrl)).toMatchSnapshot())
  it('problems', () => expect(each(attachableProblems)).toMatchSnapshot())
  it('single-use kinds: those swept once taken off unsent', () => {
    expect(kinds((k) => SHARED_KINDS[k].singleUse)).toEqual(['app-item', 'artifact-ref', 'file-ref', 'plugin-ref', 'quote', 'test-cases', 'upload', 'upload-ref'])
    expect(FIXTURES.filter(isSingleUse).map((a) => a.kind)).not.toContain('download')
  })
  it('chat-bound kinds: a pasted copy elsewhere is words (not uploads, not project files)', () => {
    expect(kinds((k) => SHARED_KINDS[k].chatBound)).toEqual(['app-item', 'artifact-ref', 'quote', 'test-cases', 'upload-ref'])
    expect(FIXTURES.filter(isChatBound).map((a) => a.id)).toEqual(['cases', 'ref', 'ref-file', 'part', 'issue', 'reply'])
  })
  it('withheld: only an upload left out of the message says why', () => {
    const withheld = Object.entries(each(attachableWithheld)).filter(([, why]) => why !== undefined)
    expect(withheld).toEqual([['up-big', 'too large']])
  })
  it('keys: only an app item names a chat after its key', () => {
    const keys = Object.entries(each(attachableKey)).filter(([, key]) => key !== undefined)
    expect(keys).toEqual([['issue', 'ACM-142']])
  })
  it('records its chat: every kind but a test batch (its chat is the one that started it)', () => {
    expect(kinds((k) => !SHARED_KINDS[k].recordsChat)).toEqual(['test-batch'])
    expect(FIXTURES.filter((a) => !recordsChat(a)).map((a) => a.id)).toEqual(['batch'])
  })
  it('moves with its session: only apps\' items', () => {
    expect(kinds((k) => SHARED_KINDS[k].movesWithSession)).toEqual(['app-item'])
    expect(FIXTURES.filter(movesWithSession).map((a) => a.id)).toEqual(['issue'])
  })
})

describe('an Attachable only a newer Renshi knows', () => {
  it('has a name and is never swept, withheld or moved', () => {
    expect(attachableTitle(FROM_NEWER)).toBe('Needs a newer Renshi')
    expect([isSingleUse(FROM_NEWER), isChatBound(FROM_NEWER), recordsChat(FROM_NEWER), movesWithSession(FROM_NEWER)]).toEqual([false, false, false, false])
    expect([attachableWithheld(FROM_NEWER), attachableKey(FROM_NEWER), attachableProblems(FROM_NEWER), attachablePageUrl(FROM_NEWER)]).toEqual([undefined, undefined, 0, ''])
  })
  it('a kind named as a member of every object is unknown too', () => {
    expect(attachableTitle({ ...FROM_NEWER, kind: 'constructor' } as never)).toBe('Needs a newer Renshi')
  })
})
