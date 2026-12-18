import { app, Menu, session as electronSession, webContents, type MenuItem, type MenuItemConstructorOptions, type WebContents } from 'electron'

/**
 * The few calls the browsers make on Electron's sessions and menus outside their tabs, in one place so the rest of the
 * feature's rules (the session's browsers, a chat's, the agent's) stay testable in plain Node.
 */

/** Drops a partition's cookies and site data (a private browser that closed, a deleted identity, a cleared one). */
export function clearPartition(partition: string): Promise<void> {
  return electronSession.fromPartition(partition).clearStorageData()
}

/** Forgets the HTTP credentials a partition answered with (the environment's sign-ins changed). */
export function clearAuthCache(partition: string) {
  void electronSession.fromPartition(partition).clearAuthCache().catch(() => {})
}

/** Spelling in a partition's fields follows `language` (an identity's), else the computer's, when Chromium has it. */
export function setSpellcheckLanguage(partition: string, language: string | undefined) {
  const ses = electronSession.fromPartition(partition)
  const wanted = language ?? app.getLocale()
  const available = ses.availableSpellCheckerLanguages
  const found = [wanted, wanted.split('-')[0]].find((l) => available.includes(l))
  if (found && ses.getSpellCheckerLanguages().join() !== found) ses.setSpellCheckerLanguages([found])
}

/** Shows a native menu where the pointer is (the page's right-click menu; extensions' items come built). */
export function popupMenu(template: (MenuItemConstructorOptions | MenuItem)[]) {
  Menu.buildFromTemplate(template).popup()
}

/** The web contents that has the keyboard (a page, its DevTools, the app's own), if any. */
export function focusedContents(): WebContents | null {
  return webContents.getFocusedWebContents()
}
