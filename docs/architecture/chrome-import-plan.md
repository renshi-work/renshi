# Import from Chrome

Bring a Chromium browser's profile into a browser identity: its sign-ins (cookies) site by site, its bookmarks, its
history and its extensions as a whole. Once, and again later ("Bring over again"). Sync is not part of this build
(it needs a companion Chrome extension; see Later).

Design: the Fable canvas https://claude.ai/artifact/2hVUx1WgyKkSva1e4Hh3ju (37 boards; board ids below, "3b" etc.).
Sources of the canvas: `~/renshi/design-sources/chrome-import/` (`ci.py` blocks, `gen.py` boards, `out/shots/*.png`).

## Decisions

Decided by the brief (canvas row 7, left):

1. One button, three places: Settings → Browser beside New identity (1a), the identity page's Chrome row (1b), the last
   row of New identity… in a session (1d). Several Chromium browsers installed: "Import from a browser…", profiles
   grouped by browser (1e, 2b). None installed: no button, no Chrome row (1f).
2. Steps are skipped when there is nothing to ask: one profile and no other browser skips the profiles step (2);
   opened from an identity's page, no Into row (3d).
3. Sign-ins site by site, only sites in the profile's history offered, by last visit, with a search and All / None
   (3, 3f); sites with a cookie and no visit behind "Show more", unticked (3g). Bookmarks, history, extensions: one
   tick each.
4. Google is left out and said: greyed at the end of the list (DBSC binds its sign-ins to the browser).
5. Windows: the Sign-ins row is unavailable with why and the way around it; the rest imports (3e, 4b). Chrome 127+
   encrypts cookies app-bound (v20): no third party can read them.
6. The import runs on the identity page: the dialog closes, the Chrome row shows progress with Cancel; extensions use
   their own adding rows (4). The page stays usable.
7. What couldn't come over is counted, not hidden: partitioned cookies (named), Google, a denied Keychain, an
   extension not on the store, a damaged file: each its own line with the next step (4a–4e).
8. The identity reaches a project only through Projects, except 1d below. A new identity from Settings is given to
   none; the dialog says so. Into one that projects have, it warns (3c, 6b).
9. Bring over again is the update path: the same dialog, fixed to the profile and identity, new sites ticked, the rest
   unticked (ticking one replaces its sign-in); nothing is removed (6b).

Proposed on the canvas and built as drawn (the user said "implement" after seeing them):

1. Into: New identity with a Name field filled in from the profile's name, or An identity that exists from a list
   (3, 3b). Renamed later on its page as any identity.
2. All offered sites (those in the history) are ticked by default.
3. The Chrome row sits after Projects on the identity page.
4. From a session's New identity… → Import from Chrome…, the new identity is given to that project (as a name typed
   there is). From Settings, to none.
