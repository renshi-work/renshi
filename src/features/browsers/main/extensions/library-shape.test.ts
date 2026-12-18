import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * electron-chrome-extensions' private members Renshi relies on (action-state.ts, popup.ts, runtime.ts), read from the
 * pinned dist main loads (its ESM build). An update that moves one fails here, before the toolbar or a popup breaks
 * at run time: read the new dist and follow it, or pin back.
 */
const require = createRequire(import.meta.url)
const root = join(dirname(require.resolve('electron-chrome-extensions')), '../..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string; dependencies?: Record<string, string> }
const dist = readFileSync(join(root, 'dist/esm/index.mjs'), 'utf8')
const types = readFileSync(join(root, 'dist/types/browser/index.d.ts'), 'utf8')

/** The source of one top-level `var Name = class … };` of the dist. */
function classSource(name: string): string {
  const start = dist.search(new RegExp(`var _?${name} = class`))
  expect(start, `class ${name}`).toBeGreaterThan(-1)
  const end = dist.indexOf('\n};\n', start)
  return dist.slice(start, end)
}

describe('electron-chrome-extensions, as Renshi uses its private parts', () => {
  it('is the pinned version', () => {
    expect(pkg.version).toBe('4.10.0')
  })

  it('keeps its APIs on `api` (browserAction, contextMenus)', () => {
    const main = classSource('ElectronChromeExtensions')
    expect(main).toMatch(/this\.api = \{\s*browserAction: new BrowserActionAPI\(this\.ctx\),\s*contextMenus: new ContextMenusAPI\(this\.ctx\)/)
    expect(main).toContain('getContextMenuItems(webContents2, params) {')
    expect(main).toContain('return this.api.contextMenus.buildMenuItemsForParams(webContents2, params);')
    // Its preloads are registered in its constructor, so the namespace preload registered after it runs after them.
    expect(main).toContain('this.prependPreload(opts.modulePath);')
    expect(main).toContain('id: "crx-mv3-preload",')
    expect(types).toMatch(/addTab\(tab: Electron\.WebContents, window: Electron\.BaseWindow\): void;/)
    expect(types).toMatch(/selectTab\(tab: Electron\.WebContents\): void;/)
  })

  it('keeps the action state, its observers and its icons where action-state.ts reads them', () => {
    const action = classSource('BrowserActionAPI')
    expect(action).toContain('this.observers = /* @__PURE__ */ new Set();')
    expect(action).toContain('observer.send?.("browserAction.update");')
    expect(action).toContain('if (!observer.isDestroyed()) {')
    expect(action).toMatch(/getState\(\) \{[\s\S]*?return \{ activeTabId: activeTab\?\.id, actions \};/)
    expect(action).toContain('const { icon, tabs, ...rest } = details;')
    // The icon handler: crx://extension-icon/<id>/<size>/<resize>?tabId=<tab>, a PNG Response.
    expect(action).toContain('handleCRXRequest(request) {')
    expect(action).toContain('case "extension-icon": {')
    expect(action).toContain('const tabId = url.searchParams.get("tabId");')
    expect(action).toContain('const extensionId = fragments[1];')
    expect(action).toContain('const imageSize = parseInt(fragments[2], 10);')
    expect(action).toContain('"Content-Type": "image/png"')
    // Per-tab values over the action's own.
    expect(action).toContain('const tabAction = action.tabs[tabId] || (action.tabs[tabId] = {});')
    for (const prop of ['"BadgeBackgroundColor", "color"', '"BadgeText", "text"', '"Title", "title"', '"Popup", "popup"'])
      expect(action).toContain(`handleProp(${prop});`)
    expect(action).toContain('setDetails(event, { tabId, iconModified: Date.now() }, "iconModified");')
  })

  it('opens a popup through activateClick, toggling the open one, and tells it', () => {
    const action = classSource('BrowserActionAPI')
    expect(action).toContain('activateClick(details) {')
    expect(action).toContain('const { extensionId, tabId, anchorRect, alignment } = details;')
    expect(action).toContain('const toggleExtension = !this.popup.isDestroyed() && this.popup.extensionId === extensionId;')
    expect(action).toContain('this.ctx.emit("browser-action-popup-created", this.popup);')
  })

  it('keeps the popup view popup.ts uses (and the preferred size the macOS workaround stands in for)', () => {
    const popup = classSource('PopupView')
    for (const member of ['whenReady() {', 'isDestroyed() {', 'setSize(rect) {', 'updatePosition() {']) expect(popup).toContain(member)
    expect(popup).toMatch(/this\.browserWindow = new BrowserWindow\d*\(\{/)
    expect(popup).toContain('this.extensionId = opts.extensionId;')
    expect(popup).toContain('enablePreferredSizeMode: true')
    expect(popup).toContain('if (this.hidden) this.show();')
    expect(popup).toContain('this.browserWindow.on("blur", this.maybeClose);')
  })

  it('keeps each extension’s context menu items in `menus`, read per call', () => {
    const menus = classSource('ContextMenusAPI')
    expect(menus).toContain('this.menus = /* @__PURE__ */ new Map();')
    expect(menus).toContain('for (const [extensionId, propItems] of this.menus) {')
  })

  it('keeps the windows API on its router, where guardAppWindow replaces it, and its current window in the store', () => {
    const main = classSource('ElectronChromeExtensions')
    expect(main).toMatch(/this\.ctx = \{\s*emit: this\.emit\.bind\(this\),\s*router,\s*session: session2,\s*store\s*\};/)
    const router = classSource('ExtensionRouter')
    expect(router).toContain('this.handlers = /* @__PURE__ */ new Map();')
    expect(router).toContain('const handler = this.getHandler(handlerName);')
    expect(router).toContain('const result = await handler.callback(extEvent, ...args);')
    expect(router).toMatch(/handle\(name, callback, opts\) \{\s*this\.handlers\.set\(name, \{\s*callback,/)
    const windows = classSource('WindowsAPI')
    for (const name of ['get', 'create', 'update', 'remove']) expect(windows).toContain(`handle("windows.${name}", this.${name}.bind(this));`)
    // `windows.create` reaches `createWindow` before its first await: the tabs it opens are told to whose call it is.
    expect(windows).toMatch(/async create\(event, details\) \{(?:(?!await)[\s\S])*?const win = await this\.ctx\.store\.createWindow\(event, details\);/)
    // `windows.update` changes the window's state (Renshi's window): replaced by a read.
    expect(windows).toContain('win.minimize();')
    const store = classSource('ExtensionStore')
    expect(store).toContain('if (typeof this.lastFocusedWindowId !== "number") {')
    expect(store).toContain('return this.lastFocusedWindowId ? this.getWindowById(this.lastFocusedWindowId) : null;')
    expect(store).toContain('if (typeof this.impl.removeWindow === "function") {')
    expect(store).toMatch(/async createWindow\(event, details\) \{[\s\S]*?const win = await this\.impl\.createWindow\(details\);/)
  })
})
