/**
 * The startup checks: the return of the core system contract's `checks` call (`window.api.system.checks`), built by the
 * onboarding feature (features/onboarding/main). Core, so the contract and the apps' façade need no feature for it.
 */
import type { ProviderId } from './agents'
import type { ProviderStatus } from '../../features/agents/shared'

/** What Renshi needs on this machine (features/onboarding/main/system-checks.ts): git, and one agent installed and connected. */
export interface SystemChecks {
  git: {
    /** `git --version` ran. */
    ok: boolean
    path?: string
    version?: string
    /** The executable set in Settings → Git, when there is nothing at that path. */
    missingOverride?: string
    /** How to install git on this OS. */
    install: string
  }
  /** The agents' status, as `providers()` returns it. */
  agents: ProviderStatus[]
  /** How to install each agent CLI on this OS. */
  install: Record<ProviderId, string>
  /** The GitHub CLI (optional: cloning your repositories, pull requests). */
  gh: {
    installed: boolean
    /** The signed-in login. */
    user?: string
    install: string
  }
  /** npm is on the PATH (Codex, Copilot and DeepSeek install with it). */
  node: boolean
}
