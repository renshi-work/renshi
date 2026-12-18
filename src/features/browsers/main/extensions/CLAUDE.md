# Chrome extensions (main)

Chrome extensions in identity browsers: added to an identity, loaded into its partition, shown in its browsers'
toolbars, kept from the browsers a chat controls. Plan and board ids: `docs/architecture/browser-extensions-plan.md`.
Types and the `browserExtensions` contract: `shared/extensions.ts`.

## Parts

`BrowserExtensions` (`index.ts`, `WindowBrowsers.extensions`, made by the session manager with its `ExtensionsHost`)
holds three parts reaching each other through `ExtensionParts`; `handlers.ts` routes the contract's calls to them.

- `runtime.ts` (`ExtensionRuntime`): loads an identity's extensions with its first browser of the launch, with
  electron-chrome-extensions (pinned); follows the settings; the toolbar's state (`BrowserState.extensions`).
- `install.ts` (`ExtensionInstaller`): reads, adds, updates, reloads, removes (files under browser-extensions/‹identity›/
  of the data folder; records through `extension.save` / `extension.remove`, main's only: `MAIN_ONLY_EXTENSION_ACTIONS`);
  the store's own "Add to Chrome" (electron-chrome-web-store).
- `walls.ts` (`ExtensionWalls`): the walls in a browser a chat controls.

A browser on an identity reaches them through `TabExtensions` (`forTabs`): its tabs' first page waits for `ready`,
each tab is told to the library, `setControlled` follows the driver (`WorkspaceBrowser.driverChanged`).

## Run time (`runtime.ts`)

- `prepare`, once per launch per identity: `walls.prepare` (its preload before the library's), `installer.setUpStore`
  (awaited), then, only when `installer.loadable` lists some, the library (imported then), the namespace preload
  (`NAMESPACE_PRELOAD_IDS`) and the extensions in order. `ready` is null for an identity with none.
- Loads go one at a time. `load` is idempotent: loaded or failed from the same folder, nothing (the settings change
  that saved it may have loaded it first), unless `again` (Reload). Each outcome goes to `ExtensionInstaller.loaded`
  (Settings' `failed`). A folder holding another id than its record is refused.
- `settingsChanged` brings what is loaded in line with `loadable`; every change tells the toolbars (`onChange`) and the
  lists (`changed`). One leaving the session without the runtime (the store page's "Remove from Chrome") is removed
  from the identity (`installer.remove`).
- Tabs an extension opens go to `pickOwner` (the identity's browser used last that no chat controls), else
  `ExtensionsHost.openTab` (any address, `SessionBrowsers.openPage`), whose tab is caught as it opens.
- `state`: each loaded one's action for the active tab from `action-state.ts`, the only file reaching the library's
  private parts (`library-shape.test.ts`); one not loaded (off) shows its manifest's icon (`installer.icon`). The page
  menu gets the extensions' items, none of one hidden there.
- Popups (`popup.ts`): one at a time, through `activateClick` under the icon (CSS px × the app's zoom); closed by the
  same icon, `closePopup`, its tab or extension going, its page leaving the screen. On macOS one with no preferred size
  gets `FIXED_POPUP_SIZE`. A popup is a child window: main finds the app's as the one with no parent (`appContents` in
  `src/main/index.ts`).
- The namespace workaround: `src/preload/extensions/browser-namespace.ts` (tested as `executeInMainWorld` runs it).

## Adding, updating, removing (`install.ts`)

- Files: `<data>/browser-extensions/<identity>/<id>/<version>/` (a store one's manifest gets the CRX's `key`, so its
  id is the store's); an unpacked one stays in the user's folder (id from `key`, else Chrome's id of its real path),
  never deleted. Downloads go to `.staging/` (dropped on cancel, failure, next launch) until added.
- A download is untrusted until loaded (`crx.ts`): a CRX3 whose `crx_id` is the id asked for, signed by the key that id
  hashes from; unzipped entry by entry (no name outside, ≤ 300 MB and 20 000 files, sizes and CRCs checked).
- `manifest.ts` computes, never stores: name (`__MSG_`), icon, options, `can` (Chrome's warnings in our words), `gaps`
  and `support` (`known.ts` first: 1Password, Bitwarden, Loom), the refusal (not manifest version 3). Settings keep
  `granted`. What is added may not ask for more than the consent showed.
- A store link is downloaded by `prepare` (bytes in `progress`); the store's button by `install`. Failed: `failed` with
  `retry`, and `install` of the same token tries again. Progress carries `identity`, and `browserId` from the store's
  button; `changed` follows every add, remove, reload and update.
- The store's button (`store.ts`): `beforeInstall` emits `consent` and waits; held until answered (`consents`: a window
  showing that browser asks it later); `allow` only once added and loaded.
- Updates (`updates.ts`): at `setUpStore` and every 5 h; nothing new asked → swapped; more → kept beside, the extension
  off with `pendingUpdate` until `review` + `install`. `RENSHI_EXTENSION_STORE` (loopback) points at
  `scripts/fixtures/browser-extensions/fake-store.cjs` for try checks.
- Removing: unloaded, its storage and `chrome.storage` (`Local Extension Settings/<id>`) cleared, a store one's folder
  deleted, then the record. `optionsUrl` reads the manifest when it is not loaded yet (Settings' Options).

## The walls (`walls.ts`)

Per identity, from its first controlled tab: walled = the settings' extensions without "Agents can use it" and any
loaded one the settings lack (fail closed). A change reaches every worker and marker at once.

- `messages`, the boundary: `src/preload/extensions/walls.ts` (every extension frame and worker, `walls-electron.ts`)
  wraps `chrome` before the library freezes it (`src/preload/extensions/walls-world.ts`). From a walled tab:
  `runtime.onMessage` / `onConnect` dropped; `tabs.*`, `scripting.*`, `debugger.*`, `pageCapture`, `tabCapture`
  refused; tabs stripped of `url`, `title`, `favIconUrl`, `pendingUrl`; its `webNavigation` / `webRequest` events
  dropped. A worker holds calls until main answers (all walled after 20 failed asks); a frame asks synchronously.
- `dom`, cosmetic (`walls-dom.ts`): its CDP session marks the outermost host of anything naming a walled extension
  (closed shadow roots, frames) and hides it from an isolated world, rescanned on DOM changes. `withoutExtensionUi`
  hides every extension for the agent's screenshots.
- The bridge (`../cdp-bridge.ts`, always): no extension targets, frames, contexts, requests, Fetch pauses, URLs in DOM
  attributes; no navigating to one. `agentTabs` lists no such tab.
- Check: `scripts/try-examples/browser-extensions-matrix.sh` (after `pnpm build`): the matrix of
  `scripts/try-examples/browser-extensions-walls.cjs`, switch off and on (`walls-try.ts`, `RENSHI_TRY_WALLS` only).

Still visible in a controlled tab: content scripts run (read the page, share `chrome.storage` and cookies);
script-drawn UI naming no extension file; the extensions' elements to the page and `browser_evaluate`;
`tabs.onActivated` / `onRemoved` carry the tab's id; a refused callback leaves no `runtime.lastError`.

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
