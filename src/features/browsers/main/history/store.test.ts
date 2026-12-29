import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  dropProjectHistory,
  historyPageCount,
  historyPages,
  historyVisits,
  historyWritten,
  importVisits,
  PRIVATE_HISTORY,
  recordVisit,
  retitleVisit,
  setHistoryRoot
} from './store'

const DAY = 24 * 60 * 60 * 1000
let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'renshi-history-'))
  setHistoryRoot(root)
})

afterEach(async () => {
  await historyWritten()
})

const lines = (key: string) =>
  readFileSync(join(root, key, 'visits.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Record<string, unknown>)

/** The store read again from disk, as at the next launch. */
const reload = () => setHistoryRoot(root)

describe('browser history', () => {
  it('appends each visit as a line, and a retitle as a line of its own', async () => {
    const id = recordVisit('admin', { url: 'https://user:pw@shop.test/orders', title: '', project: '/p', typed: true })!
    retitleVisit('admin', id, 'Orders')
    await historyWritten()
    expect(lines('admin')).toEqual([
      expect.objectContaining({ id, url: 'https://shop.test/orders', title: '', project: '/p', typed: true }),
      { id, title: 'Orders' }
    ])
    expect(recordVisit('admin', { url: 'file:///etc/passwd', title: 'x', project: '/p' })).toBeNull()
  })

  it('folds the retitles into their visits at load and writes the file again compacted', async () => {
    const id = recordVisit('admin', { url: 'https://shop.test/a', title: 'A', project: '/p' })!
    retitleVisit('admin', id, 'A, named')
    await historyWritten()
    reload()
    expect((await historyVisits('admin', '/p', false, '')).visits.map((v) => v.title)).toEqual(['A, named'])
    await historyWritten()
    expect(lines('admin')).toEqual([expect.objectContaining({ id, title: 'A, named' })])
  })

  it('drops visits older than 90 days at load', async () => {
    const dir = join(root, 'admin')
    mkdirSync(dir, { recursive: true })
    const old = { id: 'old', at: Date.now() - 91 * DAY, url: 'https://shop.test/old', title: 'Old', project: '/p' }
    const recent = { id: 'new', at: Date.now() - 89 * DAY, url: 'https://shop.test/new', title: 'New', project: '/p' }
    writeFileSync(join(dir, 'visits.jsonl'), `${JSON.stringify(old)}\n${JSON.stringify(recent)}\n`)
    reload()
    expect(await historyPageCount('admin')).toBe(1)
    await historyWritten()
    expect(lines('admin').map((l) => l.id)).toEqual(['new'])
  })

  it('counts typed visits and tells pages only the agent opened', async () => {
    recordVisit('admin', { url: 'https://shop.test/a', title: 'A', project: '/p', typed: true })
    recordVisit('admin', { url: 'https://shop.test/a', title: 'A', project: '/p', agent: true })
    recordVisit('admin', { url: 'https://shop.test/b', title: 'B', project: '/other', agent: true })
    const { pages } = await historyPages('admin', '/p')
    expect(pages.find((p) => p.url.endsWith('/a'))).toMatchObject({ visits: 2, typed: 1, here: true, agentOnly: false })
    expect(pages.find((p) => p.url.endsWith('/b'))).toMatchObject({ visits: 1, typed: 0, here: false, agentOnly: true })
  })

  it('reads the Private history per project only, and forgets a removed project’s', async () => {
    recordVisit(PRIVATE_HISTORY, { url: 'https://shop.test/a', title: 'A', project: '/p' })
    recordVisit(PRIVATE_HISTORY, { url: 'https://other.test/', title: 'O', project: '/other' })
    expect((await historyPages(PRIVATE_HISTORY, '/p')).pages.map((p) => p.title)).toEqual(['A'])
    await dropProjectHistory('/p')
    expect((await historyPages(PRIVATE_HISTORY, '/p')).pages).toEqual([])
    expect((await historyPages(PRIVATE_HISTORY, '/other')).pages.map((p) => p.title)).toEqual(['O'])
  })

  it('keeps no credentials of an address: an OAuth callback’s code and tokens go, the rest of the address stays', async () => {
    recordVisit('admin', { url: 'https://app.test/cb?code=X&state=Y&tab=2#access_token=Z', title: '', project: '/p' })
    recordVisit('admin', { url: 'https://shop.test/?code=FR', title: '', project: '/p' })
    await historyWritten()
    expect(lines('admin').map((l) => l.url)).toEqual(['https://app.test/cb?state=Y&tab=2', 'https://shop.test/?code=FR'])
  })

  it('cleans the credentials out of a history written before', async () => {
    const dir = join(root, 'admin')
    mkdirSync(dir, { recursive: true })
    const visit = { id: 'v', at: Date.now(), url: 'https://s3.test/f?X-Amz-Signature=abc&v=1', title: 'F', project: '/p' }
    writeFileSync(join(dir, 'visits.jsonl'), `${JSON.stringify(visit)}\n`)
    reload()
    expect((await historyPages('admin', '/p')).pages.map((p) => p.url)).toEqual(['https://s3.test/f?v=1'])
    await historyWritten()
    expect(lines('admin').map((l) => l.url)).toEqual(['https://s3.test/f?v=1'])
  })

  it('also drops old visits while the app runs, once a day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const start = Date.now()
      const dir = join(root, 'admin')
      mkdirSync(dir, { recursive: true })
      const old = { id: 'old', at: start - 89 * DAY, url: 'https://shop.test/old', title: 'Old', project: '/p' }
      writeFileSync(join(dir, 'visits.jsonl'), `${JSON.stringify(old)}\n`)
      reload()
      expect(await historyPageCount('admin')).toBe(1)
      vi.setSystemTime(start + 2 * DAY)
      recordVisit('admin', { url: 'https://shop.test/new', title: 'New', project: '/p' })
      expect((await historyPages('admin', '/p')).pages.map((p) => p.title)).toEqual(['New'])
      await historyWritten()
      expect(lines('admin').map((l) => l.title)).toEqual(['New'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('records and retitles visits made while the history still loads, after the stored ones, and compacts', async () => {
    const dir = join(root, 'admin')
    mkdirSync(dir, { recursive: true })
    const now = Date.now()
    const stored = Array.from({ length: 1000 }, (_, i) => ({ id: `v${i}`, at: now - 1000 + i, url: `https://shop.test/${i}`, title: `Page ${i}`, project: '/p' }))
    // A retitle line: the load compacts the file.
    writeFileSync(join(dir, 'visits.jsonl'), [...stored.map((v) => JSON.stringify(v)), JSON.stringify({ id: 'v0', title: 'First' })].join('\n') + '\n')
    reload()
    const id = recordVisit('admin', { url: 'https://shop.test/new', title: '', project: '/p' })!
    expect(id).toEqual(expect.any(String))
    retitleVisit('admin', id, 'New page')
    const { pages } = await historyPages('admin', '/p')
    expect(pages).toHaveLength(1001)
    expect(pages[0]).toMatchObject({ url: 'https://shop.test/new', title: 'New page' })
    expect(pages.at(-1)).toMatchObject({ url: 'https://shop.test/0', title: 'First' })
    await historyWritten()
    const written = lines('admin')
    expect(written).toHaveLength(1002)
    expect(written[0]).toMatchObject({ id: 'v0', title: 'First' })
    expect(written.slice(-2)).toEqual([expect.objectContaining({ id, url: 'https://shop.test/new' }), { id, title: 'New page' }])
  })

  it('imports visits in one write, cleaned, deduplicated, within 90 days, shown in every project of the identity', async () => {
    const now = Date.now()
    recordVisit('admin', { url: 'https://shop.test/mine', title: 'Mine', project: '/p' })
    await historyWritten()
    const visits = [
      { url: 'https://me:pw@crm.test/deals?code=1&state=2', title: 'Deals', at: now - DAY, project: '', typed: true, imported: 'chrome' as const },
      { url: 'https://crm.test/old', title: 'Old', at: now - 100 * DAY, project: '', imported: 'chrome' as const },
      { url: 'file:///etc/passwd', title: 'x', at: now - DAY, project: '', imported: 'chrome' as const },
      { url: 'https://crm.test/home', title: 'Home', at: now - 2 * DAY, project: '', imported: 'chrome' as const }
    ]
    expect(await importVisits('admin', visits)).toEqual({ visits: 2, pages: 2 })
    // Run again (Bring over again): the same visits are already here.
    expect(await importVisits('admin', visits)).toEqual({ visits: 0, pages: 0 })
    await historyWritten()
    const written = lines('admin')
    expect(written).toHaveLength(3)
    expect(written.slice(1)).toEqual([
      expect.objectContaining({ url: 'https://crm.test/deals?state=2', project: '', typed: true, imported: 'chrome' }),
      expect.objectContaining({ url: 'https://crm.test/home', project: '', imported: 'chrome' })
    ])
    // In every project: here, counted in the project's history; the visits of /p stay out of /q.
    const inQ = await historyPages('admin', '/q')
    expect(inQ.pages.map((p) => [p.url, p.here])).toEqual([
      ['https://shop.test/mine', false],
      ['https://crm.test/deals?state=2', true],
      ['https://crm.test/home', true]
    ])
    expect((await historyVisits('admin', '/q', false, '')).visits.map((v) => v.title)).toEqual(['Deals', 'Home'])
    expect((await historyVisits('admin', '/p', false, '')).visits.map((v) => v.title)).toEqual(['Mine', 'Deals', 'Home'])
    // Read again at the next launch: oldest first, as ever.
    reload()
    expect((await historyVisits('admin', '/p', false, '')).visits.map((v) => v.title)).toEqual(['Mine', 'Deals', 'Home'])
    await expect(importVisits(PRIVATE_HISTORY, visits)).rejects.toThrow('Private browsers keep no imported history.')
  })
})
