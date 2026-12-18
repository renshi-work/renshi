# Chrome extensions (main)

Chrome extensions in identity browsers: added to a browser identity, loaded into its partition, shown in its browsers'
toolbars, kept from the browsers a chat controls. The build plan, decisions and board ids:
`docs/architecture/browser-extensions-plan.md`. Types and the `browserExtensions` contract: `shared/extensions.ts`.

## Parts

`BrowserExtensions` (`index.ts`, one per window: `WindowBrowsers.extensions`, made by the session manager with its
`ExtensionsHost`) holds three parts that reach each other through `ExtensionParts`:

- `runtime.ts` (`ExtensionRuntime`): loads an identity's extensions with its first browser of the launch, with
  electron-chrome-extensions (pinned) for `chrome.action`, `tabs`, `windows` and the popup; follows the settings; gives
  the toolbar its state (`BrowserState.extensions`).
- `install.ts` (`ExtensionInstaller`): reads, adds, updates, reloads and removes them (files under
  the data folder's browser-extensions/‹identity›/, records through `extension.save` / `extension.remove`, which only main
  may send: `MAIN_ONLY_EXTENSION_ACTIONS`); the Chrome Web Store's own "Add to Chrome" (electron-chrome-web-store).
- `walls.ts` (`ExtensionWalls`): the walls in a browser a chat controls.

A browser on an identity reaches them through `TabExtensions` (`WorkspaceBrowserHost.extensions` → `forTabs`): its
tabs' first page waits for `ready`, each tab is told to the library, `setControlled` follows the driver
(`WorkspaceBrowser.driverChanged`). `handlers.ts` routes the contract's calls to the part that does each.

## Run time (`runtime.ts`)

- `prepare` runs once per launch per identity, with its first browser: `walls.prepare`, `installer.setUpStore`, then,
  only when `installer.loadable` lists some, the library (`electron.ts` imports it then), the namespace preload
  (`NAMESPACE_PRELOAD_IDS`, after the library's own) and the extensions in the toolbar's order. `ready` is null for an
  identity with none; the library comes with its first extension, given the tabs open so far. `walls.prepare` comes
  before the library: a preload registered there runs before the library's. Loads and unloads go one at a time; a failure is kept (`error`) and not retried
  from the same folder until `load` is called, which rejects with it. A folder holding another id than its record is refused.
- `settingsChanged` brings what is loaded in line with `loadable` (off, waiting for a review, removed: unloaded; a new
  folder: loaded again); every change tells the toolbars (`onChange`) and the lists (`changed` event).
- Tabs an extension opens (`chrome.tabs.create`, a window's addresses) go to `pickOwner`: the identity's browser used
  last, open, that no chat controls; none: `ExtensionsHost.openTab`, whose new tab is caught as it opens.
- The toolbar's state (`state`): the records, each loaded one with its action for the active tab from
  `action-state.ts`, the only file reaching the library's private parts (`library-shape.test.ts` reads the pinned
  dist). The page menu gets the extensions' items there too, none of one hidden in that browser.
- Popups (`popup.ts`): one at a time, opened through the library's `activateClick` under the icon (CSS px × the app's
  zoom, bottom left); again on the same icon closes it, as do `closePopup`, its tab closing, its extension unloading and
  its page leaving the screen (`WindowBrowsers` after each layout: another tab or browser, no session, the views
  hidden under a Renshi menu or dialog). On macOS one that got no preferred size is shown at `FIXED_POPUP_SIZE`.
  A popup is a window of its own, a child of the app's: main finds the app window as the one with no parent
  (`appContents` in `src/main/index.ts`), or every call from it would be refused while one is open.
- The namespace workaround: `src/preload/extensions/browser-namespace.ts` (its test runs the function as
  `executeInMainWorld` does).

## Adding, updating, removing (`install.ts`)

- Files: `<data>/browser-extensions/<identity>/<id>/<version>/` (a store one's, its manifest given the CRX's `key` so
  Electron gives it its store id); an unpacked one stays in the user's folder (id from its `key`, else Chrome's id of
  its real path) and is never deleted. A download goes to a fresh folder under `.staging/` (dropped on cancel, failure
  and at the next launch) and moves to its version folder only once added.
- Every download is untrusted data until Electron loads it (`crx.ts`): a CRX3 whose `crx_id` is the id asked for,
  signed by the RSA key that id hashes from; unzipped entry by entry (no name outside the folder, at most 300 MB
  inflated and 20 000 files, sizes and CRCs checked, plain files). Nothing in it is run here.
