import type { ProviderId, ToolId } from '../../../shared/core/agents'
import { PROVIDER_IDS, type ProviderStatus } from '../../agents/shared'
import type { SystemChecks } from '../shared'

/**
 * What Renshi needs on this machine, checked when the app opens and again when the user comes back
 * to it: git, and at least one agent installed and connected (the renderer decides "connected"
 * with `providerUsable`, like the sidebar). Nothing is cached: each call looks again, so a
 * changed `Settings.executables.git` is picked up by the next call.
 */

/** What the checks ask of the computer (node-checks.ts gives the real ones: platform, git, the agents' CLIs). */
export interface SystemChecksDeps {
  /** Re-reads the login shell's PATH (`refresh`), else adopts it once. */
  path(refresh: boolean): Promise<void>
  /** Where git is: Settings → Git's override, else the PATH. */
  locateGit(): Promise<{ path?: string; missingOverride?: string }>
  /** `git --version` → "2.50.1", or undefined when it does not run. */
  gitVersion(path: string): Promise<string | undefined>
  /** Every agent's status (`refresh` asks the CLIs again). */
  agents(refresh: boolean): Promise<ProviderStatus[]>
  findOnPath(name: string): Promise<string | undefined>
  /** The GitHub CLI's signed-in login, null when signed out. */
  githubUser(refresh: boolean): Promise<string | null>
  installCommand(id: ToolId): string
  ghInstallHint(): string
}

const AGENTS: ProviderId[] = PROVIDER_IDS

/** `systemChecks(refresh)`: calls that arrive while a check runs share it (a refresh never joins a plain check). */
export function createSystemChecks(deps: SystemChecksDeps): (refresh?: boolean) => Promise<SystemChecks> {
  async function gitCheck(): Promise<SystemChecks['git']> {
    const install = deps.installCommand('git')
    const { path, missingOverride } = await deps.locateGit()
    if (!path) return { ok: false, missingOverride, install }
    const version = await deps.gitVersion(path)
    return { ok: !!version, path, version, install }
  }

  /** The GitHub CLI: optional, shown on the onboarding's "Your computer" step. */
  async function ghCheck(refresh: boolean): Promise<SystemChecks['gh']> {
    const install = deps.ghInstallHint()
    if (!(await deps.findOnPath('gh'))) return { installed: false, install }
    return { installed: true, user: (await deps.githubUser(refresh)) ?? undefined, install }
  }

  let running: { refresh: boolean; result: Promise<SystemChecks> } | null = null

  return function systemChecks(refresh = false) {
    if (running && (running.refresh || !refresh)) return running.result
    const result = (async (): Promise<SystemChecks> => {
      await deps.path(refresh)
      const [git, agents, gh, npm] = await Promise.all([gitCheck(), deps.agents(refresh), ghCheck(refresh), deps.findOnPath('npm')])
      const install = Object.fromEntries(AGENTS.map((id) => [id, deps.installCommand(id)])) as Record<ProviderId, string>
      return { git, agents, install, gh, node: !!npm }
    })()
    const current = { refresh, result }
    running = current
    const done = () => {
      if (running === current) running = null
    }
    result.then(done, done)
    return result
  }
}
