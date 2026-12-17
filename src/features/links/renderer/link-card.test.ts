import '@/test-window-api'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AppLinkTarget } from '@/lib/app-links'
import type { LinkBrowsers, LinkBrowserTarget } from '@/lib/link-browsers'

vi.mock('@renshi/design/components/popover', () => {
  const Plain = ({ children }: { children?: ReactNode }) => createElement('div', null, children)
  return { Popover: Plain, PopoverAnchor: Plain, PopoverContent: Plain }
})
vi.mock('@/hooks/use-overlay-open', () => ({ useOverlayHold: () => undefined }))
vi.mock('./use-web-browsers', () => ({ useWebBrowsers: () => [{ id: 'arc', name: 'Arc', kind: 'browser' }, { id: 'safari', name: 'Safari', kind: 'browser' }], useDefaultBrowser: () => 'Arc' }))
vi.mock('@/lib/shortcuts', () => ({ shortcutLabel: () => 'mod' }))

const { LinkCardPopover } = await import('./LinkCard')
const target = (name: string): LinkBrowserTarget => ({ id: name, name, icon: null, open: () => undefined })
const browsers = (chosen: LinkBrowserTarget | null): LinkBrowsers => ({ renshi: { chosen, all: [target('Private'), target('Work')], open: () => undefined }, onSettings: () => undefined })
const linear: AppLinkTarget = { id: 'l1', app: 'Linear', icon: null, open: () => undefined }

/** The card's rows as text, the "Open in" submenu's after its own. */
function rows(given: LinkBrowsers | null, props: object = {}) {
  const card = { open: 'menu' as const, firstAction: { current: null }, close: () => undefined, keepOpen: () => undefined, leave: () => undefined }
  const html = renderToStaticMarkup(
    createElement(LinkCardPopover, { card, href: 'https://mobbin.com', words: 'https://mobbin.com', apps: [], browsers: given, onEscaped: () => undefined, children: null, ...props })
  )
  return [...html.matchAll(/<button.*?<\/button>/g)].map(([row]) => row.replace(/<kbd.*?>/g, ' | ').replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim())
}

describe('the rows of a link’s card', () => {
  const end = ['Copy link', 'Link settings…']

  it('the main browser: it is the click, Renshi’s the other', () => {
    expect(rows(browsers(null))).toEqual(['Open in Arc | Click', "Open in Renshi's browser | mod-click", 'Open in', 'Private', 'Work', 'Arc', 'Safari', ...end])
  })

  it('an identity: it is the click, with its name, the main browser the other', () => {
    expect(rows(browsers(target('Work')))).toEqual(["Open in Renshi's browser Work | Click", 'Open in Arc | mod-click', 'Open in', 'Private', 'Work', 'Arc', 'Safari', ...end])
  })

  it('an app that knows the link takes the click', () => {
    expect(rows(browsers(target('Work')), { apps: [linear] }).slice(0, 3)).toEqual(['Open in Linear | Click', "Open in Renshi's browser Work", 'Open in Arc | mod-click'])
  })

  it('No profile: the main browser only', () => {
    expect(rows({ onSettings: () => undefined })).toEqual(['Open in Arc | Click', 'Open in', 'Arc', 'Safari', ...end])
  })

  it('outside a session (the Marketplace): no settings either', () => {
    expect(rows(null)).toEqual(['Open in Arc | Click', 'Open in', 'Arc', 'Safari', 'Copy link'])
  })

  it('a link that can be changed has its settings last; a file’s has none', () => {
    expect(rows(browsers(null), { onEdit: () => undefined, onRemove: () => undefined }).slice(-4)).toEqual(['Copy link', 'Edit link', 'Remove link', 'Link settings…'])
    expect(rows(browsers(null), { onOpenFile: () => undefined })).toEqual(['Open | Click', 'Copy link'])
  })
})