- `manifest.ts` computes, never stores: name (`__MSG_`), icon (a data URL, a path inside the folder), `can` (Chrome's
  warnings in our words; every site implies tabs), `gaps` and `support` (`known.ts` first: 1Password, Bitwarden, Loom;
  store ids checked), the refusal (not manifest version 3). Settings keep `granted` (permissions, sites, content
  scripts' sites; not optional ones).
- One question before adding: what is added may not ask for more than the consent showed. A store link is downloaded
  by `prepare` (its row shows bytes, `nameFromLink` until the manifest is read); the store's button by `install`.
  Failed: `failed` with `retry` (network) and the same token tries again; a refused one is never added.
- The store's button (`store.ts`): `beforeInstall` emits `consent` and waits for `install`/`cancel`; we answer `allow`
  only once added and loaded, and the library's own install finds it loaded. Its `chrome.management.uninstall` (the
  store page's "Remove from Chrome") deletes the files without the record: the row then says `missing`.
- Updates (`updates.ts`): at `setUpStore` (an identity's first browser of the launch) and every 5 h; nothing new asked
  → unload, save, load, old folder gone; more asked → kept beside, the extension off with `pendingUpdate` until
  `review` + `install`. `RENSHI_EXTENSION_STORE` (loopback only) points both at
  `scripts/fixtures/browser-extensions/fake-store.cjs` for try checks.
- Removing: unloaded, its origin's storage and `chrome.storage` (`Local Extension Settings/<id>`, which
  `clearStorageData` leaves) cleared, a store one's folder deleted, then the record. The runtime reports load errors
  through `ExtensionInstaller.loaded` (Settings shows `failed`).

## The walls (`walls.ts`)

Per identity, from its first controlled tab (`ExtensionWalls.prepare`): the walled ids are the settings' extensions
without "Agents can use it" and any loaded one the settings lack (fail closed). Each change of the controlled tabs or
the settings reaches every running worker and marker at once; the switch turned on empties that extension's lists.

- `messages`, the boundary: `src/preload/extensions/walls.ts` (registered for every extension's frames and service
  worker, `walls-electron.ts`) wraps `chrome` in the main world before the library freezes it
  (`src/preload/extensions/walls-world.ts`). From a walled tab: `runtime.onMessage` / `onConnect` dropped, `tabs.*`,
  `scripting.*`, `debugger.*`, `pageCapture`, `tabCapture` refused; tabs and events stripped of `url`, `title`,
  `favIconUrl`, `pendingUrl`; a walled tab's `webNavigation` and `webRequest` events dropped. A worker holds its
  listeners and calls until main first answers (all walled after 20 failed asks); a frame asks synchronously.
- `dom`, cosmetic (`walls-dom.ts`): its own CDP session marks the outermost host of anything naming a walled
  extension (pierced: closed shadow roots, frames) and hides it with a constructable sheet in an isolated world,
  rescanned on DOM changes. `withoutExtensionUi` hides every extension the same way for the agent's screenshots.
- The bridge (`../cdp-bridge.ts`, always): drops extension targets (an out-of-process frame by the navigation its
  parent announced), frames, contexts, requests, Fetch pauses (continued), extension URLs in DOM attributes; refuses
  navigating to one and all but setup and leaving in a tab on one. `agentTabs` lists no such tab.
- Check: `scripts/try-examples/browser-extensions-matrix.sh` (after `pnpm build`), the matrix of
  `scripts/try-examples/browser-extensions-walls.cjs` with the switch off and on; `walls-try.ts` (only with
  `RENSHI_TRY_WALLS`, never packaged) loads Fake Vault itself.

Still visible in a controlled tab, walled or not: the content scripts run (Electron cannot unload them per tab): they
read the page and share `chrome.storage` and cookies with the background; script-drawn UI naming no extension file
is not hidden; the page and the agent's `browser_evaluate` see the extensions' elements (the mark can be removed);
`tabs.onActivated` / `onRemoved` carry the tab's id; a refused callback call leaves no `runtime.lastError`.

## Rules a change keeps

- An extension belongs to one identity (`BrowserIdentity.extensions`). Private and legacy browsers have none: an
  in-memory partition cannot load one.
- Every field of an extension is the user's (`EXTENSION_ACCESS` in `src/main/tools/settings-server/access.ts`). An agent
  may ask to add one or to use one; it never adds, pins, turns off, removes or lets agents use one itself.
- In a browser a chat controls, from given until taken back, every extension without "Agents can use it"
  (`hiddenFromAgents`) is hidden in that browser's tabs (its drawing) and cut off from them (its messages and calls);
  other browsers on the identity keep it. Whatever the switch, the agent never reaches an extension's pages, frames,
  targets or network events, and its screenshots leave extensions' drawing out.
- Never install an Electron `webRequest` handler on an identity partition: one silences the extensions' own
  `chrome.webRequest` for the whole identity.
- No CDP command is sent from inside a debugger event handler (deferred a turn: one crashed Electron).
- Electron is reached through this folder's own seam, so each part is tested in Node on fakes. The library's private
  parts and the two POC workarounds (the `browser` namespace preload, the popup's fixed size on macOS) stay isolated,
  each with the check that catches its breakage.
- Telemetry: counts and flags only (`extension_added`…): never an extension's id, name, link or folder.
