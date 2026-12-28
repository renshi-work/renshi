import type { AppGithubProblem, AppPublishResult, AppShareOwners, AppShareResult } from '../../shared'

/**
 * What Share and Publish say when they fail, and the buttons that help: one sentence per cause, ending with what did
 * not happen. Main writes the refusals; this picks the lines and buttons for the rest.
 */

/** A failed Share (but the public warning, which is a question). */
export type ShareProblemResult = Exclude<AppShareResult, { ok: true } | { problem: 'public' }>
/** A failed Publish (but `behind`, which has its own screen). */
export type PublishProblemResult = Exclude<AppPublishResult, { ok: true } | { problem: 'behind' }>

/**
 * `sign-in` / `other-account`: GitHub's sign-in; `create`: the new repository, filled in; `copy`: Copy details; `fix`: Fix
 * with the agent; `install-git`; `use`: the taken name's repository.
 */
export type ShareAction = 'sign-in' | 'other-account' | 'create' | 'copy' | 'fix' | 'install-git' | 'use'

export interface ProblemView {
  line: string
  /** The host's or Git's words, small under the line. */
  details?: string
  /** The field's text is the cause. */
  invalid?: boolean
  actions: ShareAction[]
  /**
   * What the main button does instead of sharing or publishing: try again; Publish's sign-in, or its "Make my own copy"
   * when the account cannot write.
   */
  main?: 'again' | 'sign-in' | 'own-copy'
  /** "Create it": the owner (as GitHub spells it among the user's) and the name. */
  create?: { owner: string; name: string }
}

export type ShareOwnersState = AppShareOwners | AppGithubProblem | null | undefined

const ownersOf = (owners: ShareOwnersState): AppShareOwners | undefined => (owners && !('problem' in owners) ? owners : undefined)

export function problemView(result: ShareProblemResult | PublishProblemResult, verb: 'share' | 'publish', owners?: ShareOwnersState): ProblemView {
  const ending = verb === 'share' ? 'Nothing was shared.' : 'Nothing was changed.'
  const publish = verb === 'publish'
  switch (result.problem) {
    case 'exists':
      return { line: `${result.name} already exists`, actions: ['use'] }
    case 'offline':
      return { line: `You are offline. ${ending}`, actions: [], main: 'again' }
    case 'refused': {
      const actions: ShareAction[] = []
      if (result.fix) actions.push('fix')
      if (result.action === 'install-git') actions.push('install-git')
      if (result.details) actions.push('copy')
      return {
        line: result.message,
        ...(result.details && { details: result.details }),
        ...(result.message.startsWith('That is not a Git address') && { invalid: true }),
        actions,
        ...(result.action === 'again' && { main: 'again' as const })
      }
    }
    case 'access': {
      const { name, login, details } = result
      if (!result.github) {
        return {
          line: `Git could not sign in to ${result.host ?? name}. Set up Git’s access to it on this computer. ${ending}`,
          ...(details && { details }),
          actions: details ? ['copy'] : [],
          ...(publish && { main: 'own-copy' as const })
        }
      }
      if (result.cause === 'signed-out' || !login) {
        return { line: `Sign in to GitHub to ${verb} to ${name}. ${ending}`, actions: publish ? [] : ['sign-in'], ...(publish && { main: 'sign-in' as const }) }
      }
      const other: Pick<ProblemView, 'actions' | 'main'> = publish ? { actions: [], main: 'own-copy' } : { actions: ['other-account'] }
      if (result.cause === 'read-only') {
        return { line: `${login} can see ${name} but cannot write to it.${publish ? '' : ' Ask its owner for write access.'} ${ending}`, ...other }
      }
      if (result.cause === 'not-found') {
        const [owner, repo] = name.split('/')
        const mine = ownersOf(owners)?.owners.find((o) => o.toLowerCase() === owner.toLowerCase())
        if (mine && !publish) return { line: `GitHub has no ${name}. ${ending}`, invalid: true, actions: ['create'], create: { owner: mine, name: repo } }
        return { line: mine ? `GitHub has no ${name}. ${ending}` : `GitHub has no ${name}, or ${login} cannot see it. ${ending}`, invalid: true, ...other }
      }
      return { line: `${login} cannot write to ${name}. ${ending}`, ...other }
    }
  }
}

/** The screen of Share's new repository while GitHub is not ready: its line, its main button, and "Use an existing one". */
export function notReadyView(problem: AppGithubProblem): { line: string; main: 'sign-in' | 'install' | 'page' | 'again'; other: boolean } {
  switch (problem.problem) {
    case 'signed-out':
      return { line: 'Sign in to GitHub to create a repository for this app.', main: 'sign-in', other: true }
    case 'expired':
      return { line: 'Your GitHub sign-in has expired.', main: 'sign-in', other: true }
    case 'missing':
      return { line: 'Sharing to GitHub needs the GitHub CLI.', main: problem.page ? 'page' : 'install', other: true }
    case 'offline':
      return { line: 'You are offline.', main: 'again', other: false }
  }
}

/** Whether Share reads the GitHub account again when the user comes back: only while it is what stands in the way. */
export function needsRecheck(owners: ShareOwnersState, error: { problem: string } | null): boolean {
  return (!!owners && 'problem' in owners) || error?.problem === 'access' || error?.problem === 'offline'
}

/**
 * After the account was read again: `fill` the new repository (GitHub just became ready), `clear` the error (the
 * account appeared or changed, or the network came back). Nothing is ever shared by itself.
 */
export function afterRecheck(before: ShareOwnersState, after: AppShareOwners | AppGithubProblem, error: { problem: string } | null): { fill: boolean; clear: boolean } {
  const was = ownersOf(before)?.login
  const now = ownersOf(after)?.login
  const fill = !!before && 'problem' in before && !!now
  const back = error?.problem === 'offline' && !('problem' in after && after.problem === 'offline')
  return { fill, clear: !!error && ((!!now && now !== was) || back) }
}

/** What "Fix with the agent" sends: the refusal, then the ask (on a line of its own after a list). */
export function fixPrompt(verb: 'share' | 'publish', name: string, fix: string): string {
  const [doing, done] = verb === 'share' ? ['Sharing', 'shared'] : ['Publishing', 'published']
  return `${doing} ${name} was refused: ${fix.trim()}${fix.includes('\n') ? '\n' : ' '}Fix it so the app can be ${done}.`
}
