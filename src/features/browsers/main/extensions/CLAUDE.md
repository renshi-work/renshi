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
