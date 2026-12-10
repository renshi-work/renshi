// `pnpm dev` runs Electron's own Electron.app, and macOS takes the name in the menu bar, the
// Dock and ⌘-Tab from that bundle's Info.plist, not from the app. This renames the dev bundle
// to Renshi. Run by `postinstall` (a reinstall of Electron brings the plist back). Release builds
// get their name from electron-builder.yml and do not need it.
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const NAME = 'Renshi'

if (process.platform === 'darwin' && !process.env.CI) {
  const executable = createRequire(import.meta.url)('electron')
  const bundle = dirname(dirname(dirname(executable)))
  const plist = join(bundle, 'Contents', 'Info.plist')
  for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
    execFileSync('plutil', ['-replace', key, '-string', NAME, plist])
  }
  // LaunchServices caches bundle names (Dock, ⌘-Tab): have it read the plist again.
  try {
    execFileSync('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', ['-f', bundle])
  } catch {
    /* picked up on its own later */
  }
  console.log(`Dev Electron bundle named ${NAME}: ${bundle}`)
}
