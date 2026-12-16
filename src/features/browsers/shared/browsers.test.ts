import { describe, expect, it } from 'vitest'
import type { BrowserId } from '../../../shared/core/ids'
import { browserLabel, type BrowserState, type SessionBrowser } from '.'

const settings = { browserIdentities: [{ id: 'i1', name: 'Admin' }] }
const browser = (extra: Partial<SessionBrowser> = {}): SessionBrowser => ({ id: 'b' as BrowserId, kind: 'private', ordinal: 1, openedBy: 'user', createdAt: 0, ...extra })
const pages = (...titles: string[]): BrowserState => ({
  url: 'https://shop.example.com/',
  title: titles[0],
  loading: false,
  canGoBack: false,
  canGoForward: false,
  viewport: 'fit',
  tabs: titles.map((title, i) => ({ id: `t${i}`, url: 'https://shop.example.com/', title, loading: false })),
  activeTab: 't0'
})

describe('browserLabel', () => {
  it('is the page with one page', () => {
    expect(browserLabel(browser(), pages('Cart'), settings)).toBe('Cart')
    expect(browserLabel(browser(), pages(''), settings)).toBe('shop.example.com')
    expect(browserLabel(browser(), null, settings)).toBe('New tab')
  })

  it('is the browser’s name with several pages, numbered as everywhere', () => {
    expect(browserLabel(browser(), pages('Cart', 'Orders'), settings)).toBe('Private')
    expect(browserLabel(browser({ ordinal: 2 }), pages('Cart', 'Orders'), settings)).toBe('Private 2')
    expect(browserLabel(browser({ kind: 'identity', identity: 'i1' }), pages('Cart', 'Orders'), settings)).toBe('Admin')
  })

  it('is the name it was given, whatever it shows', () => {
    for (const state of [null, pages('Cart'), pages('Cart', 'Orders')]) expect(browserLabel(browser({ name: 'Checkout' }), state, settings)).toBe('Checkout')
  })
})
