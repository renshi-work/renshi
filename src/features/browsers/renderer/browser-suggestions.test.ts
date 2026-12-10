import { describe, expect, it } from 'vitest'
import type { HistoryPage } from '../shared'
import { suggest } from './browser-suggestions'

const NOW = Date.UTC(2026, 11, 5)
const page = (url: string, patch: Partial<HistoryPage> = {}): HistoryPage => ({ url, title: url, visits: 1, typed: 0, lastVisit: NOW, here: true, agentOnly: false, ...patch })
const sources = (pages: HistoryPage[]) => ({ bookmarks: [], environments: [], pages })
const urls = (rows: { kind: string }[]) => rows.flatMap((r) => ('url' in r ? [`${r.kind} ${r.url as string}`] : []))

describe('address bar suggestions', () => {
  it('ranks typed pages above pages visited more often by links', () => {
    const { rows } = suggest('', sources([page('https://shop.test/linked', { visits: 2 }), page('https://shop.test/typed', { visits: 1, typed: 1 })]), false, NOW)
    expect(urls(rows)).toEqual(['history https://shop.test/typed', 'history https://shop.test/linked'])
  })

  it('ranks the agent’s pages below the user’s', () => {
    const { rows } = suggest('', sources([page('https://shop.test/agent', { visits: 3, agentOnly: true }), page('https://shop.test/mine', { visits: 2 })]), false, NOW)
    expect(urls(rows)).toEqual(['history https://shop.test/mine', 'history https://shop.test/agent'])
  })

  it('puts this project’s pages first and completes to the site, then the whole address', () => {
    const pages = [page('https://other.test/', { here: false, visits: 9, typed: 9 }), page('https://shop.test/orders/7')]
    expect(urls(suggest('', sources(pages), false, NOW).rows)[0]).toBe('history https://shop.test/orders/7')
    expect(suggest('sho', sources(pages), true, NOW).completion).toEqual({ text: 'shop.test/', url: 'https://shop.test/' })
    expect(suggest('shop.test/or', sources(pages), true, NOW).completion).toEqual({ text: 'shop.test/orders/7', url: 'https://shop.test/orders/7' })
    expect(suggest('sho', sources(pages), false, NOW).completion).toBeNull()
    expect(suggest('red shoes', sources([]), true, NOW).rows).toEqual([{ kind: 'search', text: 'red shoes' }])
  })
})
