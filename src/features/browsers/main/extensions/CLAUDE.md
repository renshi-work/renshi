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
