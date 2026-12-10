import { readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OpenInApp } from '../shared'
import { launchDetached, LINUX_TERMINALS, openConsoleWindow } from '../../../main/platform'

/**
 * The apps "Open in" knows, per OS, and the web browsers a chat link's "Open in ▸" knows. Only the installed ones are
 * listed (detect.ts). Data and pure helpers: the OS is only read when detect.ts asks an entry for its `paths()`.
 */

/** An app of the macOS catalogs: found by bundle name in the usual folders, else by Spotlight. */
export interface KnownApp {
  id: string
  name: string
  kind: OpenInApp['kind']
  /** Bundle file names to look for in the usual folders, most likely first. */
  bundles: string[]
  /** Bundle identifiers for Spotlight, when the app lives somewhere else. */
  ids: string[]
}


export /** The apps "Open in" offers on macOS, in menu order. Only installed ones are listed. */
const KNOWN_APPS: KnownApp[] = [
  { id: 'terminal', name: 'Terminal', kind: 'terminal', bundles: ['Utilities/Terminal.app'], ids: ['com.apple.Terminal'] },
  { id: 'iterm', name: 'iTerm', kind: 'terminal', bundles: ['iTerm.app'], ids: ['com.googlecode.iterm2'] },
  { id: 'warp', name: 'Warp', kind: 'terminal', bundles: ['Warp.app'], ids: ['dev.warp.Warp-Stable'] },
  { id: 'ghostty', name: 'Ghostty', kind: 'terminal', bundles: ['Ghostty.app'], ids: ['com.mitchellh.ghostty'] },
  { id: 'cursor', name: 'Cursor', kind: 'editor', bundles: ['Cursor.app'], ids: ['com.todesktop.230313mzl4w4u92'] },
  { id: 'vscode', name: 'VS Code', kind: 'editor', bundles: ['Visual Studio Code.app'], ids: ['com.microsoft.VSCode'] },
  { id: 'windsurf', name: 'Windsurf', kind: 'editor', bundles: ['Windsurf.app'], ids: ['com.exafunction.windsurf'] },
  { id: 'zed', name: 'Zed', kind: 'editor', bundles: ['Zed.app'], ids: ['dev.zed.Zed'] },
  { id: 'antigravity', name: 'Antigravity', kind: 'editor', bundles: ['Antigravity.app'], ids: ['com.google.antigravity'] },
  { id: 'xcode', name: 'Xcode', kind: 'editor', bundles: ['Xcode.app'], ids: ['com.apple.dt.Xcode'] },
  { id: 'android-studio', name: 'Android Studio', kind: 'editor', bundles: ['Android Studio.app'], ids: ['com.google.android.studio'] },
  {
    id: 'intellij',
    name: 'IntelliJ IDEA',
    kind: 'editor',
    bundles: ['IntelliJ IDEA.app', 'IntelliJ IDEA Ultimate.app', 'IntelliJ IDEA CE.app'],
    ids: ['com.jetbrains.intellij', 'com.jetbrains.intellij.ce']
  },
  { id: 'webstorm', name: 'WebStorm', kind: 'editor', bundles: ['WebStorm.app'], ids: ['com.jetbrains.WebStorm'] },
  {
    id: 'sublime',
    name: 'Sublime Text',
    kind: 'editor',
    bundles: ['Sublime Text.app'],
    ids: ['com.sublimetext.4', 'com.sublimetext.3']
  }
]

/** Web browsers, for links in the chat ("Open in ▸"), never for folders. Menu order. */
export const KNOWN_BROWSERS: KnownApp[] = [
  { id: 'safari', name: 'Safari', kind: 'browser', bundles: ['Safari.app'], ids: ['com.apple.Safari'] },
  { id: 'chrome', name: 'Google Chrome', kind: 'browser', bundles: ['Google Chrome.app'], ids: ['com.google.Chrome'] },
  { id: 'edge', name: 'Microsoft Edge', kind: 'browser', bundles: ['Microsoft Edge.app'], ids: ['com.microsoft.edgemac'] },
  { id: 'firefox', name: 'Firefox', kind: 'browser', bundles: ['Firefox.app'], ids: ['org.mozilla.firefox'] },
  { id: 'arc', name: 'Arc', kind: 'browser', bundles: ['Arc.app'], ids: ['company.thebrowser.Browser'] },
  { id: 'brave', name: 'Brave', kind: 'browser', bundles: ['Brave Browser.app'], ids: ['com.brave.Browser'] },
  { id: 'vivaldi', name: 'Vivaldi', kind: 'browser', bundles: ['Vivaldi.app'], ids: ['com.vivaldi.Vivaldi'] },
  { id: 'opera', name: 'Opera', kind: 'browser', bundles: ['Opera.app'], ids: ['com.operasoftware.Opera'] },
  { id: 'zen', name: 'Zen', kind: 'browser', bundles: ['Zen.app', 'Zen Browser.app'], ids: ['app.zen-browser.zen'] },
  { id: 'chromium', name: 'Chromium', kind: 'browser', bundles: ['Chromium.app'], ids: ['org.chromium.Chromium'] }
]

