# Browsers

The session's browsers: Private and identity browsers shown as tabs of the workspace, their pages (browser tabs), the
agent driving one through Playwright MCP, browser identities (named sign-ins kept on this computer), bookmarks and the
history. Words (session browser, Private browser, browser identity, driver): `GLOSSARY.md`.

## Where things are

Each folder's CLAUDE.md holds its rules: read it before changing the code there.

- `shared/`: the types (`SessionBrowser`, `BrowserState`, `BrowserIdentity`, `Bookmark`, `HistoryVisit`,
  `BrowserSettings` = the part of Settings the browsers read), names and partitions (`shared/browsers.ts`), identity
  page settings (`shared/identity-settings.ts`), the settings.json migration from Allow / Ask / Never
  (`shared/identity-migration.ts`, run by `src/main/settings/load.ts`) and the contract `browsersContract`
  (`window.api.browsers`).
  `BrowserKind` and `ViewportPreset` live in `src/shared/core/browsers.ts` so captures need not reach here.
- `main/`: a session's browsers, a chat's side of them, the window's browsers, tabs, the Playwright bridge, the agent
  in the page and its browser tools (`main/CLAUDE.md`); `main/identities/` (identities and bookmarks),
  `main/history/` (the history store) and `main/extensions/` (identities' Chrome extensions), each with its own CLAUDE.md.
- `renderer/`: the workspace's browsers (`useWorkspaceBrowsers`; their pills are core's `WorkspacePills`),
  `BrowserPanel` (pages, toolbar, find, address bar, history view, bookmarks bar, new tab), Settings → Browser and the
  project page's Browser tab (`renderer/CLAUDE.md`; extensions: `renderer/extensions/CLAUDE.md`).

## Seams

- `main/` works on hosts the app gives: `SessionBrowsersHost` (per session, built in `src/main/sessions/session.ts`),
  `ChatBrowsersHost` (per chat), `WorkspaceBrowserHost` (HTTP credentials, downloads, native views, state out, the page
  menu's actions), `WindowBrowsersHost` (the session manager), and the deps of `browsersHandlers` given in
  `src/main/index.ts`. `main/electron.ts` holds partition clearing, spellcheck and menus, so the slice, the window and
  the handlers are tested in Node on fakes.
- The contract's calls and events were once the `browser:*`, `history:*` and `identities:*` channels and the `browser`,
  `browser-comment` and `history` events.
- The renderer side is generic over the chat type (`BrowserChat`, `StripChat`): it never imports the session types,
  which reach every feature.
- `registerBrowserTools` is gated by `TOOL_GROUPS` in `src/main/tools/mcp.ts`: every chat with a profile gets them
  (not "No profile"), and only such a chat can drive a browser.

## Rules a change keeps

- Partitions: Private = `renshi-private-<id>`, memory only, gone on close and at the next launch; identity =
  `persist:renshi-identity-<id>`, shared by every browser on it in every session (signing in is saving; nothing converts
  a Private browser into one); legacy = a chat's own partition from before session browsers.
- A draft session (the new session page, `docs/adr/0009-a-session-is-created-at-its-first-message.md`) owns browsers:
  New browser and a site view open there before the first message, keep their ids when it makes the session, and
  close as a deleted session's when the draft is dropped (`SessionBrowsers.discard`). No agent is given one.
- One driver per browser: two chats never drive one, and a browser is not taken while its driver's agent acts in it.
- An identity is given to a project or not: given, it is in the project's New browser menu and the agent opens it
  without asking; not given, it and its browsers are invisible to the agent (the user may still hand one to a chat).
  The agent never widens its own access unasked: giving an identity, its description, its name, page settings and
  bookmarks are always asked (`src/main/tools/settings-server/access.ts`, field by field: `IDENTITY_ACCESS`,
  `PROJECT_IDENTITY_ACCESS`).
- A link of a chat opens where `Settings.linksOpenIn` says (the user's alone to change: it decides which sign-ins a link
  meets). On an identity the project lacks it works and stays invisible to the agent; no driver (`main/CLAUDE.md`).
- HTTP sign-in is the environment's, never an identity's: its matching rules are in `src/main/projects/CLAUDE.md`, the
  browser side (when a tab answers) in `main/CLAUDE.md`.
- The history never reaches the agent, settings.json or the network (`main/history/CLAUDE.md`).
- Nothing follows the active chat: switching chats never changes the browser shown. A browser an agent opens gets
  its pill and is shown, opening the workspace, unless the user hid the workspace in this session (then only the pill
  appears).
- A native view hides whatever is drawn over it: overlays and tooltips follow core's `useOverlayOpen` rule
  (`src/renderer/src/CLAUDE.md`), and every row the panel adds (pages, find, bookmarks bar, pick row) takes its own space
  above the page.
- The controls everyone knows from a browser (tabs, New tab, Back, Forward, Reload, the site-info icon) carry no
  tooltip, only an `aria-label`; Renshi's own tools (viewport, comment, screenshot, record, DevTools, Full screen) keep
  theirs.
- The session store stays at version 2: `browsers` is optional in `SessionMeta`.

## The agent's asks (boards 5c–5g)

It never widens its own access: it asks, only the user answers, never Renshi (Full access included).
- Sign-in hand-off: `ask_user_to_sign_in` returns at once (the agent ends its turn), setting `SessionBrowser.handOff`
  (a host only) on its current browser. The chat's composer shows `HandOffCard`: Take back marks it `taken`; "Give
  back and go on" (`SessionBrowsers.handOffDone`) gives the browser back with no note and sends the chat "Signed in to
  ‹site› in ‹identity›. Go on." as the user's message (`ChatBrowsers.signedIn`); × drops it. Given to another chat, or
  let go of by its chat, it ends. Telemetry: `sign_in_hand_off`.
- `request_browser_extension` (`main/extension-asks.ts`): a Chrome Web Store link or id (never a folder), on an
  identity of the project. Missing: read first (`installer.prepare`), then the 5f card; there but hidden from agents:
  the 5g card with `agentAccessWarning`. The card is `ExtensionAsk` as the `input` of one question
  (`Chat.askQuestions`), answered with `EXTENSION_ASK_ANSWERS` (`ExtensionAskBody` in core's `AskCard`). Only an
  answer installs (`agents` per answer) or turns "Agents can use it" on (`extension.set`, applied by main, only if the
  record is still the one the card showed); no answer changes nothing. The card's focus (↵) is on the refusal. Off,
  or an update waiting: only the user turns it on, the agent is told so.

## Still outside this folder

`WorkspacePanel` places the pills and the panel (`src/renderer/src/workspace/CLAUDE.md`); `OpenInBrowserContext`
(`src/renderer/src/workspace/open-in-browser.ts`) lets a `PageLink` in Captures and Downloads open a tab; the
`set_browser_identity` and `set_browser_identity_pages` settings tools (`src/main/tools/settings-server/project.ts`),
`set_bookmark` and `remove_bookmark` (`src/main/tools/settings-server/bookmarks.ts`); the "HTTP sign-in" briefing section and `sessionSignIns`; the
shortcuts and menus; the `history_opened` and `browser_opened` telemetry.
