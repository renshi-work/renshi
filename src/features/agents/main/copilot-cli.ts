import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import { CopilotClient, RuntimeConnection } from '@microsoft/copilot-sdk'
import { cmdShimTarget, isFile, isLinux, isWindows } from '../../../main/platform'
import { agentsHost } from './host'

/**
 * A musl Linux (Alpine), told the way the SDK's own client does: Node's report has no glibc
 * runtime version there. No report at all counts as glibc.
 */
function isMusl(): boolean {
  const report = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined
  return !!report?.header && report.header.glibcVersionRuntime === undefined
}

/**
 * The binary to hand the Copilot SDK, which spawns it itself (`--headless --stdio`). An npm
 * install (`npm install -g @github/copilot`) puts `npm-loader.js` behind `copilot` (a symlink,
 * or a `.cmd` shim on Windows that Node cannot spawn): it only picks the native binary from
 * `@github/copilot-<platform>-<arch>`, so that binary is used directly, the way the loader finds
 * it. Homebrew, WinGet and standalone installs are the native binary already.
 *
 * `env` is what the runtime must get on top: a `.js` the SDK would run with `process.execPath`,
 * which is Electron here, so it is told to behave as Node.
 */
export function copilotExecutable(path: string): { executable: string; env: Record<string, string> } {
  let target = path
  try {
    target = (isWindows && cmdShimTarget(path)) || realpathSync(path)
  } catch {
    /* use the path as it is */
  }
  if (!/\.(c|m)?js$/i.test(target)) return { executable: target, env: {} }
  // <global node_modules>/@github/copilot/npm-loader.js
  const root = dirname(target)
  if (basename(root) === 'copilot') {
    // The package for this libc first, then the other one.
    const platforms = !isLinux ? [process.platform] : isMusl() ? ['linuxmusl', 'linux'] : ['linux', 'linuxmusl']
    const require = createRequire(join(root, 'package.json'))
    for (const platform of platforms) {
      try {
        // The platform package exports its binary as ".".
        const binary = require.resolve(`@github/copilot-${platform}-${process.arch}`)
        if (isFile(binary)) return { executable: binary, env: {} }
      } catch {
        /* not installed for this platform */
      }
    }
  }
  return { executable: target, env: { ELECTRON_RUN_AS_NODE: '1' } }
}

/**
 * A client for the user's own Copilot CLI: its login (`copilot login`, else `gh`), its home
 * (`~/.copilot`, or COPILOT_HOME) and its configuration. The SDK's own bundled or in-process
 * runtime is never used.
 */
export function copilotClient(path: string, env: Record<string, string | undefined>, cwd?: string): CopilotClient {
  const { executable, env: extra } = copilotExecutable(path)
  return new CopilotClient({
    mode: 'coding-agent',
    runtime: RuntimeConnection.forSpawnedStdio({
      path: executable,
      env: { ...env, ...extra },
      workingDirectory: cwd
    }),
    github: { useLoggedInUser: true },
    clientInfo: { applicationName: 'Renshi', applicationVersion: agentsHost().appVersion }
  })
}

/**
 * What to update when the SDK refuses the user's CLI ("SDK protocol version mismatch", thrown by `client.start()`): it
 * speaks one protocol version, so the CLI when its own is lower (or it names none), Renshi when it is higher.
 * Undefined for any other error.
 */
export function copilotMismatch(message: string): 'agent' | 'renshi' | undefined {
  const supported = /protocol version mismatch: SDK supports versions \d+-(\d+)/i.exec(message)
  if (!supported) return undefined
  const reported = /server reports version (\d+)/i.exec(message)
  return reported && Number(reported[1]) > Number(supported[1]) ? 'renshi' : 'agent'
}

/** Stops a client and its process; kills it when it does not exit in time. */
export async function stopCopilotClient(client: CopilotClient, timeout = 3000): Promise<void> {
  let timer: NodeJS.Timeout | undefined
  const stopped = client.stop().then(
    () => true,
    () => false
  )
  const inTime = await Promise.race([stopped, new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), timeout)))])
  clearTimeout(timer)
  if (!inTime) await client.forceStop().catch(() => {})
}
