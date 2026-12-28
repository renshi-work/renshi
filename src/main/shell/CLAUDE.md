# Shell

The app around the sessions: the menu (`menu.ts`: every shortcut of `src/shared/core/shortcuts.ts` as an accelerator,
`updateMenu`), the data folder's name and the moves from earlier names (`app-identity.ts`), the keychain (`secrets.ts`: `secretStore`, its files written
atomically with mode 0o600 on every save, an unreadable one kept aside) sounds
(`sound.ts`) and ⌘←/→ in a page or an app's view (`chat-arrows.ts`). The window itself is created in `src/main/index.ts`, the composition root.

- Window: macOS `hiddenInset`; Windows/Linux a hidden title bar with
  `titleBarOverlay` (OS window controls on the right, colours `WINDOW_FOREGROUND` in `index.ts`, restyled on theme change)
  and a hidden menu bar (the menu stays set so accelerators work; off mac the File menu ends with Settings… / Exit and there
  is no Window menu); a title bar reaching the window's right edge (the session bar, a screen's header) ends with `TitleBarSpacer`. Single instance on
  Windows/Linux, `setAppUserModelId` on Windows.
- Editor keys: a shortcut with an `editorKey` (⌘B Toggle Sidebar `bold`, ⌘J Toggle Terminal `ask`) is an item of its
  own. While the editor focused in an app page claims its key (op `editorKeys`, `SessionManager.setEditorKeys`,
  `MenuState.editorKeys`), that item is hidden and disabled with `acceleratorWorksWhenHidden: false`: the key reaches the
  page. A command that still arrives is sent down to it (`appEditorKey`, `src/features/apps/renderer/host/editor-keys.ts`). Only
  the frame that is `document.activeElement` claims, checked again when the key comes and on the window's `focus`.
- A second launch on Windows/Linux exits in `app-identity.ts`, right after the legacy moves (`single-instance.ts`
  `openLaunch`: Chromium's lock lives in the data folder a move replaces, so it is taken after): no telemetry, store
  or window, and `index.ts` stops at `ready` (`primaryInstance`); the running one comes forward.
- The window's CSP is the `<meta>` in `src/renderer/index.html`: `script-src 'self'` in production (no `blob:`, no
  `'unsafe-inline'`: only Renshi's own scripts run in the window, app pages run in their frames), `frame-src
  renshi-artifact: renshi-app: renshi-result:`; images and media also from the legacy `vqa-artifact:`, still served. `pnpm dev` adds `'unsafe-inline'` for React Refresh (`window-csp.ts` `devWindowHtml`, a
  Vite html transform in `electron.vite.config.ts`).
- The window's sandboxed frames: Electron has one slot each for the privileged schemes, the permission handlers and the
  frame navigation guard, all filled by `frame-slots.ts`. A feature hands `index.ts` a `FrameKind` (its scheme, which
  hosts are frames, what they may be granted, whether they move within their origin): that and the window's CSP
  `frame-src` are all a new kind needs.
- The rules between kinds (`frame-kinds.ts`, plain Node): only Renshi's document loads a kind's page, which then reaches
  no other origin and no other frame; an address on a kind's scheme that the kind does not know loads nowhere and is
  granted nothing. Frames of no kind (artifacts) keep Electron's own answers, unless they are inside a kind's page.
- A frame a kind's page makes is granted nothing, whatever its kind is granted. Electron names only its address
  (`about:blank`), so `permissionAllowed` looks for that address in the window's frames: one of them inside a kind's page
  refuses it, an artifact's own with the same address included; a frame already gone is refused while a kind's page is
  open. Such a frame loads a web page only if its kind says so (`framesSites`, https only).
- Launch switches (`launch-switches.ts`): a packaged build removes `--remote-debugging-*` and switches that weaken
  its pages and requests (`--disable-web-security`, proxies, `--ignore-certificate-errors`; `--no-sandbox` but on
  Linux, where the AppImage's launcher passes it) before `ready`, and its inspect fuse is off (`electronFuses` in
  `electron-builder.yml`, RunAsNode kept on); unpackaged ones keep theirs for `pnpm smoke`.
- The window's page load (`window-load.ts` `loadWindowPage`) never stops startup: ignored when the window is gone,
  retried once, then logged and reported without its path (`loadErrorCode`: the Chromium code only). A reload of it
  (`onWindowReload`) runs no React cleanup: `SessionManager.windowReloaded` clears what main kept of the old interface.
- Closing the window, quitting and restarting (an update, Send feedback's relaunch) wait for unsaved files: `leaving.ts`.
  The page says whether it has any (`system.setUnsaved`) and answers the question (`leaving`, `leavingHeard`,
  `leavingAnswer`); `guardClose` holds the window's `close` meanwhile. A page that does not say it heard within 3 s is
  stuck: the OS's dialog offers Wait or Close anyway. One that crashed is not waited for. Anything new that quits asks
  `mayQuit` first.
- The window kept for routines (`kept-window.ts`): while one has a run to come, `guardClose` hides the window, nothing
  asked (macOS always, else `Settings.keepRunning`); `showWindow` in `index.ts` is the way back for every caller (Dock,
  second launch, banners, `tray.ts` on Windows and Linux). A quit, an update (`before-quit-for-update`) or a shutdown
  sets `quitting` first and is never held: anything new that quits must too.
- Open at login (`login-item.ts`, packaged builds only): Electron's login item on macOS and Windows, an autostart file on
  Linux. A launch with `AT_LOGIN`, or that macOS says was at login, makes the window without showing it.
- Secrets on Linux need a desktop keyring (`safeStorage` `basic_text` is refused).
- Data folder: Electron names it after the app. `app-identity.ts` (imported first in `index.ts`) runs
  `runLegacyMoves` (`legacy-folders.ts`): the latest earlier folder holding app data (`vQA/`, else `Our Conductor/`)
  moves to `Renshi/` while that holds none (Electron makes it empty before our code runs), `Local State` with it; the
  identities' partitions take the new name (`persist:renshi-identity-<id>`; chats' saved partitions keep theirs); and
  `~/vqa/apps` moves to `~/renshi/apps`. On a data folder given with --user-data-dir (`pnpm smoke`) nothing outside it
  moves (`mayMoveOutsideDataFolder`, also read by the sessions' files folder move). Keychain secrets (safeStorage is
  keyed by app name) do not follow: the vQA import recovers them.
- Screen Recording (`screen-recording.ts`): macOS's leave for Send feedback's recording of the window (asked once,
  its System Settings pane); given elsewhere. The microphone's for dictation the same way (`microphone.ts`,
  `src/features/dictation/CLAUDE.md`).
- While the earlier app still has its data folder open (`dataFolderInUse`: Chromium's lock, or a process started on
  that folder; on Windows also a rename refused on its locked files) nothing moves and `index.ts` stops at `ready`
  with "Quit vQA first" (`quitIfLegacyAppOpen`), before the window or any data. The apps folder stays at `~/vqa/apps`
  when `~/renshi` is a git repository (`userAppsDir` then reads it there). A session's files folder that cannot move
  (a link, files committed in it, a failed rename) stays its files folder (`SessionMeta.legacyFiles`,
  `src/main/sessions/legacy-files-folder.ts`).
- The old names those moves read are in `src/shared/core/legacy-names.ts`, spelled in pieces so a bulk rename cannot
  reach them; saved text is renamed on load (`renameLegacyText`, `src/main/settings/load.ts`), localStorage keys by
  `src/renderer/src/lib/storage-rename.ts`.
