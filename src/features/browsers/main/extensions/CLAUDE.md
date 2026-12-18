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
