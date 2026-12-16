import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, realpath, rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { isWebUrl } from '../../../shared/core/links'
import { fileManagerName, findOnPath, isMac, isWindows, launchDetached } from '../../../main/platform'
import { FINDER_APP_ID, type OpenInApp } from '../shared'
import { FINDER_PATH, KNOWN_APPS, KNOWN_BROWSERS, linuxBrowserName, otherCatalog, shortBrowserName, withoutTerminalAlias, type KnownApp, type OtherApp } from './catalog'
import { electronOs } from './electron'

/**
 * Which of the catalogs' apps are installed (detected once per launch: bundles, Spotlight, the PATH, install folders),
 * their icons, and opening a folder or a link with one. The OS is reached directly (execFile, the file system); what
 * Electron gives is behind ./electron.ts.
 */

/** An installed app: `path` is what runs (an app bundle on macOS, an executable elsewhere). */
type Installed = OpenInApp & { path: string; open?: (dir: string) => Promise<void> }

let installed: Promise<Installed[]> | null = null
let browsers: Promise<Installed[]> | null = null

const publicApp = ({ path: _path, open: _open, ...app }: Installed): OpenInApp => app

/** Installed apps a session folder can be opened in, the file manager first. Detected once per launch. */
export function openInApps(): Promise<OpenInApp[]> {
  return detect().then((apps) => apps.map(publicApp))
}

/**
 * Installed web browsers ("Open in ▸" on a chat link), short names, with icons. Detected once per
 * launch, apart from the "Open in" apps so those never wait on it; `warmUpBrowsers` starts it early.
 */
export function webBrowsers(): Promise<OpenInApp[]> {
  return detectBrowsers().then((list) => list.map((b) => ({ ...publicApp(b), name: shortBrowserName(b.name) })))
}

/**
 * The default web browser's short name ("Chrome"), asked of the OS each time so a change made
 * while Renshi runs shows; null when the OS does not say. Only a name: the card's "Open in ‹name›"
 * runs `shell.openExternal`, and the same browser is listed again under "Open in ▸".
 */
export async function defaultBrowserName(): Promise<string | null> {
  try {
    if (isMac || isWindows) {
      const name = (await electronOs.defaultBrowserApp()).replace(/\.(app|exe)$/i, '').trim()
      return name ? shortBrowserName(name) : null
    }
    // Linux: the handler's desktop id.
    return linuxBrowserName(electronOs.defaultBrowserDesktopId())
  } catch {
    return null
  }
}

/** Detects the browsers in the background, so the first link card lists them at once. */
export function warmUpBrowsers(): void {
  void detectBrowsers()
}

/** Opens a web link in the installed browser `appId`. */
export async function openUrlIn(url: string, appId: string): Promise<void> {
  if (!isWebUrl(url)) throw new Error('Only web links can be opened.')
  const target = (await detectBrowsers()).find((a) => a.id === appId)
  if (!target) throw new Error('That browser is not installed.')
  await launch(target, url, homedir())
}

/** Opens `path` (a folder, or a file in an editor) in the app with id `appId`. */
export async function openIn(path: string, appId: string): Promise<void> {
  if (appId === FINDER_APP_ID) {
    const error = await electronOs.openPath(path)
    if (error) throw new Error(error)
    return
  }
  const target = (await detect()).find((a) => a.id === appId)
  if (!target) throw new Error('That app is not installed.')
  const folder = (await stat(path).catch(() => null))?.isDirectory() !== false
  await launch(target, path, folder ? path : dirname(path))
}

/** Opens `arg` (a folder or a URL) with `target`: `open -a` on macOS, its own `open` or `<path> <arg>` elsewhere. */
async function launch(target: Installed, arg: string, cwd: string): Promise<void> {
  const failed = () => new Error(`Could not open ${target.name}.`)
  if (!isMac) {
    await (target.open ?? ((a: string) => launchDetached(target.path, [a], cwd)))(arg).catch(() => {
      throw failed()
    })
    return
  }
  await new Promise<void>((resolve, reject) => execFile('open', ['-a', target.path, arg], (err) => (err ? reject(failed()) : resolve())))
}

function detect() {
  installed ??= (async (): Promise<Installed[]> => {
    const finder = { id: FINDER_APP_ID, name: fileManagerName(), kind: 'files' as const }
    if (!isMac) {
      const found = isWindows ? await detectOthers(otherCatalog('windows', 'folders')) : await detectLinux()
      const explorer = isWindows ? join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe') : ''
      return [{ ...finder, path: explorer, icon: explorer ? await exeIcon(explorer) : undefined }, ...found]
    }
    return [{ ...finder, path: FINDER_PATH, icon: await appIcon(FINDER_PATH) }, ...(await detectMac(KNOWN_APPS))]
  })()
  return installed
}

function detectBrowsers() {
  browsers ??= isMac ? detectMac(KNOWN_BROWSERS) : detectOthers(otherCatalog(isWindows ? 'windows' : 'linux', 'browsers'))
  return browsers
}

