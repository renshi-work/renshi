import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { NEW_MODEL_MS, type CatalogModel } from '../../shared'
import { loadLists, markNew, noLists, parseSaved, saveLists, withList, type SavedList } from './saved'

const model = (id: string, has: Partial<CatalogModel> = {}): CatalogModel => ({ id, label: id, efforts: ['low'], fast: false, auto: false, ...has })
const list = (models: CatalogModel[], has: Partial<SavedList> = {}): SavedList => ({ executable: '/bin/codex', version: '1', readAt: 1000, complete: true, models, ...has })

const dir = mkdtempSync(join(tmpdir(), 'renshi-models-test-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('the saved lists', () => {
  it('come back as they were saved', () => {
    const file = join(dir, 'a.json')
    const lists = withList(noLists(), 'codex', 'k', list([model('gpt-9', { newSince: 5, defaultEffort: 'low', aliases: ['nine'] })], { hidden: ['x'] }))
    saveLists(file, lists)
    expect(loadLists(file)).toEqual(lists)
  })

  it('are ignored when the file is missing, broken or of another format', () => {
    const file = join(dir, 'b.json')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(loadLists(file)).toEqual(noLists())
    for (const content of ['{"format":1,"agents"', '[]', 'null', '{}', '{"format":2,"agents":{"codex":{"k":{}}}}', '{"format":1,"agents":{"codex":[1],"other":{}}}']) {
      writeFileSync(file, content)
      expect(loadLists(file)).toEqual(noLists())
    }
  })

  it('drop a model that cannot be read, and then do not claim to be complete', () => {
    const lists = { codex: { k: { ...list([model('a')]), models: [model('a'), { id: 'b' }, null] }, empty: { ...list([]) }, undated: { ...list([model('a')]), readAt: 'x' } } }
    const { codex } = parseSaved({ format: 1, agents: lists })
    expect(Object.keys(codex)).toEqual(['k'])
    expect(codex.k).toMatchObject({ complete: false, models: [model('a')] })
  })

  it('keep the connections read last', () => {
    let lists = noLists()
    for (let i = 1; i <= 9; i++) lists = withList(lists, 'codex', `k${i}`, list([model('a')], { readAt: i }))
    expect(Object.keys(lists.codex)).toEqual(['k9', 'k8', 'k7', 'k6', 'k5', 'k4'])
  })
})

describe('markNew', () => {
  const now = 10 * NEW_MODEL_MS
  const marked = (...args: Parameters<typeof markNew>) => markNew(...args).filter((m) => m.newSince !== undefined).map((m) => m.id)

  it('marks a model the last list did not have', () => {
    expect(marked('codex', list([model('gpt-9'), model('gpt-8')]), list([model('gpt-8')]), now)).toEqual(['gpt-9'])
  })

  it('marks nothing on a first list, nor a model Renshi ships', () => {
    expect(marked('codex', list([model('gpt-9')]), undefined, now)).toEqual([])
    expect(marked('codex', list([model('gpt-6-sol')]), list([model('gpt-8')]), now)).toEqual([])
    expect(marked('claude', list([model('us.anthropic.claude-opus-5', { aliases: ['claude-opus-5'] })]), list([model('x')]), now)).toEqual([])
  })

  it('marks the new model behind an alias that moved', () => {
    const before = list([model('claude-opus-9', { aliases: ['opus'] })])
    expect(marked('claude', list([model('claude-opus-10', { aliases: ['opus'] }), model('claude-opus-9')]), before, now)).toEqual(['claude-opus-10'])
  })

  it('keeps the mark for a week', () => {
    const before = list([model('gpt-9', { newSince: now - 1000 }), model('gpt-8', { newSince: now - NEW_MODEL_MS })])
    expect(markNew('codex', list([model('gpt-9'), model('gpt-8')]), before, now)).toEqual([model('gpt-9', { newSince: now - 1000 }), model('gpt-8')])
  })

  it('does not compare with another account’s list, nor a complete list with a partial one', () => {
    const next = list([model('gpt-9')])
    expect(marked('codex', next, list([model('gpt-8')]), now, false)).toEqual([])
    expect(marked('codex', next, list([model('gpt-8')], { complete: false }), now)).toEqual([])
  })
})
