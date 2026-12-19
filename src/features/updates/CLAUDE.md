# Updates

The app's own updates, from the GitHub releases named in electron-builder.yml (`publish`): checked 10 s after launch
and every 4 h, a new version downloads in the background, then a toast offers it. Update = quit, install, relaunch; an
update left waiting (the toast dismissed) installs on the next quit anyway. Packaged builds only; on Linux the AppImage
and the .deb (another install reports `unavailable: 'package'`). On macOS, for now, none either (`package`): the
Developer ID secrets release.yml signs with are not set, so the build is ad-hoc signed and Squirrel.Mac will not
install it (Update spun forever); setting them is the fix. A .deb needs the user's password, so it never installs on
quit: Update asks for it (pkexec), installs while the app runs, then relaunches.

## Seams

- `shared/`: `UpdateState` (`status` idle / checking / downloading / ready / latest / error / unavailable, `version`
  while it downloads and once ready) and the IPC contract `updatesContract` (`window.api.updates`, listed in
  `CONTRACTS`): calls `get`, `check`, `install` (all `invoke`), event `changed: { update }` on every change of state.
- `main/createUpdater(host)`: the state machine. `UpdaterHost` gives the running version, `availability`
  (`updateAvailability({ packaged, mac, linux, appImage, deb })`: `yes`, `password`, `dev` or `package`), the release feed (`source()`, only
  asked when it can update), `changed` (main/index.ts emits the contract's `changed`), `track` and `flush` (telemetry
  sent before quitting to install) and the timers. The feed is an `UpdateSource` (`start(events)`, `check`,
  `quitAndInstall`, and `installFirst` for a .deb): `electronUpdateSource` is electron-updater's `autoUpdater`
  (autoDownload, autoInstallOnAppQuit), the tests use a fake, so they run in plain Node.
- `main/deb.ts`: `installedFromDeb` (electron-builder's `package-type` file) and `installDeb`, used instead of
  electron-updater's own install: that one freezes the app while the password dialog is open, and after a Cancel asks
  again for an `apt-get install -f` whose success it takes for the update's.
- `main/updatesHandlers(updater)`: main's side of the contract, registered by `main/index.ts` with
  `contracts.implement`; `updater.start()` runs once the app is ready.
- `renderer/`: `UpdateToast` (bottom-left, sized to the sidebar; mounted by `App`), `updatesSettingRow` (Settings →
  General's last row, `UpdatesSetting`: the running version, the state, "Check for updates" or "Update and restart",
  a `SettingRowEntry` of the settings registry, id `updates`), and `useUpdateState` (a `createStore` store: `get` on
  first use, then the `changed` events; an event heard first wins over that first answer).

## Rules the code keeps

- A check while an update downloads or is ready does nothing, and a failed background check (offline, rate limit)
  never replaces a ready update with an error.
- `install` does nothing until an update is `ready`, nor while the user stays for unsaved files (`mayQuit`, asked before
  anything installs: false then); it tracks `update_installed` (`from`, `to`) and flushes telemetry
  before `quitAndInstall`.
- A password dialog closed is not an error: `install` resolves false and the update stays `ready`. A failed install
  rejects, shown as a toast (`useInstallUpdate`). One install at a time, as the app stays usable meanwhile.

## Still outside this folder

Releases and packaging (`electron-builder.yml`, `.github/workflows/release.yml`) are in the root `CLAUDE.md`
("Release, updates and telemetry").