5. Extensions come as a set (removed afterwards on the identity's page).
6. Bring over again never removes: bookmarks, pages, extensions are only added; a sign-in already here is replaced
   only when ticked.
7. Several browsers: one button, one dialog.
8. The row is named "Chrome" even for Brave or Edge; its text then says From Brave, with Brave's mark.
9. Later: the companion extension (live sync, Windows' only route to sign-ins).

## What is read, per OS

User data folders (`read/browsers.ts`): macOS `~/Library/Application Support/<Google/Chrome | BraveSoftware/Brave-Browser
| Microsoft Edge | Arc/User Data | Dia/User Data | Vivaldi | net.imput.helium | Chromium>`; Linux `~/.config/<google-chrome
| BraveSoftware/Brave-Browser | microsoft-edge | vivaldi | net.imput.helium | chromium>`; Windows
`%LOCALAPPDATA%\<Google\Chrome | BraveSoftware\Brave-Browser | Microsoft\Edge | Vivaldi | Chromium>\User Data`. OS
differences go through `src/main/platform/` (no `process.platform` in main code). `RENSHI_CHROME_ROOT` (not packaged):
one fake user data folder for tests and try checks, read as Chrome.

- Profiles: `Local State` → `profile.info_cache` (name, `user_name` = email, `active_time`, avatar colour), each
  profile's counts without secrets.
- Cookies: `<profile>/Cookies` (or `Network/Cookies`), SQLite, copied with its `-wal` / `-journal` to a temporary folder
  first (Chrome holds it), read with `node:sqlite` (Electron 45's Node has it). Values: `v10` = AES-128-CBC, key =
  PBKDF2-SHA1(password, "saltysalt", 1003 iterations on macOS, 1 on Linux, 16 bytes), IV 16 spaces; from cookie DB
  meta `version` ≥ 24 the plaintext starts with SHA-256(host_key), dropped. Password: macOS Keychain, service
  "<Browser> Safe Storage", read in Renshi's process with the Security framework through koffi
  (`SecKeychainFindGenericPassword`, `read/keychain.ts`; never `/usr/bin/security`, which "Always Allow" would let any
  process run for the key; the system's dialog names Renshi; `errSecUserCanceled` / `errSecAuthFailed` = denied,
  `errSecItemNotFound` = the next name), Linux `v10` = "peanuts", `v11` = libsecret (`secret-tool lookup application chrome`,
  else KWallet: unavailable), Windows: unavailable. Partitioned cookies (`top_frame_site_key` ≠ '') are skipped and
  their hosts named. Expiry: Chrome's µs since 1601 → seconds since 1970. `samesite` −1/0/1/2 → unspecified /
  no_restriction / lax / strict. Set with `session.fromPartition(identityPartition(id)).cookies.set`, url from
  `secure` + host + path.
- Bookmarks: `<profile>/Bookmarks` JSON, every url node, its folders kept as words; flattened into
  `BrowserIdentity.bookmarks` (deduplicated by address, `checkBookmarkUrl`), folders as the description ("Work ›
  Clients"). No folders in Renshi's bookmarks.
- History: `<profile>/History` SQLite (`visits` ⋈ `urls`), last 90 days, http(s) only, credentials dropped
  (`historyUrl`), into the identity's history as visits with `imported: browser` and no project: shown in every
  project of the identity. Chrome's `visit_time` is µs since 1601.
- Extensions: `<profile>/Preferences` and `Secure Preferences` → `extensions.settings`; from the store =
  `from_webstore` or `location` 1 with a store update URL; component and default ones (`location` 5, 10) left out;
  names from the manifest (`__MSG_` resolved from `_locales`). Added with the installer (`prepare({ store id })` then
  `install(token, { asked: false })`: `asked` is an agent's request; hidden from agents as any added): the import
  dialog's tick is the consent, no card per extension; each one shows its own adding row.

## Parts

- `src/features/browsers/shared/chrome-import.ts`: types, the `chromeImport` contract, `isGoogleHost`.
  `BrowserIdentity.fromChrome` (`ChromeImportRecord`), written by `identity.imported` (main only,
  `MAIN_ONLY_EXTENSION_ACTIONS`); `HistoryVisit.imported`.
- `src/features/browsers/main/chrome-import/`: `types.ts` (the seams), `read/` (`ChromeReader`: browsers, profiles,
  contents, cookie key, cookies, bookmarks, visits, extensions; plain Node, tests on fixture profiles made by a test
  helper with `node:sqlite`), `index.ts` (`ChromeImports`: start, cancel, retry, progress; one import per identity at
  a time; parts in order signIns → bookmarks → history → extensions; the record saved as it ends), `handlers.ts` (the
  contract), `electron.ts` (the cookies seam), its `CLAUDE.md`.
- History store: `importVisits(key, visits)` appends in one write; imported visits count as `here` in every project.
- Renderer (`src/features/browsers/renderer/chrome-import/`): the profiles dialog (2, 2a–2d), the import dialog
  (3, 3a–3i, 6b), the identity page's Chrome row (1b, 4, 4a–4e, 5, 6a, 6c, 6d), the Settings → Browser button (1a, 1e,
  1f, 4f), the New identity… row (1d), a `client.ts` entry.
- Telemetry: `chrome_import_started` / `chrome_import_ended` with counts and flags only (which parts, how many sites,
  bookmarks, pages, extensions, what was missed by kind), never a host, name, path or email.

## Rules a change keeps

- Nothing is written to the browser's folder; its files are copied before being read, the copies deleted after.
- No secret crosses to the renderer: the dialog gets hosts, counts and names, never a cookie value.
- Google's cookies are never read, even when ticked by a crafted request.
- An import gives an identity to no project, except a new one from a session's New identity… (decision 4).
- The agent can't start, see or change an import: `fromChrome` is internal, the contract is the window's.
- The history imported never reaches the agent, settings.json or the network (as any history).

## Waves

0. Lead: this plan, the shared types and contract, `identity.imported`, `HistoryVisit.imported`, the seams' types.
1. In parallel, each in its own worktree on `feature/chrome-import`:
   A. `main/chrome-import/read/` (the reader, fixtures, tests).
   B. `main/chrome-import/index.ts`, `handlers.ts`, `electron.ts`, wiring in `src/main/index.ts` /
      `src/main/sessions/manager.ts`, `importVisits`, bookmarks merge, extension adding, record, telemetry (on a fake
      `ChromeReader`).
   C. The renderer: every board's state on the contract (on fake data in tests).
2. Lead: merge, `pnpm check`, try the built app on a fixture profile (`RENSHI_CHROME_ROOT`) and on this Mac's real
   Chrome, review (correctness + security), fixes, CLAUDE.md files, PR to `rc`.

## Later

- The companion Chrome extension (`chrome.cookies` + `onChanged` + native messaging): live sync, and Windows' only way.
- Electron's `enableCookieEncryption` fuse: identity cookies are stored unencrypted on disk today; imported ones too.
  Turning it on touches every existing identity's cookies: its own change, checked in a packaged build.
