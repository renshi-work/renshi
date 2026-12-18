import { clipboard, shell, type ContextMenuParams, type MenuItem, type MenuItemConstructorOptions } from 'electron'
import { isWebUrl } from '../../../shared/core/links'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import { accelerator } from '../../../main/shell/menu'
import type { BrowserController } from './browser'

/** At most this many spelling suggestions, as in Chrome. */
const SUGGESTIONS = 3

/** What the page's right-click menu does beyond the tab itself. */
export interface PageMenuActions {
  /** Opens `url` in a new tab of the same browser, behind the one on screen. */
  openTab(url: string): void
  /** "Comment on This Element": the element under the pointer, without the pick step. */
  comment(point: { x: number; y: number }): void
  /** "Add Image to Chat": the image right-clicked (`srcURL`), as a clip in the message box of the chat on screen. */
  addImage(point: { x: number; y: number }, srcURL: string): void
  /** "Add Selection to Chat" (as ⌃⇧Q): the selection, with its pictures, as a clip in the message box of the chat on screen. */
  addSelection(): void
  /** Starts a screenshot of the browser (as ⇧⌘S does). */
  screenshot(): void
  /** The computer's default browser by name, for "Open Link in …". */
  defaultBrowser: string | null
  /**
   * The identity's extensions' items (`chrome.contextMenus`, built by electron-chrome-extensions), none of one hidden in
   * a browser a chat controls; before Inspect, as in Chrome.
   */
  extensionItems?: MenuItem[]
}

/** One entry of the menu: Renshi's own as a template, an extension's as the library built it. */
export type PageMenuItem = MenuItemConstructorOptions | MenuItem

/**
 * The right-click menu of a page, shown as the OS's own menu (Menu.popup): it draws above the native page view, so
 * the page stays live under it. Like Chrome's, it depends on what was clicked (a link, an image, a field, a selection
 * or the bare page); Renshi adds Comment on This Element everywhere, Add Image to Chat on an image, Add Selection to
 * Chat on a selection and Take Screenshot on the bare page, and every variant ends with Inspect.
 */
export function pageMenu(tab: BrowserController, params: ContextMenuParams, actions: PageMenuActions): PageMenuItem[] {
  const wc = tab.view.webContents
  const link = isWebUrl(params.linkURL) ? params.linkURL : ''
  const image = params.mediaType === 'image' && params.srcURL ? params.srcURL : ''
  const selection = params.selectionText.trim()
  const bare = !link && !image && !params.isEditable && !selection
  const flags = params.editFlags
  const groups: PageMenuItem[][] = []

  if (params.isEditable && params.misspelledWord) {
    groups.push([
      ...params.dictionarySuggestions.slice(0, SUGGESTIONS).map((word) => ({ label: word, click: () => wc.replaceMisspelling(word) })),
      { label: 'Add to Dictionary', click: () => void wc.session.addWordToSpellCheckerDictionary(params.misspelledWord) }
    ])
  }
  if (link) {
    groups.push([
      { label: 'Open Link in New Tab', click: () => actions.openTab(link) },
      { label: `Open Link in ${actions.defaultBrowser ?? 'Default Browser'}`, click: () => void shell.openExternal(link) },
      { label: 'Copy Link Address', click: () => clipboard.writeText(link) }
    ])
  }
  if (image) {
    groups.push([
      ...(isWebUrl(image) ? [{ label: 'Open Image in New Tab', click: () => actions.openTab(image) }] : []),
      // Into the session's Downloads tab like any download, without a dialog.
      { label: 'Save Image', click: () => wc.downloadURL(image) },
      { label: 'Copy Image', click: () => wc.copyImageAt(params.x, params.y) },
      ...(isWebUrl(image) ? [{ label: 'Copy Image Address', click: () => clipboard.writeText(image) }] : [])
    ])
  }
  if (params.isEditable) {
    groups.push([
      { label: 'Cut', enabled: flags.canCut, click: () => wc.cut() },
      { label: 'Copy', enabled: flags.canCopy, click: () => wc.copy() },
      { label: 'Paste', enabled: flags.canPaste, click: () => wc.paste() },
      { label: 'Select All', enabled: flags.canSelectAll, click: () => wc.selectAll() }
    ])
  } else if (selection && !link && !image) {
    // A selection made by the right-click itself (macOS selects the word under it) is not one on a link or an image.
    groups.push([{ label: 'Copy', click: () => wc.copy() }])
  }
  if (bare) {
    const history = wc.navigationHistory
    groups.push([
      { label: 'Back', enabled: history.canGoBack(), click: () => void tab.back() },
      { label: 'Forward', enabled: history.canGoForward(), click: () => void tab.forward() },
      { label: 'Reload', click: () => void tab.reload() }
    ])
  }
  // Commenting and screenshots wait for a recording to end, as in the toolbar.
  const point = { x: params.x, y: params.y }
  // A selection's item where Copy is: never in a field, on a link or on an image (that is the image's item).
  const addSelection = selection && !params.isEditable && !link && !image
  groups.push([
    ...(image ? [{ label: 'Add Image to Chat', click: () => actions.addImage(point, image) }] : []),
    ...(addSelection
      ? [
          {
            label: 'Add Selection to Chat',
            // Shown only: the Browser menu's item has the shortcut.
            accelerator: accelerator(SHORTCUTS.addSelectionToChat.keys),
            registerAccelerator: false,
            click: () => actions.addSelection()
          }
        ]
      : []),
    { label: 'Comment on This Element', enabled: !tab.recording, click: () => actions.comment(point) },
    ...(bare ? [{ label: 'Take Screenshot', enabled: !tab.recording, click: () => actions.screenshot() }] : [])
  ])
  if (bare) groups.push([{ label: 'Print…', click: () => tab.print() }])
  if (actions.extensionItems?.length) groups.push(actions.extensionItems)
  groups.push([{ label: 'Inspect', click: () => tab.inspect(params.x, params.y) }])

  return groups.flatMap((group, i) => (i === 0 ? group : [{ type: 'separator' as const }, ...group]))
}
