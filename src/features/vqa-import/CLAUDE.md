# vQA import

The first launch after the rename (vQA → Renshi, DUC-1474): the keys vQA saved that Renshi cannot read, bringing them
over from vQA's keychain item on macOS, and the old vQA app still installed. One-time migration code: it may say vQA.

## Behaviour

- Keys: the data folder moves with the rename, but safeStorage's key is the app's (macOS keychain item "vQA Safe
  Storage" / account "vQA Key"; Linux's keyring entry), so Renshi cannot decrypt the saved keys. Windows keeps them
  (DPAPI, key in the data folder). A key that cannot be decrypted is `unreadable` (core `secretStore`; nothing while
  the keychain is not available), counted without touching vQA's item, and only while it applies (`inUse`: a secret
  of the agent's connection in use, agents' `secretInUse`; a key the app's manifest names now, apps' `appKeyInUse`).
  One that no longer applies is left as it is, never deleted, and counts again if it applies again.
- `RenshiWelcome`: a full-window screen under the splash, before the app, shown on one launch only
  (`renshi-first-launch.json` in the data folder, written when `firstLaunch` first answers, nothing to do included;
  later launches answer at once, without asking the keychain).
  Never when there is nothing to do, outside the default data folder (`pnpm smoke`'s) or while the app is still named vQA.
- States (`steps.ts`): macOS "Your Claude Code API key is saved in vQA. Copy it to Renshi…" ("Your API keys for A, B and C…" for more; Copy to Renshi / Skip) → the macOS prompt (spinner; Skip again
  after 10 s, the keys still come over if allowed later) → every key
  (straight on to the old app under "N keys copied", else Continue), some ("2 of 3 keys copied", Enter it
  in Settings / Continue) or none (Try again / Enter them in Settings). No bring-over (Linux, no keychain item): "N keys
  to enter again". The old app ("The old vQA app is still installed", Remove / Keep) comes last; Settings opens after
  it on the first key left (`settingsPlace`). No close button; Escape does nothing.
- Bring over (`createVqaImport` `bringOver`): only on the user's click, and only on macOS with vQA's item there and a
  key to bring; `security find-generic-password -w` (core `keychainPassword`; macOS asks, 2 minutes at most), then each value decrypted as Chromium's OSCrypt on macOS (`oscrypt.ts`) and saved
  again through the store with Renshi's safeStorage. vQA's keychain item is left as it is. Never logs a key.
- Remove: macOS moves `vQA.app` (/Applications, ~/Applications, only when its Info.plist names vQA's id
  `io.vikingqa.vqa`) to the Trash; Windows starts vQA's per-user NSIS uninstaller (`Uninstall vQA.exe` in
  `%LOCALAPPDATA%\Programs\vQA`) silently without waiting for it. Never a folder holding the running app; a failure
  closes the screen all the same (`old-app.ts`).
- Settings: an unreadable agent key counts as missing (agents' `savedSecrets`), its status says "Enter the API key
  again" (an optional one too: `connectionProblem`), its field shows `EnterAgainBadge` and Settings → Agents a warning mark (`AgentKeysToEnterMark`); an app's page
  says "Enter the key again" with a warning mark in the sidebar. On macOS, while vQA's item is there, both offer
  `BringOverFromVqa`.
- The update toast waits until the screen is gone; the setup gate and the palette too.

## Seams

- `shared/`: `FirstLaunch`, `BringOverResult`, `UnreadableKeys`, the lines (`keysCount`, `leftLine`, `bringOverLine`) and the contract
  `vqaImportContract` (`window.api.vqaImport`: `firstLaunch`, `bringOver`, `removeOldApp`, `finish`, `unreadable`;
  event `changed`).
- `main/`: `createVqaImport(VqaImportHost)` (tested in Node with fake stores and keychain), `vqaImportHost` (the real
  computer: Electron's paths and Trash, core platform's keychain), `vqaImportHandlers`. Main's `index.ts` passes the
  two keychain stores.
- `renderer/`: `RenshiWelcome`, the stores (`useFirstLaunchPhase`, `useUnreadableKeys`), `BringOverFromVqa`,
  `EnterAgainBadge`, `useEnterAgain`, `AgentKeysToEnterMark`. It imports no other feature's renderer (agents and apps
  import it).

## Trying it

`RENSHI_FIRST_LAUNCH_DEMO=<scenario> pnpm dev` (unpackaged only): `mac`, `mac-partial`, `mac-denied`,
`mac-no-old-app`, `windows`, `linux` show the screen with pretend keys, keychain and old app (`demo.ts`; nothing is
written); `settings` keeps the real keys and pretends vQA's item is there (its Copy from vQA reads as refused).