async function detectMac(catalog: KnownApp[]): Promise<Installed[]> {
  const found = await Promise.all(
    catalog.map(async ({ bundles, ids, ...known }) => {
      const path = findBundle(bundles) ?? (await spotlight(ids))
      return path ? { ...known, path, icon: await appIcon(path) } : null
    })
  )
  return found.filter((a): a is NonNullable<typeof a> => a !== null)
}

function findBundle(bundles: string[]): string | null {
  const dirs = ['/Applications', '/System/Applications', join(homedir(), 'Applications')]
  for (const bundle of bundles) {
    for (const dir of dirs) {
      const path = join(dir, bundle)
      if (existsSync(path)) return path
    }
  }
  return null
}

/** First app bundle Spotlight knows with one of `ids`, outside the Trash. */
async function spotlight(ids: string[]): Promise<string | null> {
  for (const id of ids) {
    const out = await new Promise<string>((resolve) =>
      execFile('mdfind', [`kMDItemCFBundleIdentifier == '${id}'`], { timeout: 3000 }, (err, stdout) => resolve(err ? '' : stdout))
    )
    const path = out
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.endsWith('.app') && !l.includes('/.Trash/') && existsSync(l))
    if (path) return path
  }
  return null
}

const ICON_SIZE = 64
const icons = new Map<string, Promise<string | undefined>>()

/**
 * The app's icon as a PNG data URL, cached per bundle path. `app.getFileIcon` only gives a
 * generic document icon for `.app` bundles on macOS, so: QuickLook's thumbnail of the bundle
 * (the icon the Dock shows), else the bundle's `.icns` converted with `sips`, else none (the
 * renderer then draws a fallback icon).
 */
function appIcon(path: string): Promise<string | undefined> {
  let icon = icons.get(path)
  if (!icon) {
    icon = (async () => {
      // `/Applications/Safari.app` is a symlink into the system cryptex: QuickLook's thumbnail of
      // a symlink is the generic executable icon, so look at the bundle it points to.
      const bundle = await realpath(path).catch(() => path)
      return (await thumbnailIcon(bundle)) ?? (await icnsIcon(bundle))
    })()
    icons.set(path, icon)
  }
  return icon
}

async function thumbnailIcon(path: string): Promise<string | undefined> {
  try {
    return await Promise.race([
      electronOs.thumbnail(path, ICON_SIZE),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('QuickLook timed out')), 4000))
    ])
  } catch {
    return undefined
  }
}

async function icnsIcon(path: string): Promise<string | undefined> {
  const plist = join(path, 'Contents', 'Info.plist')
  for (const key of ['CFBundleIconFile', 'CFBundleIconName']) {
    const name = (await run('plutil', ['-extract', key, 'raw', '-o', '-', plist])).trim()
    if (!name) continue
    const icns = join(path, 'Contents', 'Resources', name.endsWith('.icns') ? name : `${name}.icns`)
    if (!existsSync(icns)) continue
    const out = join(tmpdir(), `renshi-icon-${process.pid}-${icons.size}-${Date.now()}.png`)
    try {
      await run('sips', ['-s', 'format', 'png', '--resampleHeightWidthMax', String(ICON_SIZE), icns, '--out', out])
      const png = await readFile(out)
      if (png.length) return `data:image/png;base64,${png.toString('base64')}`
    } catch {
      /* try the next key */
    } finally {
      await rm(out, { force: true })
    }
  }
  return undefined
}

/** Runs a command and resolves with its stdout ('' when it fails). */
function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => execFile(cmd, args, { timeout: 5000 }, (err, stdout) => resolve(err ? '' : stdout)))
}

// ---- Windows and Linux -------------------------------------------------------------

async function locate(known: OtherApp): Promise<string | undefined> {
  // Windows: the GUI executable first (its icon, no console window), then the CLI launcher.
  if (isWindows) {
    const exe = known.paths?.().find((p) => existsSync(p))
    if (exe) return exe
  }
  for (const command of known.commands ?? []) {
    const path = await findOnPath(command)
    if (path) return path
  }
  return known.paths?.().find((p) => existsSync(p))
}

async function detectOthers(catalog: OtherApp[]): Promise<Installed[]> {
  const found = await Promise.all(
    catalog.map(async (known): Promise<Installed | null> => {
      const path = await locate(known)
      if (!path) return null
      const { id, name, kind, open } = known
      return { id, name, kind, path, icon: isWindows ? await exeIcon(path) : undefined, open: open && ((dir: string) => open(path, dir)) }
    })
  )
  return found.filter((a): a is Installed => a !== null)
}

async function detectLinux(): Promise<Installed[]> {
  return withoutTerminalAlias(await detectOthers(otherCatalog('linux', 'folders')))
}

/** A Windows executable's icon as a PNG data URL (none for `.cmd` launchers, which only have a generic one). */
async function exeIcon(path: string): Promise<string | undefined> {
  if (!/\.exe$/i.test(path)) return undefined
  let icon = icons.get(path)
  if (!icon) {
    icon = electronOs.fileIcon(path).catch(() => undefined)
    icons.set(path, icon)
  }
  return icon
}
