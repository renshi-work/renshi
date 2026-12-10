import { execFile } from 'node:child_process'
import type { ProviderStatus } from '../../agents/shared'
import { githubUser } from '../../../main/platform/git'
import { adoptUserPath, findOnPath, ghInstallHint, installCommand, isWindows, locateTool, refreshPath } from '../../../main/platform'
import type { SystemChecksDeps } from './system-checks'

/** `git --version` → "2.50.1", or undefined when it does not run (on macOS, /usr/bin/git without the Command Line Tools). */
function gitVersion(path: string): Promise<string | undefined> {
  // A `.cmd`/`.bat` override on Windows only runs through the shell.
  const shell = isWindows && /\.(cmd|bat)$/i.test(path)
  return new Promise((resolve) => {
    execFile(
      shell ? `"${path}"` : path,
      ['--version'],
      { timeout: 10_000, encoding: 'utf8', windowsHide: true, shell },
      (err, stdout) => resolve(err ? undefined : stdout.trim().replace(/^git version\s*/i, '') || undefined)
    )
  })
}

/** The checks on this computer: src/main/platform and git, with the agents' statuses from the agents feature (features/agents/main/status.ts). */
export function computerChecks(agents: (refresh: boolean) => Promise<ProviderStatus[]>): SystemChecksDeps {
  return {
    path: (refresh) => (refresh ? refreshPath() : adoptUserPath()),
    locateGit: () => locateTool('git'),
    gitVersion,
    agents,
    findOnPath,
    githubUser,
    installCommand,
    ghInstallHint
  }
}
