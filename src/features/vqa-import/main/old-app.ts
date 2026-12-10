import { isAbsolute, join, relative } from 'node:path'
import type { ImportSystem } from '../shared'

/**
 * The old vQA app, still installed after the rename: on macOS its bundle in /Applications or ~/Applications (vQA's
 * own: its Info.plist names vQA's bundle id), on Windows its per-user NSIS install (`%LOCALAPPDATA%\Programs\vQA`,
 * electron-builder's default for a per-user install of productName "vQA") with its uninstaller. Never the folder the
 * running app is in. Linux installs (a .deb, an AppImage) are not looked for.
 */
export type OldApp = { kind: 'bundle'; path: string } | { kind: 'uninstaller'; path: string }

/** vQA's app id (electron-builder's `appId` before the rename): its bundle's CFBundleIdentifier on macOS. */
export const VQA_BUNDLE_ID = 'io.vikingqa.vqa'

export interface OldAppPlaces {
  home: string
  /** `%LOCALAPPDATA%` (Windows). */
  localAppData?: string
  /** The running app's executable (`app.getPath('exe')`): an install holding it is not the old one. */
  exe: string
}

export interface OldAppFiles {
  exists(path: string): boolean
  list(dir: string): string[]
  /** A file's text; undefined when it cannot be read. */
  read(path: string): string | undefined
}

/** Whether `path` is `dir` or inside it (Windows: whatever the case). */
function inside(dir: string, path: string, system: ImportSystem): boolean {
  const fold = (p: string) => (system === 'windows' ? p.toLowerCase() : p)
  const rel = relative(fold(dir), fold(path))
  return !rel.startsWith('..') && !isAbsolute(rel)
}

/** An XML Info.plist's CFBundleIdentifier; undefined for a binary one or none. */
export function bundleId(plist: string | undefined): string | undefined {
  return plist?.match(/<key>CFBundleIdentifier<\/key>\s*<string>([^<]*)<\/string>/)?.[1].trim()
}

export function findOldApp(system: ImportSystem, places: OldAppPlaces, files: OldAppFiles): OldApp | null {
  switch (system) {
    case 'mac': {
      const path = ['/Applications/vQA.app', join(places.home, 'Applications', 'vQA.app')].find(
        (p) => files.exists(p) && !inside(p, places.exe, system) && bundleId(files.read(join(p, 'Contents', 'Info.plist'))) === VQA_BUNDLE_ID
      )
      return path ? { kind: 'bundle', path } : null
    }
    case 'windows': {
      if (!places.localAppData) return null
      const dir = join(places.localAppData, 'Programs', 'vQA')
      if (!files.exists(join(dir, 'vQA.exe')) || inside(dir, places.exe, system)) return null
      // Without vQA's own uninstaller there is nothing Remove could run.
      const uninstaller = files.list(dir).find((f) => f.toLowerCase() === 'uninstall vqa.exe')
      return uninstaller ? { kind: 'uninstaller', path: join(dir, uninstaller) } : null
    }
    case 'linux':
      return null
  }
}
