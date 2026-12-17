import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LIMITS } from '../shared'
import { ResultStore } from './store'

/** The pages and results kept beside a session's chats: one page file however many calls show it, a call's by its id. */

let dir: string
let store: ResultStore
const files = (kind: 'calls' | 'pages') => (existsSync(join(dir, 'tool-pages', kind)) ? readdirSync(join(dir, 'tool-pages', kind)) : [])
const call = { server: 'claude.ai Mobbin', uri: 'ui://mobbin/search.html', input: { query: 'scheduled tasks' } }
const page = { html: '<!doctype html><p>gallery</p>', csp: { resourceDomains: ['https://mobbin.com'] } }

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'renshi-tool-pages-'))
  store = new ResultStore(dir)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('ResultStore', () => {
  it('keeps a call with its page, its result and its height, and gives them back', () => {
    expect(store.savePage('toolu_1', call, page)).toBe(true)
    expect(store.load('toolu_1')).toEqual({ ...call, ...page })
    expect(store.saveResult('toolu_1', { content: [{ type: 'text', text: 'Found 8' }], structuredContent: { screens: [1] } })).toBe(true)
    store.saveHeight('toolu_1', 431.6)
    expect(store.call('toolu_1')).toEqual({ ...call, result: { content: [{ type: 'text', text: 'Found 8' }], structuredContent: { screens: [1] } }, height: 432 })
    store.saveExpired('toolu_1')
    expect(store.load('toolu_1')?.expired).toBe(true)
  })

  it('names nothing after the call or the server, and keeps one page for many calls', () => {
    store.savePage('toolu_1', call, page)
    store.savePage('toolu_2', { ...call, input: { query: 'cron jobs' } }, page)
    expect(files('pages')).toHaveLength(1)
    expect(files('calls')).toHaveLength(2)
    for (const name of [...files('pages'), ...files('calls')]) expect(name).toMatch(/^[0-9a-f]{64}\.json$/)
  })

  it('refuses a page over the limit, and a result for a call it does not keep', () => {
    expect(store.savePage('toolu_1', call, { html: 'x'.repeat(LIMITS.pageBytes + 1) })).toBe(false)
    expect(store.load('toolu_1')).toBeUndefined()
    expect(store.saveResult('toolu_9', { content: [] })).toBe(false)
    expect(files('calls')).toEqual([])
  })

  it('reads a broken file as nothing kept', () => {
    store.savePage('toolu_1', call, page)
    const [file] = files('calls')
    const path = join(dir, 'tool-pages', 'calls', file)
    // A call file pointing outside its folder is not followed.
    writeFileSync(path, JSON.stringify({ ...call, page: '../../secret.json' }))
    expect(store.load('toolu_1')).toBeUndefined()
    writeFileSync(path, '{')
    expect(store.load('toolu_1')).toBeUndefined()
  })

  it('sweeps the calls no row names, then the pages no call shows', () => {
    store.savePage('toolu_1', call, page)
    store.savePage('toolu_2', call, { html: '<p>other</p>' })
    store.sweep(['toolu_1'])
    expect(files('calls')).toHaveLength(1)
    expect(files('pages')).toHaveLength(1)
    expect(store.load('toolu_1')?.html).toBe(page.html)
    expect(JSON.parse(readFileSync(join(dir, 'tool-pages', 'pages', files('pages')[0]), 'utf8')).html).toBe(page.html)
    store.sweep([])
    expect([...files('calls'), ...files('pages')]).toEqual([])
  })
})
