import { statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, delimiter, dirname, join } from 'node:path'
import { cmdShimTarget, isFile, isWindows } from '../../../main/platform'

/** Where the Codex CLI's executable is, apart from the runner: the side app-servers (`codex-workspaces/app-server.ts`) need it too. */

const isDir = (path: string) => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

const WINDOWS_TARGETS: Record<string, { triple: string; pkg: string }> = {
  x64: { triple: 'x86_64-pc-windows-msvc', pkg: '@openai/codex-win32-x64' },
  arm64: { triple: 'aarch64-pc-windows-msvc', pkg: '@openai/codex-win32-arm64' }
}

/**
 * The executable to hand the Codex SDK, which spawns it without a shell. On Windows, npm installs
 * Codex as a `codex.cmd` shim that Node cannot spawn, so the native `codex.exe` is found inside
 * the npm package the way its own `bin/codex.js` does, with the folders it adds to the PATH (rg).
 * Elsewhere, and for a `codex.exe` already, the path is used as it is.
 */
export function codexExecutable(path: string): { executable: string; pathDirs: string[] } {
  const target = isWindows ? cmdShimTarget(path) : undefined
  if (!target) return { executable: path, pathDirs: [] }
  if (/\.exe$/i.test(target)) return { executable: target, pathDirs: [] }
  const platform = WINDOWS_TARGETS[process.arch]
  // <package>/bin/codex.js
  const root = basename(dirname(target)) === 'bin' ? dirname(dirname(target)) : undefined
  if (!platform || !root) return { executable: path, pathDirs: [] }
  const vendors = [join(root, 'vendor')]
  try {
    vendors.unshift(join(dirname(createRequire(join(root, 'package.json')).resolve(`${platform.pkg}/package.json`)), 'vendor'))
  } catch {
    /* older packages ship the binaries in their own vendor folder */
  }
  for (const vendor of vendors) {
    const dir = join(vendor, platform.triple)
    for (const [exe, extra] of [
      [join(dir, 'bin', 'codex.exe'), join(dir, 'codex-path')],
      [join(dir, 'codex', 'codex.exe'), join(dir, 'path')]
    ]) {
      if (isFile(exe)) return { executable: exe, pathDirs: isDir(extra) ? [extra] : [] }
    }
  }
  return { executable: path, pathDirs: [] }
}

/** `env` with `dirs` first on its PATH (whatever the key's case on Windows). */
export function withPathDirs(env: Record<string, string>, dirs: string[]): Record<string, string> {
  if (!dirs.length) return env
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
  return { ...env, [key]: [...dirs, env[key]].filter(Boolean).join(delimiter) }
}
