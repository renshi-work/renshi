# Browser extensions: the build plan

Status: waves 0, 1 and 2 and the review (security and correctness, every finding fixed) done on
`feature/browser-extensions` (from `rc`), 2026-12-18; Anouar's 1Password test next (what is left: the end of "Wave 2"). Design: "Browser extensions",
https://claude.ai/artifact/HmNdwvRPpifEmPwvAcmfhp (39 boards in 6 rows, ids 1a–6e below; generator and plain HTML of
each board: `~/renshi/design-sources/browser-extensions/`, `gen.py` + `ext.py`, `out/preview/<Board>.html`). Mechanics:
the POC, branch `poc/browser-extensions` (9153d9a3, 622d63d7; `src/features/browsers/main/extensions.ts`,
`extension-control.ts`, the hooks in `cdp-bridge.ts`, `playwright.ts`, `browser-tabs.ts`). This file is what the
builders follow: decisions, architecture, then one part per wave-1 task (A–F), then wave 2 and the review.

Board ids: 1a Main · 1b ToolbarStates · 1c PuzzleMenu · 1d IconMenu · 1e FirstUse · 2a Store · 2b Consent · 2c Installing
· 2d Added · 2e Failed · 2f MostBroken · 3a–3e 1Password at work (OpSignIn, OpLocked, OpUnlocked, OpInline, OpSave) ·
4a IdentityPage · 4b ExtEmpty · 4c ExtPaste · 4d ExtAdding · 4e ExtDetail · 4f AgentOnOp · 4g AgentOnRd · 4h AgentOnDone ·
4i ExtRowMenu · 4j ExtRemove · 4k ExtStates · 5a Controlled · 5b ControlledMenu · 5c–5e HandOff1–3 · 5f AgentAsks ·
5g AgentAsksAccess · 6a PrivateMenu · 6b PrivateStore · 6c ProjectTab · 6d SettingsBrowser (unchanged) · 6e Dark.

## Decisions taken for the build

1. **An extension belongs to one browser identity** (`BrowserIdentity.extensions`, partition `persist:renshi-identity-<id>`).
   Added, turned off and removed on the identity's page in Settings → Browser (Extensions, between Bookmarks and
   History). Private and legacy browsers have none: an in-memory partition cannot load one; said where people look
   (6a, 6b). No copy between identities, no app-wide list.
2. **Three ways in**: the Chrome Web Store's own "Add to Chrome" in a tab on the identity
   (`electron-chrome-web-store` 0.13.0, MIT: it fits Electron 45, it uses `registerPreloadScript` and keys its IPC by
   session), a pasted store link (or id), a folder (Load unpacked). Every way goes through **one consent** (2b): the
   identity, what it can do, what does not work in Renshi, "Agents can’t use it unless you say so". One Renshi can
   mostly not run is warned about with "Add anyway" (2f); only what cannot load is refused (no "Add anyway"):
   manifest v2, no manifest, a CRX whose signature or id does not check.
3. **Our own download for store extensions** (CRX3 from Google's update service, signature and id checked, unpacked
   with `adm-zip` 0.5.18, MIT): the progress row needs bytes (2c), and updates need the permission diff. The store
   library is used for its page integration only (`beforeInstall` = our consent; we install, then answer `allow`, and
   its own `installExtension` finds the extension loaded); its `loadExtensions` and `autoUpdate` are off.
