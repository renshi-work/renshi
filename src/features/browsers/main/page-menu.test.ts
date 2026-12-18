import type { ContextMenuParams, MenuItem, MenuItemConstructorOptions } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { isMac } from '../../../main/platform'
import type { BrowserController } from './browser'
import type { PageMenuActions, PageMenuItem } from './page-menu'

vi.mock('electron', () => ({ clipboard: { writeText: vi.fn() }, shell: { openExternal: vi.fn() }, Menu: {} }))

const { pageMenu } = await import('./page-menu')

const tab = (recording = false) =>
  ({
    recording,
    view: { webContents: { navigationHistory: { canGoBack: () => false, canGoForward: () => false } } }
  }) as unknown as BrowserController

const params = (over: Partial<ContextMenuParams> = {}) =>
  ({
    x: 10,
    y: 20,
    linkURL: '',
    srcURL: '',
    mediaType: 'none',
    selectionText: '',
    isEditable: false,
    misspelledWord: '',
    dictionarySuggestions: [],
    editFlags: { canCut: false, canCopy: false, canPaste: true, canSelectAll: true },
    ...over
  }) as unknown as ContextMenuParams

const actions = (): PageMenuActions => ({
  openTab: vi.fn(),
  comment: vi.fn(),
  addImage: vi.fn(),
  addSelection: vi.fn(),
  screenshot: vi.fn(),
  defaultBrowser: 'Safari'
})

/** The menu as its labels, a separator as "—". */
const labels = (items: PageMenuItem[]) => items.map((i) => (i.type === 'separator' ? '—' : i.label))
const item = (items: PageMenuItem[], label: string) => items.find((i) => i.label === label) as MenuItemConstructorOptions

const IMAGE = 'https://shop.test/plan.png'

describe('the page menu', () => {
  it('adds an image to the chat from its own group, before Comment on This Element', () => {
    const a = actions()
    const menu = pageMenu(tab(), params({ mediaType: 'image', srcURL: IMAGE }), a)
    expect(labels(menu)).toEqual([
      'Open Image in New Tab',
      'Save Image',
      'Copy Image',
      'Copy Image Address',
      '—',
      'Add Image to Chat',
      'Comment on This Element',
      '—',
      'Inspect'
    ])
    item(menu, 'Add Image to Chat').click!(null as never, undefined, null as never)
    expect(a.addImage).toHaveBeenCalledWith({ x: 10, y: 20 }, IMAGE)
  })

  it('keeps an image inside a link the link group, then the image', () => {
    const menu = pageMenu(tab(), params({ mediaType: 'image', srcURL: IMAGE, linkURL: 'https://shop.test/p/1' }), actions())
    expect(labels(menu)).toEqual([
      'Open Link in New Tab',
      'Open Link in Safari',
      'Copy Link Address',
      '—',
      'Open Image in New Tab',
      'Save Image',
      'Copy Image',
      'Copy Image Address',
      '—',
      'Add Image to Chat',
      'Comment on This Element',
      '—',
      'Inspect'
    ])
  })

  it('adds a selection to the chat with its shortcut shown, not registered', () => {
    const a = actions()
    const menu = pageMenu(tab(), params({ selectionText: ' Free shipping ' }), a)
    expect(labels(menu)).toEqual(['Copy', '—', 'Add Selection to Chat', 'Comment on This Element', '—', 'Inspect'])
    const add = item(menu, 'Add Selection to Chat')
    expect(add.accelerator).toBe(isMac ? 'Ctrl+Shift+Q' : 'CmdOrCtrl+Shift+Q')
    expect(add.registerAccelerator).toBe(false)
    add.click!(null as never, undefined, null as never)
    expect(a.addSelection).toHaveBeenCalled()
  })

  it('leaves the link, the bare page and a text field as they were', () => {
    expect(labels(pageMenu(tab(), params({ linkURL: 'https://shop.test/' }), actions()))).toEqual([
      'Open Link in New Tab',
      'Open Link in Safari',
      'Copy Link Address',
      '—',
      'Comment on This Element',
      '—',
      'Inspect'
    ])
    expect(labels(pageMenu(tab(), params(), actions()))).toEqual([
      'Back',
      'Forward',
      'Reload',
      '—',
      'Comment on This Element',
      'Take Screenshot',
      '—',
      'Print…',
      '—',
      'Inspect'
    ])
    expect(labels(pageMenu(tab(), params({ isEditable: true, selectionText: 'typed' }), actions()))).toEqual([
      'Cut',
      'Copy',
      'Paste',
      'Select All',
      '—',
      'Comment on This Element',
      '—',
      'Inspect'
    ])
    // A selected link is the link's menu.
    expect(labels(pageMenu(tab(), params({ linkURL: 'https://shop.test/', selectionText: 'shop' }), actions()))).not.toContain('Add Selection to Chat')
  })

  it('adds while recording, when commenting waits', () => {
    const menu = pageMenu(tab(true), params({ mediaType: 'image', srcURL: IMAGE }), actions())
    expect(item(menu, 'Add Image to Chat').enabled).not.toBe(false)
    expect(item(menu, 'Comment on This Element').enabled).toBe(false)
  })

  it('puts the extensions’ items in a group of their own, before Inspect', () => {
    const extensionItems = [{ label: 'Fill with Vault' }, { label: 'Save to Vault' }] as MenuItem[]
    expect(labels(pageMenu(tab(), params(), { ...actions(), extensionItems })).slice(-6)).toEqual([
      'Print…',
      '—',
      'Fill with Vault',
      'Save to Vault',
      '—',
      'Inspect'
    ])
  })

  it('puts them after Add Selection to Chat and Comment on This Element', () => {
    const extensionItems = [{ label: 'Save to Vault' }] as MenuItem[]
    const menu = pageMenu(tab(), params({ selectionText: 'Free shipping' }), { ...actions(), extensionItems })
    expect(labels(menu)).toEqual(['Copy', '—', 'Add Selection to Chat', 'Comment on This Element', '—', 'Save to Vault', '—', 'Inspect'])
  })

  it('has no extension group without items', () => {
    expect(labels(pageMenu(tab(), params(), { ...actions(), extensionItems: [] })).slice(-3)).toEqual(['Print…', '—', 'Inspect'])
  })
})
