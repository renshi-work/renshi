# Chrome extensions (main)

Chrome extensions in identity browsers: added, loaded, shown in the toolbars, kept from browsers a chat controls.
Plan and board ids: `docs/architecture/browser-extensions-plan.md`.
Types and the `browserExtensions` contract: `shared/extensions.ts`.

## Parts

`BrowserExtensions` (`index.ts`, `WindowBrowsers.extensions`, given an `ExtensionsHost`) holds three parts reaching
each other through `ExtensionParts`; `handlers.ts` routes the contract's calls to them.

- `runtime.ts` (`ExtensionRuntime`): loads an identity's extensions with its first browser of the launch, with
  electron-chrome-extensions (pinned); follows the settings; the toolbar's state (`BrowserState.extensions`).
- `install.ts` (`ExtensionInstaller`): reads, adds, updates, reloads, removes (records through `extension.save` /
  `extension.remove`, main's only: `MAIN_ONLY_EXTENSION_ACTIONS`); the store's own "Add to Chrome".
- `walls.ts` (`ExtensionWalls`): the walls in a browser a chat controls.

A browser on an identity reaches them through `TabExtensions` (`forTabs`): its tabs' first page waits for `ready`,
each tab is told to the library, `controlled` (walls, store) follows the driver (`WorkspaceBrowser.driverChanged`).

## Run time (`runtime.ts`)

- `prepare`, once per launch per identity: `walls.prepare` (its preload before the library's), `installer.setUpStore`
  (awaited), then, only when `installer.loadable` lists some, the library (imported then), the namespace preload
  (`NAMESPACE_PRELOAD_IDS`) and the extensions in order. `ready` is null for an identity with none.
- Loads go one at a time. `load` is idempotent: loaded or failed from the same folder, nothing (the settings change
  saving it may have loaded it), unless `again` (Reload). Each outcome goes to `ExtensionInstaller.loaded`
  (Settings' `failed`). A folder holding another id than its record is refused.
- `settingsChanged` brings what is loaded in line with `loadable`; every change tells the toolbars (`onChange`) and the
  lists (`changed`). One leaving the session without the runtime is removed from the identity (`installer.remove`).
- Tabs an extension opens go to `pickOwner` (the identity's browser used last that no chat controls), else
  `ExtensionsHost.openTab` (any address, `SessionBrowsers.openPage`), whose tab is caught as it opens.
- `state`: each loaded one's action for the active tab from `action-state.ts`, the only file reaching the library's
  private parts (`library-shape.test.ts`); one not loaded (off) shows its manifest's icon (`installer.icon`). The page
  menu gets the extensions' items, none of one hidden there.
- Popups (`popup.ts`): one at a time, through `activateClick` under the icon (CSS px × the app's zoom); closed by its
  icon, `closePopup`, its tab or extension going, its page off screen. On macOS one with no preferred size
  gets `FIXED_POPUP_SIZE`. A popup is a child window: main finds the app's as the one with no parent (`appContents` in
  `src/main/index.ts`).
- The namespace workaround: `src/preload/extensions/browser-namespace.ts` (tested as `executeInMainWorld` runs it).

## Adding, updating, removing (`install.ts`)

- Files: `<data>/browser-extensions/<identity>/<id>/<version>/` (the CRX's `key` added, so its id is the store's); an
  unpacked one stays in the user's folder (id from `key`, else of its real path), never deleted (the consent warns
  of one in a project or session). Downloads go to `.staging/` (dropped on cancel, failure, next launch) until added.
- A download is untrusted until loaded (`crx.ts`): a CRX3 whose `crx_id` is the id asked for, signed by the key that id
  hashes from; unzipped entry by entry (no name outside, ≤ 300 MB and 20 000 files, sizes and CRCs checked).
- `manifest.ts` computes, never stores: name, icon, options, `can` (Chrome's warnings in our words), `gaps`, `support`
  (`known.ts` first, not for an unpacked folder), the refusal. Settings keep `granted`; `newAccess` compares match
  patterns. What is added may not ask for more than the consent showed.
- A store link is downloaded by `prepare` (bytes in `progress`); the store's button by `install`. Failed: `failed` with
  `retry` (`install` of the same token). Progress carries `identity`, and `browserId` from the store's
  button; `changed` follows every add, remove, reload and update.
- The store (`store.ts`): the library on identity partitions only (Private: `watchPrivateStore` sees an extension's
  page, `privateStore`). Its IPC passes `guardStoreChannel`: exact origin, a session set up here; `chrome.management`
  is ours (`uninstall`: a native yes, then `remove`); a controlled tab gets constants only. `beforeInstall` emits
  `consent` (one per browser, none when controlled), held till answered (`consents`); `allow` once added, loaded.
- Updates (`updates.ts`): at `setUpStore` and every 5 h; nothing new asked → swapped; more → kept beside, off with
  `pendingUpdate` until `review` + `install`; so is an unpacked folder asking for more (Reload, `loadable`).
  `RENSHI_EXTENSION_STORE` (loopback, not packaged): `fake-store.cjs` for try checks.
- Removing: unloaded (awaited), its storage and `chrome.storage` cleared, a store one's folder deleted, then the
  record; a file still held keeps it, off. `optionsUrl` reads the manifest before it loads.

## The walls (`walls.ts`)

Walled, per identity: the settings' extensions without "Agents can use it" and any loaded one settings lack.

- `messages`, the boundary: `src/preload/extensions/walls.ts` wraps `chrome` before the library freezes it
  (`src/preload/extensions/walls-world.ts`) in every worker and frame. Electron runs it in sub-frames only with
  `nodeIntegrationInSubFrames`: identity tabs and what they open have it (`../browser.ts`); an extension sub-frame
  elsewhere (a library popup) is refused (`walls-electron.ts`). From a walled tab: `runtime.onMessage` / `onConnect`
  dropped; `tabs.*`, `scripting.*`, `debugger.*`, captures refused; `url`, `title`, `favIconUrl`, `pendingUrl`
  stripped; `webNavigation` / `webRequest` events dropped.
- `dom`, cosmetic (`walls-dom.ts`): a CDP session marks and hides the outermost host of anything naming a walled
  extension. Agent snapshots wait for a fresh pass (`withFreshWalls`), screenshots hide every extension
  (`withoutExtensionUi`); both refused after two failed passes.
- The bridge (`../cdp-bridge.ts`, always): no extension targets, frames, contexts, requests, URLs; no navigating to one.
- Checks: `scripts/try-examples/browser-extensions-matrix.sh`.

Not walled: content scripts (read the page; `chrome.storage`, shared both ways, and cookies: "no fills" holds only
for an extension filling through runtime messaging); `scripting.registerContentScripts` (package files, as the
manifest's); `BroadcastChannel` and the worker's `clients` between an extension's frames and its worker;
`chrome.windows.*` (no tab named; the app window is kept from it in `runtime.ts`); script-drawn UI; their elements
to the page and `browser_evaluate`; tab ids in `tabs.onActivated` / `onRemoved`; no `runtime.lastError`.

## Rules a change keeps

- An extension belongs to one identity (`BrowserIdentity.extensions`); Private and legacy browsers have none.
- Every field is the user's (`EXTENSION_ACCESS` in `src/main/tools/settings-server/access.ts`): an agent may ask to add
  or use one, never adds, pins, turns off, removes or lets agents use one itself.
- In a browser a chat controls, every extension without "Agents can use it" (`hiddenFromAgents`) is hidden and cut off
  there; other browsers on the identity keep it. The agent never reaches extension pages, frames, targets or network.
- No Electron `webRequest` handler on an identity partition (it silences the extensions' own `chrome.webRequest`).
- No CDP command from inside a debugger event handler (deferred a turn: one crashed Electron).
- Electron through this folder's seams, each part tested in Node on fakes. The library's private parts and the two POC
  workarounds (namespace preload, macOS popup size) stay isolated, each with its check.
- Telemetry: counts and flags only (`extension_added`…), never an extension's id, name, link or folder.