/** Finder's bundle: always there on macOS. */
export const FINDER_PATH = '/System/Library/CoreServices/Finder.app'

// ---- Windows and Linux -------------------------------------------------------------

/** An app of the Windows and Linux catalogs: found on the PATH or at a known install location. */
export interface OtherApp {
  id: string
  name: string
  kind: OpenInApp['kind']
  /** Commands on the PATH (or in the usual install folders), most likely first. */
  commands?: string[]
  /** Executables at known install locations, tried after the commands. */
  paths?: () => string[]
  /** How it opens a folder, when not `<path> <folder>`. */
  open?: (path: string, dir: string) => Promise<void>
}

const env = (name: string, fallback: string) => process.env[name] ?? fallback
const localAppData = () => env('LOCALAPPDATA', join(homedir(), 'AppData', 'Local'))
const programFiles = () => [process.env.ProgramFiles, process.env.ProgramW6432, process.env['ProgramFiles(x86)']].filter((p): p is string => !!p)

/** `<Program Files>\JetBrains\<product>*\bin\<exe>`, newest version first. */
function jetbrains(product: string, exe: string): string[] {
  return programFiles().flatMap((root) => {
    const dir = join(root, 'JetBrains')
    try {
      return readdirSync(dir)
        .filter((name) => name.startsWith(product))
        .sort()
        .reverse()
        .map((name) => join(dir, name, 'bin', exe))
    } catch {
      return []
    }
  })
}

