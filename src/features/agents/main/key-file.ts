import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { printFileCommand } from '../../../main/platform'
import { whenConfigured } from './host'

/** A connection's key in a file of its own, read by the agent's CLI through `command`: never in its env, so never in its shell's. */
export interface KeyFile {
  /** A command line printing the key, for the CLI's system shell (Claude Code's `apiKeyHelper`). */
  command: string
  /** Removes the file (the process it was for has ended). */
  dispose(): void
}

/**
 * A new folder `<folder>/<pid>-<random>`, both 0700 (in Renshi's data folder, not the temp folder every process shares),
 * for an agent process's own files; the pid in the name lets `sweepKeyFiles` tell a crashed Renshi's leftovers from a
 * running one's. `dispose` removes it (again: nothing).
 */
export function privateFolder(folder: string): { dir: string; dispose(): void } {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  // mkdtemp makes the folder 0700.
  const dir = mkdtempSync(join(folder, `${process.pid}-`))
  return { dir, dispose: () => rmSync(dir, { recursive: true, force: true }) }
}

/** Writes `key` to `<privateFolder>/<name>`, the file 0600. One per agent process. */
export function writeKeyFile(folder: string, name: string, key: string): KeyFile {
  const { dir, dispose } = privateFolder(folder)
  const file = join(dir, name)
  writeFileSync(file, key, { mode: 0o600 })
  return { command: printFileCommand(file), dispose }
}

const running = (pid: number) => {
  if (pid === process.pid) return true
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: alive, someone else's.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Removes what Renshi processes no longer running left in `folder` (a crash, a quit before the runners ended). */
export function sweepKeyFiles(folder: string) {
  let entries: string[]
  try {
    entries = readdirSync(folder)
  } catch {
    return
  }
  for (const entry of entries) {
    const pid = Number(/^(\d+)-/.exec(entry)?.[1])
    if (!pid || !running(pid)) rmSync(join(folder, entry), { recursive: true, force: true })
  }
}

// At launch (the host is given once, at startup).
whenConfigured((host) => sweepKeyFiles(host.keysFolder))
