# Import from Chrome (main)

A Chromium browser's profile brought into a browser identity: sign-ins site by site, bookmarks, history, extensions.
Plan, decisions and board ids: `docs/architecture/chrome-import-plan.md`. Types and the `chromeImport` contract:
`../../shared/chrome-import.ts`.

## Parts

- `types.ts`: the seams. `ChromeReader` reads a browser's files (`read/`, plain Node, its own tests on fixture profiles).
- `index.ts`: `ChromeImports`, one for the app's life (made in `src/main/index.ts`), on a `ChromeImportHost`: the
  reader, settings and `apply`, the identity's cookies, the history store's `importVisits`, `forget` (a deleted
  identity's partition and history cleared again), the extension installer, `progress`, `track`, `windows`. Tested
  in Node on a fake reader and host (`index.test.ts`).
- `handlers.ts`: the contract, each call to `ChromeImports`. `electron.ts`: `identityCookies`, the only Electron here
  (set on the identity's partition; Bring over again removes the site's own cookies first, `isSiteCookie`: its host's
  and its `www.` host's, never a subdomain's).
- macOS's Keychain: `read/keychain.ts` (`readKeychain`, the reader's `keychain` seam; tests give a fake) reads the
  "<Browser> Safe Storage" item in Renshi's process with the Security framework through koffi (`koffi` imported on
  first use, only on macOS; packed and unpacked as dictation's). The dialog names Renshi and "Always Allow" trusts
  Renshi's signature, never `/usr/bin/security` (which any process, an agent's shell included, could then run for the
  key): no program is run on macOS. Residual: the `runAsNode` fuse is on, so a process can run Renshi's binary as Node
  under Renshi's identity, the same exposure as Renshi's own Keychain items.
- `RENSHI_CHROME_ROOT` (never packaged): one fake user data folder read as Chrome's, given to the reader by
  `src/main/index.ts`.

## A run

- `start` checks the request (it may be crafted: a known browser, sites as hosts, never Google's), makes a new
  identity (`identity.create`; given to `into.project` only from a session's New identity…, decision 4) or checks the
  one named, and returns its id at once. A new name an identity already has is refused, never reused. One import per
  identity at a time.
- Parts run in order, only those asked: `signIns` → `bookmarks` → `history` → `extensions`. Each fails on its own: its
  state `failed` with the error in the person's words (the reader's), the record's `missed.errors`, the rest goes on.
- Sign-ins: `cookieKey` first (macOS: the Keychain's dialog). Denied: `denied`, `missed.keychain`; Windows: `skipped`,
  `missed.windows` (on every import there). Cookies are set per ticked host; a host the record already has is
  replaced, its cookies removed just before its new ones are set (a cancel between sites leaves each whole). Google's
  are dropped again here (`isGoogleHost`); partitioned hosts named. Not decrypted or refused by Electron:
  `missed.unreadable`, the cookies and the sites none of whose came.
- Bookmarks: `bookmark.import` (merged, never removed; folders worded "Work › Clients" by `folderWords`). History: 90
  days into the identity's history, `imported: browser`, no project. Extensions: each store one not on the identity
  through the installer (`prepare` then `install(token, { asked: false })`: no card, the dialog's tick was the consent;
  `asked` is an agent's request; hidden from agents; each with its adding row); one not from the store is named; one
  that fails fails the part after the others are tried.
- `cancel` stops between items (sites, bookmarks, extensions): what came over stays, the parts not done are
  `missed.cancelled`. An identity deleted midway stops the run before the next cookie, records nothing, leaves
  `progress()`, and `forget` clears its partition and history once more (what was written as it was deleted).
- As it ends: `identity.imported` with the record (`previousAt` the old `at`, `sites` the union, this import's counts).
  `retry` runs one failed, denied or cancelled part again within the same import (same `previousAt`, counts added);
  after a relaunch it is refused: import again.
- Progress: a part's state goes out at once, items at most every `PROGRESS_MS`.

## Rules a change keeps

- No secret reaches the window or telemetry: `contents` gives hosts, counts and names. `chrome_import_started` /
  `chrome_import_ended` carry counts and flags, never a host, name, path or email.
- Nothing is written to the browser's folder (the reader's rule).