4. **Updates are silent**, as in Chrome (at each identity's first browser of a launch, then every 5 h), except one that
   asks for more than the user granted: downloaded, the extension turned off, "ready and asks for more … Review" (4k)
   until the user takes it (the consent with `update`, listing only what is new).
5. **A new extension with a popup is pinned by itself.** Extensions load again at every launch (Electron forgets them),
   lazily: with the identity's first browser of the launch; a tab's first page waits for them.
6. **Toolbar** (1a–1e): pinned icons right after the address bar, before New tab; the puzzle menu only once the identity
   has an extension (before: "Extensions…" in ⋯); under 640 px the pinned icons fold into the puzzle. A popup is the
   extension's own native window under its icon; opening any Renshi menu or dialog closes it. No site-access UI in v1.
7. **Agent access: per extension, off by default** (`IdentityExtension.agents`). In a browser a chat controls (from
   given until taken back: it has a driver), every extension without it is hidden in that browser's tabs (the POC's
   `dom` and `messages` walls together); the other browsers on the identity are untouched. Whatever the flag, the agent
   never reaches extension pages, frames, targets or network events, and its screenshots leave extension UI out (the
   POC's `CdpBridge` walls, always on).
8. **The agent never widens its own access.** Every field of an extension is `userOnly`/`internal` in
   `src/main/tools/settings-server/access.ts` (`EXTENSION_ACCESS`). The agent may only *ask*
   (`request_browser_extension`, 5f, 5g) to add one or to use one; only the user answers in the chat's card. It never
   pins, turns off, removes or sets agent access. Unpacked folders are never the agent's to ask for.
9. **Sign-in hand-off** (5c–5e): at a login the agent stops and calls `ask_user_to_sign_in`, which returns at once
   (its turn ends with a plain request); the card in its chat offers Take back, then "Give back and go on", which
   gives the browser back and sends the chat "Signed in … Go on". No tool call held open for minutes.
10. **1Password signs in to its account in the extension.** Native messaging (the desktop app link, Touch ID) is not
    promised: a known gap, said at the consent, after adding (2d) and on its row (4e).
11. **The project page's Browser tab** lists each identity's extensions with "Agents can use it" / "Hidden from
    agents" / "Off" (6c). Settings → Browser's list does not change (6d).
12. **The POC's two workarounds stay**, isolated and commented, each with a check that catches its breakage: the
    `browser` namespace preload (Chromium 156's own `browser` is not patched by electron-chrome-extensions) and the
    popup's fixed 380×560 on macOS (the popup never gets a preferred size there).
13. **Known gaps, handled or written down**: never install an Electron `webRequest` handler on an identity partition
    (it silences the extensions' own `chrome.webRequest` for the whole identity); no CDP command from inside a debugger
    event handler (deferred a turn: the POC saw a crash once); `chrome.tabs.query` and tab events showed controlled
    tabs' URLs to a walled extension: the walls strip `url`, `title`, `favIconUrl`, `pendingUrl` of walled tabs;
    what stays visible (cookies of the identity, `webNavigation` events if not wrapped) is listed in the folder's
    CLAUDE.md. `chrome.permissions.request` (optional permissions) is refused in v1.
14. **Telemetry**: counts and flags only (`extension_added`, `extension_add_failed`, `extension_removed`,
    `extension_agents_changed`, `extension_update`, `sign_in_hand_off` in `src/shared/core/telemetry-events.ts`), never
    an extension's id, name, link or folder.

## Architecture

### Data: settings, files, memory

- **settings.json**, per identity, in the toolbar's order: `IdentityExtension` (`src/features/browsers/shared/extensions.ts`):
  `id`, `name`, `version`, `source` (`store` | `unpacked` + path), `addedAt`, `off?`, `pinned?`, `agents?`, `granted`
  (the permissions and host permissions agreed to), `pendingUpdate?`. User choices and what update checks need: small,
  read by the agent's `get_settings` as USER ONLY, gone with the identity.
- **Files** (main's): the data folder's `browser-extensions/<identity>/<id>/<version>/` (unpacked CRX); a staging
  folder per `prepare` token beside it, dropped on cancel or at the next launch; an unpacked extension stays in the
  user's folder. An identity deleted: its folder goes (`identitiesGone`); an extension removed: its folder and its data
  in the partition (storage of `chrome-extension://<id>`, its `Local Extension Settings/<id>` leveldb: task B checks
  which Electron clears).
- **Memory**: what is loaded per partition, the library instance, popups, walls; read from the files at each launch.
  Manifest-derived facts (icon, `can`, `gaps`, popup, options) are computed, never stored.
- **Settings actions** (`src/shared/app-settings.ts`, rules in `main/identities/extensions.ts`, tested):
  `extension.set` (the user's switches, from the window; refuses turning on one whose update waits),
  `extension.save` and `extension.remove` (the installer's: `MAIN_ONLY_EXTENSION_ACTIONS`, refused from the window in
  `src/main/ipc/settings.ts`). No settings tool reaches any of them.

### Main (`src/features/browsers/main/extensions/`, its `CLAUDE.md`)

`BrowserExtensions` (`index.ts`) is made by the session manager with its `ExtensionsHost` (settings, `apply`, the
contract's emitter, `track`, the data folder, project names, the folder picker, `openTab` on an identity,
`browserOf(wc)`), held by `WindowBrowsers.extensions`. One for the app's life: Electron keeps the partitions, what is
loaded there and the library on each (a second one on a session throws) when the window closes, so a window opened
again (macOS, the Dock) binds to the same; with no window open its events go nowhere. Three parts, reaching each other
through `ExtensionParts`:

- `ExtensionRuntime` (task A): per identity partition, once per launch: walls first (`walls.prepare`), the store
  (`installer.setUpStore`), electron-chrome-extensions 4.10.0, the namespace preload, then `installer.loadable()`.
  Tabs (`tabOpened`, `tabSelected`), the toolbar's state, popups, options, the settings followed.
- `ExtensionInstaller` (task B): `list`, `prepare`/`install`/`cancel`, `remove`, `reload`, `checkUpdate`, `review`,
  updates, the store's button, CRX checks, manifests (`can`, `gaps`, `support`).
- `ExtensionWalls` (task C): `prepare(session)`, `setControlled(wc, on)`, `settingsChanged` (agent flags).

Seams into the browsers (done in wave 0): `WorkspaceBrowserHost.extensions(identity, owner)` → `TabExtensions`
(`ready`, `tabOpened`, `tabSelected`, `controlled`, `state`, `onChange`), used by `BrowserTabs` (first navigation
waits for `ready`, `setControlled` follows `WorkspaceBrowser.driverChanged` from `SessionBrowsers.setDriver`, its
state carries `BrowserState.extensions`); `WorkspaceBrowserHost.privateStore(partition)` for Private browsers (6b);
`WindowBrowsers.identitiesChanged` → `settingsChanged` (which tells `identitiesGone` itself, also of a deletion made with
no window open); `SessionBrowsers`' `closed` → `browserClosed` (its held store consent refused). Preloads built beside the window's
(`electron.vite.config.ts`): `src/preload/extensions/browser-namespace.ts` (A), `src/preload/extensions/walls.ts` (C),
paths from `main/extensions/preloads.ts`.

Electron is reached through a seam of the folder (`electron.ts`, task A creates it; B and C add their calls in files
of their own if they need more), so the parts are tested in Node on fakes, as `main/electron.ts` does for browsers.

### The contract: `browserExtensions` (`window.api.browserExtensions`)

Calls: `list`, `prepare(identity, from)`, `install(token, { agents? })`, `cancel`, `remove`, `reload`, `checkUpdate`,
`review`, `openPopup(browserId, id, anchor)`, `closePopup`, `openOptions`. Events: `changed { identity }`,
`consent { browserId, prepared }` (the store's button), `progress` (`adding` with bytes, `added` with `popup` and a
note, `failed` with retry, `canceled`), `privateStore { browserId, url }`. Switches (off, pinned, agents) are the
settings action `extension.set` through `applySettings`. The toolbar reads `BrowserState.extensions`
(`BrowserExtensionsState`: items with icon, badge, title, pinned, off, hidden, popup, options; `controlled`; the open
`popup`). `browsers.handOffDone(browserId, goOn)` and `SessionBrowser.handOff` carry the sign-in hand-off.

### Renderer

`src/features/browsers/renderer/extensions/`: toolbar pieces (E), Settings pieces under `settings/` (F), the ask card
(D). Shared in wave 0: `ExtensionIcon`, `ExtensionConsentDialog` (plain; F draws it to 2b/2f), `RemoveExtensionDialog`
(plain; F draws it to 4j), `browserExtensionsClient`, the words in `shared/extension-copy.ts` (F owns it after wave 0:
`agentAccessWarning`, `extensionAgentWords`, `PASSWORD_MANAGERS`).

### The agent's side

`request_browser_extension` and `ask_user_to_sign_in` on the `qa` server (browsers' tools, task D). The ask card is a
`PermissionRequest` with `input: ExtensionAsk` (`isExtensionAsk`) and one question whose option labels are
`EXTENSION_ASK_ANSWERS`, answered through `answerQuestions`: three answers for 5f, two for 5g, never auto-answered (Full
access included), aborted = no. The briefing's Browser section lists each given identity's extensions and whether
the agent meets them, so a change of the switch reaches the agent as a briefing change.

## Wave 0 (done, this commit)

Dependencies pinned (`electron-chrome-extensions` 4.10.0, `electron-chrome-web-store` 0.13.0, `adm-zip` 0.5.18,
`@types/adm-zip` 0.5.7; all MIT, their deps MIT/BSD). Shared types and helpers (`shared/extensions.ts`,
`shared/extension-copy.ts`, tests), `BrowserIdentity.extensions`, `BrowserState.extensions`, `SessionBrowser.handOff`;
the `browserExtensions` contract in `CONTRACTS` with its handlers wired in `src/main/index.ts`; `browsers.handOffDone`
(stub: drops the card); the three settings actions with their rules and tests; `IDENTITY_ACCESS.extensions` and
`EXTENSION_ACCESS`; the main-only check; the search row; the telemetry events; the skeleton parts (no-ops, `list` and
the toolbar state read from settings so the UIs can start, the rest refuses "not built yet"); every hook in the
existing browser files; the preload entries; the fixtures (`scripts/fixtures/browser-extensions/`: Fake Vault, the
loopback login site, the POC's checks as references in `poc/`).

## Wave 1: six builders in parallel

No two tasks own the same file. A task needing a change in a file it does not own asks the lead (or adds a function
in a file of its own and leaves the one-line call for the merge). Each task updates the CLAUDE.md of the folders it
touches (8 KB budget, `src/docs.test.ts`) and runs `pnpm check`.

### A. Runtime: loading, tabs, popups (main) — `browser-ext-runtime`

Owns: `main/extensions/runtime.ts`, new `main/extensions/electron.ts`, `popup.ts`, `action-state.ts`,
`library-shape.test.ts`, `src/preload/extensions/browser-namespace.ts`, `main/browser-tabs.ts`,
`main/workspace-browser.ts`, `main/browser-views.ts`, `main/page-menu.ts`, `main/window-browsers.ts`.
Boards: 1a, 1b (state), 1c/1d (opening a popup, Options), 3a–3e (the popup window, the content scripts in pages), 5a
(the toolbar's `hidden`).

- `prepare(identity, owner)`: once per launch per identity: `fromPartition`, `walls.prepare`, `installer.setUpStore`,
  `new ElectronChromeExtensions({ session, createTab, selectTab, removeTab, createWindow, requestPermissions: () => false })`
  (dynamic import), the namespace preload (`service-worker` and `frame`, after the library's), then
  `installer.loadable(identity)` in order; `ready` is null when nothing loads. Tabs opened before the library are given
  to it (the POC's `tabs` set).
- The owner (where `chrome.tabs.create` / `windows.create` open): the identity's browser used last that no chat
  controls; when every one is controlled, `host.openTab(identity, url)` (a user browser in the session on screen).
  A walled extension never opens a tab in a controlled browser.
- Toolbar state: the action's icon (as a data URL, ≤ 32 px), badge, title for the active tab, from the library's
  private `api.browserAction` (`getState`, `handleCRXRequest` for icons, an observer for updates) in `action-state.ts`
  only; `library-shape.test.ts` reads the pinned dist and fails when those members move. `hidden` from
  `hiddenFromAgents`. `onChange` on every action update, load, unload, pin, popup open/close.
- Popups (`popup.ts`): `activateClick` with the anchor in window points (CSS px × the window's zoom), alignment bottom
  left; the macOS workaround (fixed 380×560 when no preferred size came, after `whenReady`) isolated with a test on a
  fake popup; one popup at a time; closes on `closePopup`, when the browser is hidden or its session leaves the screen,
  and on a press of its icon (also when that press's blur closed it first: `TOGGLE_CLOSE_MS`).
- Renshi's window is the only window the library knows: `windows.update` only reads it and `windows.remove` closes the
  tabs that extension's `windows.create` opened (`guardAppWindow`, the router's handlers replaced; `removeWindow` a
  no-op), never the window.
- Settings followed: off/removed → unload; on/added/updated → load; pin and agents → `changed`.
- Page menu: the extensions' `contextMenus` items (`getContextMenuItems`), none of a hidden extension.
- The namespace preload (`browser-namespace.ts`): the POC's code, commented as a workaround; checked by wave 2's
  matrix (1Password's background starts) and a unit test of its function on fake `chrome`/`browser` objects.

Tests: `runtime.test.ts` on the fake seam (load order, nothing loads for an identity without extensions, off unloads,
owner choice, state per tab and `hidden`, settings followed), `popup.test.ts`, `library-shape.test.ts`, browser-tabs
(first navigation waits, a navigation meanwhile wins, `setControlled` reaches new tabs).

### B. Install, store, updates (main) — `browser-ext-install`

Owns: `main/extensions/install.ts`, new `crx.ts`, `manifest.ts`, `known.ts`, `updates.ts`, `store.ts`, their tests,
`main/identities/extensions.ts` (+ test), `scripts/fixtures/browser-extensions/` (test CRXs it builds).
Boards: 2a, 2b and 2f (what the consent says), 2c–2e (progress events), 4b–4e, 4i (Check for an update), 4j, 4k, 6b.

- `prepare`: a store link (`storeExtensionId`) → the CRX3 from `https://clients2.google.com/service/update2/crx`
  (`response=redirect`, `acceptformat=crx3`, `prodversion` = Electron's Chrome), streamed with progress; checked: the
  header's `signed_header_data.crx_id` is the requested id and the SHA-256 of one of its RSA keys, that key's
  signature over `"CRX3 SignedData\x00" + len + signed_header_data + zip` verifies; unzipped (no entry outside the
  folder, at most 300 MB and 20 000 files) into the token's staging folder. A folder: its `manifest.json` (else "No
  manifest.json in ‹folder›. Pick the folder that holds it."), id from its `key`, else Chrome's id of the path.
- `manifest.ts`: the localized name (`__MSG_…__`, `default_locale`), icon (largest ≤ 128 px as a data URL), popup,
  options; `can` lines from permissions and host permissions in the user's words (all sites → "Read and change your
  data on every site you open in ‹identity›"; some → "on github.com and 2 other sites"; clipboard, notifications,
  bookmarks, history, downloads…); `gaps` from the APIs Renshi lacks (nativeMessaging, desktopCapture, tabCapture,
  identity, sidePanel… the list checked in wave 2's matrix); `support`; manifest v2 → refused. `known.ts`: wording for
  extensions whose gap needs their own words (1Password: "Unlocking with the 1Password app or Touch ID." / what still
  works), ids checked against the store.
- `install(token, { agents })`: staging → its version folder, `extension.save` (`granted`, `pinned` when it has a
  popup, `agents` when asked), `runtime.load`, `progress` events, `extension_added`; any failure: `failed`, staging
  dropped, nothing saved. `cancel`: during the download too.
- `store.ts`: `setUpStore(identity, partition)` = `installChromeWebStore({ session, extensionsPath: <identity folder>,
  loadExtensions: false, autoUpdate: false, beforeInstall })`; `beforeInstall` builds the consent from the store's
  manifest and icon, emits `consent` for `host.browserOf(frame)` and waits for `install` / `cancel` of that token (our
  download, then `allow`). A Private partition: `privateStore` and `deny`. Check the library adds no `webRequest`
  handler (4.10.0 / 0.13.0 add none today).
  Security review (after wave 2): 0.13.0 takes IPC from any origin *starting with* the store's
  (`chromewebstore.google.com.attacker.example`) and its `chrome.management.uninstall` deletes `<extensionsPath>/<id>`
  unchecked (`'../..'`) and unasked. Now every handler it registers goes through `guardStoreChannel` (exact origin, a
  session set up for the store, unknown channels refused); `chrome.management` is Renshi's (`getAll`: the identity's
  store extensions, named only; `setEnabled` refused; `uninstall`: a well-formed id of a store extension, a native
  question, then `installer.remove`); in a tab a chat controls only constant answers, "Add to Chrome" is told no;
  one consent per browser. Private partitions get no library: `watchPrivateStore` sees a store extension's page in
  the tab and emits `privateStore`.
- `updates.ts`: the update service's `updatecheck` for each store extension at prepare and every 5 h; a newer version
  downloaded and checked; asks for nothing new → unload, swap, load, save; asks for more → `pendingUpdate`, off,
  `extension_update`; `review` = the consent of what is new, `install(token)` takes it.
- `remove`: unload (awaited), its data in the partition, its folder, `extension.remove`; a file still held (Windows)
  keeps the record, off, and says to try again. `reload` (unpacked): read again, reload; asking for more than
  `granted`, held off as an update that asks for more (off, `pendingUpdate`, `review`). `loadable` reads an unpacked
  folder's manifest each time, so one changed while Renshi was closed is held off the same way, never loaded wider.
- "More" is by match pattern (`patternCovers`: scheme, `*` = http and https, host and `*.` subdomains, port, path;
  `<all_urls>`; a `file://` pattern is its own access). An unpacked folder gets no `known.ts` words (its `key` may
  claim any store id); its consent names the folder and warns when it is inside a project or a session's folder. `list`: the records with what their files say, `status` (`missing`, `failed` with the runtime's error).

Tests: `crx.test.ts` (CRX3 built in the test with node:crypto: good, wrong id, bad signature, an entry outside the
folder, too large), `manifest.test.ts` (Fake Vault, a 1Password-like and a Loom-like manifest, MV2, `__MSG_`),
`install.test.ts` (prepare/install/cancel on fakes, records, pin, agents, progress order, remove), `updates.test.ts`.

### C. Walls: what a chat's browser keeps from extensions (main) — `browser-ext-walls`

Owns: `main/extensions/walls.ts`, new `walls-dom.ts`, `src/preload/extensions/walls.ts`, `main/cdp-bridge.ts` (+ test),
`main/playwright.ts`, `main/debugger-lease.ts` (+ test). Boards: 5a, 5b, 5e (in the page: no mark in the fields, no
menu, no save prompt), 3d/3e ("in a browser a chat controls it never shows").

- Port the POC's `extension-control.ts`, driven by settings instead of variables: `dom` (CDP `DOM.getDocument` with
  `pierce`, the outermost host of anything loading a walled extension's resources marked, one constructable sheet in
  an isolated world of its own, scanned while controlled) and `messages` (the preload: a worker is told its walled tab
  ids on every change and asks at start; a frame asks synchronously; `runtime.onMessage` / `onConnect` from walled
  tabs dropped; `tabs.*`, `scripting.*`, `debugger.attach` on them refused). Agent flag on → that extension's lists
  empty at once; off → the walls rise in every controlled tab.
- New: walled tabs leave `tabs.query` / `get` results and tab events stripped of `url`, `title`, `favIconUrl`,
  `pendingUrl` (the POC's gap); what stays visible is written in the folder's CLAUDE.md.
- `CdpBridge` (always on, whatever the flag): the POC's filtering of extension targets, frames (in-process ones
  reported detached), execution contexts, frame tree, network events and Fetch pauses; `Page.navigate` to an extension
  page refused, a tab on one refuses all but setup and leaving. Every CDP command sent in reaction to an event is
  deferred a turn (`setTimeout`), the crash the POC saw once.
- `playwright.ts`: extension tabs out of the agent's pages; its screenshots through `withoutExtensionUi` (every
  extension's drawing invisible for the capture), with `withoutAgentOverlay`.
- No `webRequest` handler anywhere (the `requests` wall stays out).

Tests: `cdp-bridge.test.ts` (each filter, the refusals, deferral), `walls.test.ts` (fake session and workers: ids told
on given/taken, new tab while controlled, a worker started later asks, agent flag on/off), `walls-preload.test.ts` (the
preload's function on a fake `chrome`: dropped message, refused call, stripped query), playwright's tab scope.

### D. The agent: asks and the sign-in hand-off — `browser-ext-agent`

Owns: `main/session-browsers.ts` (+ test), `main/chat-browsers.ts`, `main/agent-browsers.ts`, `main/tools.ts`, new
`main/extension-asks.ts`, `main/briefing.ts` (+ snapshot), `renderer/extensions/ExtensionAskBody.tsx`,
`renderer/HandOffCard.tsx`, core `src/renderer/src/chat/composer/AskCard.tsx`, `permissions.ts` and the composer's
mount of the hand-off card, `src/main/chats/chat.ts` (`askQuestions` taking the card's `input`), `src/main/tools/`
(`context.ts`, `mcp.ts`, `mcp.test.ts` snapshot) as needed. Boards: 5c, 5d, 5e, 5f, 5g.

- `request_browser_extension({ identity, extension, agents?, why })`: only an identity given to the project; a store
  link or id only. Not on the identity: `installer.prepare` → the 5f card (`kind: 'add'`, three answers) → `install`
  with `agents` per the answer. Already there without agent access: the 5g card (`kind: 'agents'`, the warning of
  `agentAccessWarning`) → yes: `extension.set { agents: true }` applied by main on the user's answer
  (`extension_agents_changed { asked: true }`). Already usable: says so. No answer, abort, deny: nothing changes.
- `ask_user_to_sign_in({ site?, why })` on the chat's current browser: sets `SessionBrowser.handOff`, returns "Asked:
  end your turn". Taking the browser back marks it `taken` (`sign_in_hand_off`); the card (5c → 5d) is in that chat's
  composer: Take back = `setDriver(null)`, "Give back and go on" = `handOffDone(goOn)`: driver back, then the chat is
  sent "Signed in to ‹site› in ‹identity›. Go on." (a user message, 5e's "Got Work back"); × dismisses.
- Briefing: per given identity, its extensions the agent meets and the ones hidden from it; rules: never sign in for
  the user, call `ask_user_to_sign_in` at a login; ask for an extension only when the user's request needs it.

Tests: the tools on fakes (refusals, the card's content, answers → install options, the flag only on yes), the
hand-off in `session-browsers.test.ts`, `AskCard` with an `ExtensionAsk` (static markup, as `routine-parts.test.ts`),
the briefing snapshot, `mcp.test.ts`.

### E. The toolbar and the workspace (renderer) — `browser-ext-toolbar`

Owns: `renderer/BrowserPanel.tsx`, `renderer/toolbar.ts` (+ test), `renderer/BrowserMenuItems.tsx`,
`renderer/WorkspaceBrowserDialogs.tsx`, `renderer/use-workspace-browsers.tsx`, `renderer/extensions/ExtensionIcon.tsx`,
new `renderer/extensions/ToolbarExtensions.tsx`, `ExtensionsMenu.tsx`, `ExtensionIconMenu.tsx`, `ExtensionRows.tsx`,
`toolbar-extensions.ts` (+ test). Boards: 1a–1e, 2a, 2c–2e (toolbar side), 5a, 5b, 6a, 6b, 6e.

- Pinned icons after the address bar, before New tab (badge, pressed while its popup is open, a turning place while
  one is added); the puzzle only once `items` is not empty; under 640 px the pinned icons fold into it
  (`toolbar.ts`). A click: `openPopup` with the icon's rect. Every Renshi menu or dialog opening calls `closePopup`
  (core's `useOverlayOpen`).
- Puzzle menu (1c, 5b, 6e): "Extensions on ‹identity›", rows (Off grey; in a controlled browser hidden ones with
  "Hidden", off ones left out, the line "Chat n controls this browser. What agents can’t use is hidden here." and Take
  back), each row's submenu (Open ‹name›, Pinned to the toolbar, Options, Turn off, Remove from ‹identity›…), Manage
  extensions… (Settings, the identity's page), Chrome Web Store (a tab here). Right-click on an icon (1d): the same
  at the pointer. The menus are Radix with the overlay rule (the page's still picture), never over the native view.
- ⋯ (1e, 6a): "Extensions…" while the identity has none (its Settings page); on a Private browser the greyed line
  "A Private browser has none: it keeps nothing. They live on an identity."
- Rows under the toolbar, each with its own space above the page (`ExtensionRows`): adding (2c, bytes, Cancel), added
  (2d, the note, "Sign in to 1Password" = open its popup), failed (2e, Try again), Private store (6b, "Open in ▸" the
  project's identities then New identity…), hidden (5a: a click on a grey icon: "Hidden while Chat n controls this
  browser", Take back, Show chat). The consent of the store's button (`consent` event) is `ExtensionConsentDialog`
  inside the workspace; Remove… is `RemoveExtensionDialog` there too.

Tests: `toolbar.test.ts` (folding), `toolbar-extensions.test.ts` (what the toolbar and menus show per state: none,
pinned, off, hidden, controlled, Private, narrow), the rows' reducer.

### F. Settings and the project page (renderer) — `browser-ext-settings`

Owns: `renderer/IdentitySettings.tsx`, `renderer/ProjectBrowserIdentities.tsx`, `renderer/settings.ts`,
`shared/extension-copy.ts` (+ test), `renderer/extensions/ExtensionConsentDialog.tsx`,
`renderer/extensions/RemoveExtensionDialog.tsx`, new `renderer/extensions/settings/*` (`IdentityExtensions.tsx`,
`ExtensionSettingsRow.tsx`, `AddExtensionMenu.tsx`, `PasteStoreLink.tsx`, `AgentAccessDialog.tsx`, helpers + tests).
Boards: 2b, 2f (the consent dialog), 4a–4k, 6c, 6d.

- The section (4a) between Bookmarks and History: "In every ‹identity› browser. Hidden in a browser a chat controls,
  unless agents can use it.", the columns "Agents can use it" and "On"; a row: icon, name, its line (version; "1
  feature doesn’t work in Renshi" opening 4e in place; "Unpacked · ‹folder›" with Reload; "‹version› · Off";
  "‹version› is ready and asks for more: … · Review"; "Adding · 0.4 of 1.1 MB · Cancel"), the two switches, ⋯ (4i).
  "Agents can use it" turned on asks (4f, 4g: `agentAccessWarning`; Cancel is the easy button); off asks nothing.
- Add extension (4b): Chrome Web Store (a tab on the identity in the session on screen), Paste a store link… (4c:
  one field, Enter → `prepare` → the consent), Load unpacked folder… (`prepare` with no path); errors under the list
  (4k). The consent dialog and Remove (4j) drawn as the boards.
- Project page, Browser tab (6c): each given identity's extensions with `extensionAgentWords`; "No extensions".

Tests: the row line per state, the switches' asks, the project tab's words (helpers in Node, static markup).

## Wave 2: integration (lead, `feature/browser-extensions`), done

1. A–F merged; `pnpm check`, `pnpm build`, `pnpm smoke` pass. The integration notes are in the code: the runtime tells
   `installer.loaded`, awaits `setUpStore`, loads once (Reload: `again`); the store page's "Remove from Chrome"
   removes the record too; an off extension shows its manifest icon; Options opens through `host.openTab` with no
   browser; progress carries `identity`/`browserId` and a held store consent reaches a window later (`consents`); the
   puzzle folds into ⋯ below 480 px; 5g uses `ExtensionCallout` and the extension's icon.
2. `pnpm try` checks in `scripts/try-examples/` (fake agents proven first): `browser-extensions-walls.cjs` (Fake Vault
   through the contract as Load unpacked, the walls' rows), `browser-extensions-flows.cjs` (Dark Reader from a pasted
   link: consent, pinned, popup, works; Fake Vault from its folder; switches and asks; Options; narrow toolbar;
   Remove; the project page; Private; the store page's Add and Remove in an identity browser; a relaunch), and
   `browser-extensions-asks.cjs` (5f added for me only, 5g allowed, 5f declined, the hand-off's Take back and Give
   back). The flows and asks checks use the real store (network).
3. `scripts/try-examples/browser-extensions-matrix.sh`: 37/37 rows with "Agents can use it" off and on (the walls'
   preload runs before the library's).

Left, not done in wave 2:
- A packaged build (`pnpm dist:mac`): the preloads and the two libraries' own preloads loading from the asar.
- An update asking for more permissions (`RENSHI_EXTENSION_STORE` and `fake-store.cjs`) in the built app: unit-tested
  only.

**Needs Anouar's real 1Password account** (never automated, never in CI): 1Password added from the store, signed in
in its popup (3a), locked/unlocked (3b, 3c), the inline menu filling GitHub (3d), Save in 1Password (3e), the hand-off
(5c–5e) on a real login, the popup's size and place on macOS, and the namespace workaround still needed.

## Review

A review pass over the merged branch (`/code-review` at high), then the security review of the walls and the CRX
checks (`/security-review`), against the decisions above: nothing the agent calls can set `agents`, pin, add or
remove; no extension page or frame reachable through the bridge; no `webRequest` handler on identity partitions; no
extension id or URL in telemetry. Then Anouar tries it with 1Password before the PR.

Security review of the walls, fixed: an extension's page in a sub-frame (its own page's, or an inline menu in a web
page) ran without the walls' preload (Electron runs session preloads in sub-frames only with
`nodeIntegrationInSubFrames`): identity tabs and what they open now set it, and an extension sub-frame anywhere else
(a library popup) is refused. The agent's screenshots fail closed (no capture when the marks could not be put in),
and its snapshots wait for a fresh pass of the DOM wall. What stays unwalled is in the folder's CLAUDE.md; in more
detail: `scripting.registerContentScripts` registers package files only, as the manifest's content scripts;
`BroadcastChannel` and the worker's `clients` join an extension's own frames and its worker; `chrome.windows.*` names
no tab, and Renshi's window is kept from it by `guardAppWindow` (`runtime.ts`). Checks in the built app, beside the
matrix: `browser-extensions-flows.cjs` and `browser-extensions-asks.cjs` in `scripts/try-examples/`.

## Risks kept in view

The library's private API (pinned 4.10.0; `library-shape.test.ts`); Chromium updates breaking the namespace or popup
workarounds; the 700 ms DOM scan's cost on heavy pages (measure; a mutation-driven trigger if needed); extensions
whose UI is not a `chrome-extension://` resource (drawn by script alone: the `messages` wall still cuts them off from
their background, but their drawing may show: listed); Google's update service changing; MV3 service workers stopping
while walled (a restart asks its ids again); Windows and Linux untried (DUC-1494).