export const WINDOWS_APPS: OtherApp[] = [
  { id: 'windows-terminal', name: 'Windows Terminal', kind: 'terminal', commands: ['wt'], open: (path, dir) => launchDetached(path, ['-d', dir], dir) },
  {
    id: 'powershell',
    name: 'PowerShell',
    kind: 'terminal',
    commands: ['pwsh', 'powershell'],
    open: (path, dir) => openConsoleWindow(path, ['-NoLogo', '-NoExit'], dir)
  },
  {
    id: 'cursor',
    name: 'Cursor',
    kind: 'editor',
    paths: () => [join(localAppData(), 'Programs', 'cursor', 'Cursor.exe')],
    commands: ['cursor']
  },
  {
    id: 'vscode',
    name: 'VS Code',
    kind: 'editor',
    paths: () => [join(localAppData(), 'Programs', 'Microsoft VS Code', 'Code.exe'), ...programFiles().map((p) => join(p, 'Microsoft VS Code', 'Code.exe'))],
    commands: ['code']
  },
  { id: 'windsurf', name: 'Windsurf', kind: 'editor', paths: () => [join(localAppData(), 'Programs', 'Windsurf', 'Windsurf.exe')], commands: ['windsurf'] },
  { id: 'zed', name: 'Zed', kind: 'editor', paths: () => [join(localAppData(), 'Programs', 'Zed', 'Zed.exe')], commands: ['zed'] },
  {
    id: 'antigravity',
    name: 'Antigravity',
    kind: 'editor',
    paths: () => [join(localAppData(), 'Programs', 'Antigravity', 'Antigravity.exe')],
    commands: ['antigravity']
  },
  {
    id: 'android-studio',
    name: 'Android Studio',
    kind: 'editor',
    paths: () => programFiles().map((p) => join(p, 'Android', 'Android Studio', 'bin', 'studio64.exe')),
    commands: ['studio']
  },
  { id: 'intellij', name: 'IntelliJ IDEA', kind: 'editor', paths: () => jetbrains('IntelliJ IDEA', 'idea64.exe'), commands: ['idea'] },
  { id: 'webstorm', name: 'WebStorm', kind: 'editor', paths: () => jetbrains('WebStorm', 'webstorm64.exe'), commands: ['webstorm'] },
  {
    id: 'sublime',
    name: 'Sublime Text',
    kind: 'editor',
    paths: () => programFiles().map((p) => join(p, 'Sublime Text', 'sublime_text.exe')),
    commands: ['subl']
  },
  {
    id: 'chrome',
    name: 'Google Chrome',
    kind: 'browser',
    paths: () => [localAppData(), ...programFiles()].map((p) => join(p, 'Google', 'Chrome', 'Application', 'chrome.exe'))
  },
  {
    id: 'edge',
    name: 'Microsoft Edge',
    kind: 'browser',
    paths: () => programFiles().map((p) => join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
  },
  {
    id: 'firefox',
    name: 'Firefox',
    kind: 'browser',
    paths: () => [...programFiles(), join(localAppData(), 'Programs')].map((p) => join(p, 'Mozilla Firefox', 'firefox.exe'))
  },
  {
    id: 'brave',
    name: 'Brave',
    kind: 'browser',
    paths: () => [localAppData(), ...programFiles()].map((p) => join(p, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'))
  },
  {
    id: 'vivaldi',
    name: 'Vivaldi',
    kind: 'browser',
    paths: () => [localAppData(), ...programFiles()].map((p) => join(p, 'Vivaldi', 'Application', 'vivaldi.exe'))
  },
  {
    id: 'opera',
    name: 'Opera',
    kind: 'browser',
    paths: () => [join(localAppData(), 'Programs', 'Opera', 'opera.exe'), ...programFiles().map((p) => join(p, 'Opera', 'opera.exe'))]
  }
]

/** JetBrains Toolbox puts its launchers here (not always on the PATH). */
const toolboxScripts = () => join(homedir(), '.local', 'share', 'JetBrains', 'Toolbox', 'scripts')

export const LINUX_APPS: OtherApp[] = [
  ...LINUX_TERMINALS.map((t) => ({
    id: t.id,
    name: t.name,
    kind: 'terminal' as const,
    commands: [t.bin],
    open: (path: string, dir: string) => launchDetached(path, t.cwd?.(dir) ?? [], dir)
  })),
  { id: 'cursor', name: 'Cursor', kind: 'editor', commands: ['cursor'] },
  { id: 'vscode', name: 'VS Code', kind: 'editor', commands: ['code'] },
  { id: 'windsurf', name: 'Windsurf', kind: 'editor', commands: ['windsurf'] },
  { id: 'zed', name: 'Zed', kind: 'editor', commands: ['zed', 'zeditor'] },
  { id: 'antigravity', name: 'Antigravity', kind: 'editor', commands: ['antigravity'] },
  { id: 'android-studio', name: 'Android Studio', kind: 'editor', commands: ['android-studio', 'studio'], paths: () => [join(toolboxScripts(), 'studio')] },
  {
    id: 'intellij',
    name: 'IntelliJ IDEA',
    kind: 'editor',
    commands: ['idea', 'intellij-idea-ultimate', 'intellij-idea-community'],
    paths: () => [join(toolboxScripts(), 'idea')]
  },
  { id: 'webstorm', name: 'WebStorm', kind: 'editor', commands: ['webstorm'], paths: () => [join(toolboxScripts(), 'webstorm')] },
  { id: 'sublime', name: 'Sublime Text', kind: 'editor', commands: ['subl', 'sublime_text'] },
  { id: 'chrome', name: 'Google Chrome', kind: 'browser', commands: ['google-chrome', 'google-chrome-stable'] },
  { id: 'chromium', name: 'Chromium', kind: 'browser', commands: ['chromium', 'chromium-browser'] },
  { id: 'firefox', name: 'Firefox', kind: 'browser', commands: ['firefox'] },
  { id: 'edge', name: 'Microsoft Edge', kind: 'browser', commands: ['microsoft-edge', 'microsoft-edge-stable'] },
  { id: 'brave', name: 'Brave', kind: 'browser', commands: ['brave-browser', 'brave'] },
  { id: 'vivaldi', name: 'Vivaldi', kind: 'browser', commands: ['vivaldi', 'vivaldi-stable'] },
  { id: 'opera', name: 'Opera', kind: 'browser', commands: ['opera'] }
]


const notBrowser = (a: OtherApp) => a.kind !== 'browser'

/** The Windows or Linux catalog of apps a folder opens in (no browsers), or of web browsers. */
export function otherCatalog(os: 'windows' | 'linux', what: 'folders' | 'browsers'): OtherApp[] {
  return (os === 'windows' ? WINDOWS_APPS : LINUX_APPS).filter((a) => notBrowser(a) === (what === 'folders'))
}

/** The name people call a browser by: "Google Chrome" → "Chrome", "Brave Browser" → "Brave". */
export const shortBrowserName = (name: string) => name.replace(/^(Google|Microsoft|Mozilla)\s+/i, '').replace(/\s+Browser$/i, '') || name

/**
 * The browser a Linux desktop id names (the default handler of https: `firefox`, `google-chrome`, `firefox_firefox` for
 * a snap, `org.mozilla.firefox` for a flatpak), by its short name; null when it is none the catalog knows.
 */
export function linuxBrowserName(desktopId: string): string | null {
  const desktop = desktopId.replace(/\.desktop$/i, '').toLowerCase()
  if (!desktop) return null
  const known = LINUX_APPS.find((a) => a.kind === 'browser' && [a.id, ...(a.commands ?? [])].some((c) => desktop.includes(c)))
  return known ? shortBrowserName(known.name) : null
}

/** Linux: Debian's `x-terminal-emulator` is an alias of another terminal; listed only when no other terminal is found. */
export function withoutTerminalAlias<T extends { id: string; kind: OpenInApp['kind'] }>(found: T[]): T[] {
  const others = found.filter((a) => a.kind === 'terminal' && a.id !== 'x-terminal-emulator')
  return others.length ? found.filter((a) => a.id !== 'x-terminal-emulator') : found
}
