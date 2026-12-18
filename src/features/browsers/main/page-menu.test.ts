import { describe, expect, it, vi } from 'vitest'
import type { ContextMenuParams, MenuItem } from 'electron'
import type { BrowserController } from './browser'

vi.mock('electron', () => ({ clipboard: { writeText: vi.fn() }, shell: { openExternal: vi.fn() } }))

const { pageMenu } = await import('./page-menu')

const tab = {
  recording: false,
  view: { webContents: { navigationHistory: { canGoBack: () => false, canGoForward: () => false } } }
} as unknown as BrowserController

const bare = {
  linkURL: '',
  mediaType: 'none',
  srcURL: '',
  selectionText: '',
  isEditable: false,
  misspelledWord: '',
  dictionarySuggestions: [],
  editFlags: {},
  x: 1,
  y: 2
} as unknown as ContextMenuParams

const actions = { openTab: () => {}, comment: () => {}, screenshot: () => {}, defaultBrowser: null }
const labels = (items: ReturnType<typeof pageMenu>) => items.map((i) => i.label ?? `—${i.type}`)

describe('the page menu', () => {
  it('puts the extensions’ items in a group of their own, before Inspect', () => {
    const items = [{ label: 'Fill with Vault' }, { label: 'Save to Vault' }] as MenuItem[]
    expect(labels(pageMenu(tab, bare, { ...actions, extensionItems: items })).slice(-6)).toEqual([
      'Print…',
      '—separator',
      'Fill with Vault',
      'Save to Vault',
      '—separator',
      'Inspect'
    ])
  })

  it('has no extension group without items', () => {
    expect(labels(pageMenu(tab, bare, { ...actions, extensionItems: [] })).slice(-3)).toEqual(['Print…', '—separator', 'Inspect'])
  })
})
