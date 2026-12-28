import type { AppRepositoryProblem } from '../../shared'
import { githubRepoAccess, githubSignIn, OFFLINE } from '../../../../main/platform/git'
import { ghInstallHint } from '../../../../main/platform'
import { errorMessage } from '../../../../shared/core/errors'
import type { RepositoryAddress } from './repositories'

/**
 * What went wrong when a repository was fetched or pushed to, in words a dialog can say: no network, no access (and,
 * on GitHub, why), a refusal from the host, git missing.
 */

const NO_ACCESS =
  /authentication failed|could not read (username|password)|repository .*not found|not found|permission .*denied|permission denied|access denied|denied to|http (401|403)|returned error: (401|403|404)|does not (exist|appear to be a git repository)|host key verification failed|unable to find remote helper/i

/** The host of an address, as people read it (`git.acme.dev`); undefined for a folder on this computer. */
export function hostOf(url: string): string | undefined {
  if (/^(file:\/\/|\/|[a-z]:[\\/])/i.test(url)) return undefined
  return /^(?:\w+:\/\/)?(?:[^@/]*@)?([^/:]+)/.exec(url)?.[1]
}

/** Why a repository could not be reached; undefined for any other failure. */
export async function problemOf(err: unknown, address: RepositoryAddress): Promise<AppRepositoryProblem | undefined> {
  const message = errorMessage(err)
  if (OFFLINE.test(message)) return { problem: 'offline' }
  if (!NO_ACCESS.test(message)) return undefined
  const details = message.trim()
  if (!address.github) {
    const host = hostOf(address.url)
    return { problem: 'access', name: address.name, github: false, ...(host && { host }), details }
  }
  const refused = { problem: 'access' as const, name: address.name, github: true, details }
  // Read afresh: the login cached when the dialog opened may have expired since.
  const signedIn = await githubSignIn(true)
  if ('problem' in signedIn) {
    switch (signedIn.problem) {
      case 'offline':
        return { problem: 'offline' }
      case 'missing':
        return { ...refused, cause: 'gh-missing', ...(ghInstallHint().startsWith('see') && { page: 'https://cli.github.com' }) }
      case 'expired':
      case 'signed-out':
        return { ...refused, cause: signedIn.problem }
    }
  }
  const { login } = signedIn
  // Git says the same of a missing repository and of one closed to the account: GitHub's API tells them apart.
  const access = await githubRepoAccess(address.github)
  const cause = access === 'none' ? 'not-found' : access === 'read' ? 'read-only' : access === 'expired' ? 'expired' : undefined
  return { ...refused, login, ...(cause && { cause }) }
}

/** The lines a host printed when it refused a push (`remote: …`), else Git's own message. */
function remoteLines(err: unknown): string[] {
  const message = errorMessage(err)
  return [...message.matchAll(/^remote:\s*(.+)$/gm)].map((m) => m[1].replace(/^(error|fatal):\s*/i, '').trim()).filter(Boolean)
}

/** What a host said when it refused a push, in its own words. */
export function hostWords(err: unknown): string {
  const message = errorMessage(err)
  const reason = /! \[[^\]]*\].*\((.+)\)/.exec(message)?.[1]
  return remoteLines(err).join(' ') || reason || message.replace(/^(fatal|error): /, '').split('\n')[0]
}

/** A host's refusal of a push: a plain line for the refusals known, the host's whole words, and what the agent can fix. */
export function hostRefusal(err: unknown, address: RepositoryAddress, verb: 'share' | 'publish' = 'share'): { message: string; details: string; fix?: string } {
  const message = errorMessage(err)
  const details = remoteLines(err).join('\n') || message.replace(/^(fatal|error): /, '').trim()
  if (/\bGH006\b/.test(message)) {
    const ask = verb === 'share' ? 'Ask its owner to allow it, or share to another repository.' : 'Ask its owner to allow it.'
    return { message: `${address.name} does not take changes straight to its main branch. ${ask}`, details }
  }
  if (/\bGH009\b|push cannot contain secrets|push protection/i.test(message)) {
    const fix = 'GitHub found a secret in the app’s files.'
    return { message: fix, details, fix }
  }
  if (/\bGH001\b|exceeds GitHub's file size limit/i.test(message)) {
    const fix = 'GitHub takes no file over 100 MB, and the app has one.'
    return { message: fix, details, fix }
  }
  const host = address.github ? 'GitHub' : (hostOf(address.url) ?? address.name)
  return { message: `${host} refused the app.`, details }
}

/** Git is not installed (or not where the settings say). */
export function gitMissing(err: unknown): boolean {
  const cause = err instanceof Error ? (err.cause as NodeJS.ErrnoException | undefined) : undefined
  return cause?.code === 'ENOENT' || /\bspawn \S*git\S* ENOENT\b/i.test(errorMessage(err))
}
