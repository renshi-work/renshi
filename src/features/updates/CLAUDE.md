# Updates

The app's own updates, from the GitHub releases named in electron-builder.yml (`publish`): checked 10 s after launch
and every 4 h, a new version downloads in the background, then a toast offers it. Update = quit, install, relaunch; an
update left waiting (the toast dismissed) installs on the next quit anyway. Packaged builds only; on Linux only the
AppImage (a .deb is updated by installing the next .deb, so it reports `unavailable: 'package'`).

## Seams

- `shared/`: `UpdateState` (`status` idle / checking / downloading / ready / latest / error / unavailable, `version`
  while it downloads and once ready) and the IPC contract `updatesContract` (`window.api.updates`, listed in
  `CONTRACTS`): calls `get`, `check`, `install` (all `invoke`), event `changed: { update }` on every change of state.
- `main/createUpdater(host)`: the state machine. `UpdaterHost` gives the running version, `availability`
  (`updateAvailability({ packaged, linux, appImage })`: `yes`, `dev` or `package`), the release feed (`source()`, only
  asked when it can update), `changed` (main/index.ts emits the contract's `changed`), `track` and `flush` (telemetry
  and traces sent before quitting to install) and the timers. The feed is an `UpdateSource` (`start(events)`, `check`,
  `quitAndInstall`): `electronUpdateSource` is electron-updater's `autoUpdater` (autoDownload, autoInstallOnAppQuit),
  the tests use a fake, so they run in plain Node.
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
  and traces before `quitAndInstall`.

## Still outside this folder

Releases and packaging (`electron-builder.yml`, `.github/workflows/release.yml`) are in the root `CLAUDE.md`
("Release, updates and telemetry").
