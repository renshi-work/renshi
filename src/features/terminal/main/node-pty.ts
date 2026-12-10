import { chmodSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type * as NodePty from 'node-pty'
import { adoptUserPath, interactiveShell } from '../../../main/platform'
import type { Pty } from './terminals'

// Not named `require`: electron-vite's ESM shim already declares one in the bundle.
const load = createRequire(import.meta.url)

let pty: typeof NodePty | null = null

function loadPty(): typeof NodePty {
  if (pty) return pty
  // The prebuilt spawn-helper ships without its executable bit when the
  // package's install script did not run (pnpm skips it by default).
  try {
    const helper = join(dirname(load.resolve('node-pty/package.json')), 'prebuilds', `${process.platform}-${process.arch}`, 'spawn-helper')
    if (!(statSync(helper).mode & 0o111)) chmodSync(helper, 0o755)
  } catch {
    /* built from source, or Windows (no spawn-helper there) */
  }
  pty = load('node-pty') as typeof NodePty
  return pty
}

/** The user's shell on node-pty (loaded on the first shell), with the login shell's PATH and this process's env. */
export const nodePty: Pty = {
  async shell(command) {
    await adoptUserPath()
    return interactiveShell(command)
  },
  spawn(file, args, { env, ...options }) {
    return loadPty().spawn(file, args, { name: 'xterm-256color', ...options, env: { ...(process.env as Record<string, string>), ...env } })
  }
}
