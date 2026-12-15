# Open in

Opening the session's folder (its separate copy or the project folder) in another app: `OpenInButton` at the end of the
session bar, the palette's "Open in …" and ⌥⌘O. Also the catalog of installed web browsers that a chat link's "Open in ▸"
uses (features/links).

## Seams

- `shared/`: `OpenInApp` (id, name, kind `files` | `terminal` | `editor` | `browser`, icon as a data URL),
  `FINDER_APP_ID`, `preferredOpenInApp` (the app picked last while it is installed, else the first editor, else the file
  manager) and the IPC contract `openInContract` (`window.api.openIn`, in `CONTRACTS`, all `invoke`): `apps()`,
  `open(sessionId, appId?)` (without one, the preferred app; a picked app is remembered as `Settings.openInApp`),
  `openPath(sessionId, path, appId)` (a file or folder inside it; not remembered).
- `main/catalog.ts`: the catalogs, data and pure helpers: macOS apps and browsers by bundle name and id
  (`KNOWN_APPS`, `KNOWN_BROWSERS`); Windows and Linux by commands on the PATH, install folders and how each opens a
  folder (`WINDOWS_APPS` / `LINUX_APPS`). `linuxBrowserName` matches a desktop id, snap and flatpak ids included;
  `withoutTerminalAlias` keeps Debian's `x-terminal-emulator` only when no other terminal is found.
- `main/detect.ts`: what is installed, detected once per launch (`/Applications`, `/System/Applications`,
  `~/Applications`, then Spotlight by bundle id; elsewhere the PATH and install folders). Icons from QuickLook (64 px;
  `app.getFileIcon` only gives a generic icon for `.app` bundles), else the bundle's `.icns` via `plutil` + `sips`,
  cached per path; Windows executables' own icons. `openIn(dir, appId)`: `open -a <app> <dir>` on macOS, the file
  manager through `shell.openPath`.
- For links: `webBrowsers` (a separate cached detection only link cards wait on, warmed up 5 s after launch by
  `warmUpBrowsers`), `defaultBrowserName` (asked of the OS each time), `openUrlIn` (web links only). Core's
  `workspace-browser.ts` (the page's right-click menu) and `tools/settings-server/app.ts` use them too.
- `main/electron.ts`: the only file importing Electron (the https handler, thumbnails, file icons, `shell.openPath`).
- `main/openInHandlers`: main's side of the contract; core passes the session's folder and `Settings.openInApp`
  (read, and saved through the `preference` settings action).
- `renderer/`: `OpenInButton` (an `outline` `xs` split button: the preferred app's icon, `aria-label` "Open in ‹app›",
  opens in it; the chevron, "Open in…", lists the installed apps then "Copy path"), `useOpenInApps` (a `cachedIpc` hook), `openInClient`,
  `OpenInItems` / `useCanOpenIn` (the rows of a file's "Open in ▸" submenu, in a context menu or a dropdown: editors,
  and terminals for a folder).

## Still outside this folder

`Settings.openInApp` and its preference entry; `SHORTCUTS.openIn`, the menu item and the palette's commands
(`CommandPalette`, which reads `useOpenInApps` and `preferredOpenInApp`); `open-in` commands handled in `App.tsx`.
