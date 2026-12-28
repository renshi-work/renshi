import { describe, expect, it } from 'vitest'
import type { AppShareOwners } from '../../shared'
import { afterRecheck, fixPrompt, needsRecheck, notReadyView, problemView } from './share-lines'

const owners: AppShareOwners = { login: 'maya-chen', owners: ['maya-chen', 'Acme'], owner: 'maya-chen' }
const access = (more: object) => ({ ok: false as const, problem: 'access' as const, name: 'acme/renshi-apps', github: true, ...more })

describe('problemView, Share', () => {
  it('not signed in: sign in', () => {
    expect(problemView(access({ cause: 'signed-out' }), 'share', owners)).toEqual({ line: 'Sign in to GitHub to share to acme/renshi-apps. Nothing was shared.', actions: ['sign-in'] })
  })

  it('a sign-in expired: the design’s line, sign in', () => {
    expect(problemView(access({ login: 'maya-chen', cause: 'expired' }), 'share', owners)).toEqual({ line: 'Your GitHub sign-in has expired. Nothing was shared.', actions: ['sign-in'] })
  })

  it('the GitHub CLI missing: install it, or open its page where Renshi cannot', () => {
    expect(problemView(access({ cause: 'gh-missing' }), 'share')).toEqual({ line: 'Sharing to GitHub needs the GitHub CLI. Nothing was shared.', actions: ['install-gh'] })
    expect(problemView(access({ cause: 'gh-missing', page: 'https://cli.github.com' }), 'share')).toEqual({
      line: 'Sharing to GitHub needs the GitHub CLI. Nothing was shared.',
      page: 'https://cli.github.com',
      actions: ['install-page']
    })
  })

  it('read only: names the account, another account', () => {
    expect(problemView(access({ login: 'maya-chen', cause: 'read-only' }), 'share', owners)).toEqual({
      line: 'maya-chen can see acme/renshi-apps but cannot write to it. Ask its owner for write access. Nothing was shared.',
      actions: ['other-account']
    })
  })

  it('no such repository of one of the user’s owners: Create it, with GitHub’s spelling of the owner', () => {
    expect(problemView(access({ login: 'maya-chen', cause: 'not-found' }), 'share', owners)).toEqual({
      line: 'GitHub has no acme/renshi-apps. Nothing was shared.',
      invalid: true,
      actions: ['create'],
      create: { owner: 'Acme', name: 'renshi-apps' }
    })
  })

  it('no such repository of someone else’s: or the account cannot see it', () => {
    expect(problemView(access({ name: 'other/apps', login: 'maya-chen', cause: 'not-found' }), 'share', owners)).toEqual({
      line: 'GitHub has no other/apps, or maya-chen cannot see it. Nothing was shared.',
      invalid: true,
      actions: ['other-account']
    })
  })

  it('no Create it while the owners are not known', () => {
    const view = problemView(access({ login: 'maya-chen', cause: 'not-found' }), 'share', { problem: 'signed-out' })
    expect(view.actions).toEqual(['other-account'])
    expect(view.create).toBeUndefined()
  })

  it('a GitHub account refused without a known cause', () => {
    expect(problemView(access({ login: 'maya-chen' }), 'share', owners)).toEqual({ line: 'maya-chen cannot write to acme/renshi-apps. Nothing was shared.', actions: ['other-account'] })
  })

  it('another host: who to ask, and Git’s words to copy', () => {
    expect(problemView({ ok: false, problem: 'access', name: 'git.acme.dev:tools/apps', github: false, host: 'git.acme.dev', details: 'Permission denied (publickey).' }, 'share')).toEqual({
      line: 'Git could not sign in to git.acme.dev. Set up Git’s access to it on this computer. Nothing was shared.',
      details: 'Permission denied (publickey).',
      actions: ['copy']
    })
  })

  it('offline: try again', () => {
    expect(problemView({ ok: false, problem: 'offline' }, 'share')).toEqual({ line: 'You are offline. Nothing was shared.', actions: [], main: 'again' })
  })

  it('a taken name: use it', () => {
    expect(problemView({ ok: false, problem: 'exists', name: 'maya-chen/x' }, 'share').actions).toEqual(['use'])
  })

  it('a refusal: its line, then Fix with the agent, Install Git, Copy details, Try again as they apply', () => {
    expect(problemView({ ok: false, problem: 'refused', message: 'GitHub found a secret in the app’s files. Nothing was shared.', fix: 'x', details: 'GH013' }, 'share')).toEqual({
      line: 'GitHub found a secret in the app’s files. Nothing was shared.',
      details: 'GH013',
      actions: ['fix', 'copy']
    })
    expect(problemView({ ok: false, problem: 'refused', message: 'Sharing needs Git. Nothing was shared.', action: 'install-git' }, 'share').actions).toEqual(['install-git'])
    expect(problemView({ ok: false, problem: 'refused', message: 'a changed while Renshi was sharing. Nothing was shared.', action: 'again' }, 'share').main).toBe('again')
  })

  it('not a Git address marks the field', () => {
    expect(problemView({ ok: false, problem: 'refused', message: 'That is not a Git address. Nothing was shared.' }, 'share')).toEqual({ line: 'That is not a Git address. Nothing was shared.', invalid: true, actions: [] })
  })
})

describe('problemView, Publish', () => {
  it('not signed in: the main button signs in', () => {
    expect(problemView(access({ cause: 'signed-out' }), 'publish')).toEqual({ line: 'Sign in to GitHub to publish to acme/renshi-apps. Nothing was changed.', actions: [], main: 'sign-in' })
  })

  it('a sign-in expired, or the GitHub CLI missing: the main button fixes it, never Make my own copy', () => {
    expect(problemView(access({ login: 'maya-chen', cause: 'expired' }), 'publish')).toEqual({ line: 'Your GitHub sign-in has expired. Nothing was changed.', actions: [], main: 'sign-in' })
    expect(problemView(access({ cause: 'gh-missing' }), 'publish')).toEqual({ line: 'Publishing to GitHub needs the GitHub CLI. Nothing was changed.', actions: [], main: 'install-gh' })
    expect(problemView(access({ cause: 'gh-missing', page: 'https://cli.github.com' }), 'publish')).toMatchObject({ main: 'install-page', page: 'https://cli.github.com' })
  })

  it('read only or no such repository: Make my own copy', () => {
    expect(problemView(access({ login: 'maya-chen', cause: 'read-only' }), 'publish', owners)).toEqual({
      line: 'maya-chen can see acme/renshi-apps but cannot write to it. Nothing was changed.',
      actions: [],
      main: 'own-copy'
    })
    expect(problemView(access({ login: 'maya-chen', cause: 'not-found' }), 'publish', owners)).toMatchObject({ line: 'GitHub has no acme/renshi-apps. Nothing was changed.', actions: [], main: 'own-copy' })
  })

  it('offline: try again', () => {
    expect(problemView({ ok: false, problem: 'offline' }, 'publish')).toEqual({ line: 'You are offline. Nothing was changed.', actions: [], main: 'again' })
  })

  it('a refusal the agent can fix', () => {
    expect(problemView({ ok: false, problem: 'refused', message: 'app.ts contains a private key. Nothing was changed.', fix: 'app.ts contains a private key.' }, 'publish')).toEqual({
      line: 'app.ts contains a private key. Nothing was changed.',
      actions: ['fix']
    })
  })
})

describe('notReadyView', () => {
  it('has a line and a main button for each problem', () => {
    expect(notReadyView({ problem: 'signed-out' })).toEqual({ line: 'Sign in to GitHub to create a repository for this app.', main: 'sign-in', other: true })
    expect(notReadyView({ problem: 'expired' })).toEqual({ line: 'Your GitHub sign-in has expired.', main: 'sign-in', other: true })
    expect(notReadyView({ problem: 'missing' })).toEqual({ line: 'Sharing to GitHub needs the GitHub CLI.', main: 'install', other: true })
    expect(notReadyView({ problem: 'missing', page: 'https://cli.github.com' })).toMatchObject({ main: 'page', other: true })
    expect(notReadyView({ problem: 'offline' })).toEqual({ line: 'You are offline.', main: 'again', other: false })
  })
})

describe('reading the account again', () => {
  const signedOut = { problem: 'signed-out' as const }
  const offline = { problem: 'offline' as const }

  it('only while GitHub stands in the way', () => {
    expect(needsRecheck(signedOut, null)).toBe(true)
    expect(needsRecheck(owners, { problem: 'access' })).toBe(true)
    expect(needsRecheck(owners, { problem: 'offline' })).toBe(true)
    expect(needsRecheck(owners, { problem: 'refused' })).toBe(false)
    expect(needsRecheck(owners, null)).toBe(false)
  })

  it('signed in from the sign-in screen: the new repository is filled in', () => {
    expect(afterRecheck(signedOut, owners, null)).toEqual({ fill: true, clear: false })
    expect(afterRecheck(signedOut, signedOut, null)).toEqual({ fill: false, clear: false })
  })

  it('an access error clears when the account appeared or changed, not when it is the same', () => {
    expect(afterRecheck(signedOut, owners, { problem: 'access' })).toEqual({ fill: true, clear: true })
    expect(afterRecheck(owners, { ...owners, login: 'maya-work' }, { problem: 'access' })).toEqual({ fill: false, clear: true })
    expect(afterRecheck(owners, owners, { problem: 'access' })).toEqual({ fill: false, clear: false })
  })

  it('a sign-in renewed for the same account clears an expired or signed-out error', () => {
    expect(afterRecheck(owners, owners, { problem: 'access', cause: 'expired' })).toEqual({ fill: false, clear: true })
    expect(afterRecheck({ problem: 'missing' }, owners, { problem: 'access', cause: 'gh-missing' })).toEqual({ fill: true, clear: true })
    expect(afterRecheck(owners, { problem: 'expired' }, { problem: 'access', cause: 'expired' })).toEqual({ fill: false, clear: false })
    expect(afterRecheck(owners, owners, { problem: 'access', cause: 'read-only' })).toEqual({ fill: false, clear: false })
  })

  it('the GitHub CLI missing, then installed but signed out: the error becomes the sign-in', () => {
    const missing = { problem: 'access', cause: 'gh-missing' }
    // Share, on an existing repository: the owners were missing too.
    expect(afterRecheck({ problem: 'missing' }, signedOut, missing)).toEqual({ fill: false, clear: false, cause: 'signed-out' })
    expect(afterRecheck({ problem: 'missing' }, { problem: 'expired' }, missing)).toEqual({ fill: false, clear: false, cause: 'expired' })
    // Still missing: nothing moves.
    expect(afterRecheck({ problem: 'missing' }, { problem: 'missing' }, missing)).toEqual({ fill: false, clear: false })
    // Then signed in: cleared.
    expect(afterRecheck(signedOut, owners, { problem: 'access', cause: 'signed-out' })).toEqual({ fill: true, clear: true })
  })

  it('Publish, which keeps no owners: the same steps, from install to sign-in to "What’s new"', () => {
    const missing = { problem: 'access', cause: 'gh-missing' }
    const next = afterRecheck(undefined, signedOut, missing)
    expect(next).toEqual({ fill: false, clear: false, cause: 'signed-out' })
    expect(problemView(access({ cause: next.cause }), 'publish')).toMatchObject({ line: 'Sign in to GitHub to publish to acme/renshi-apps. Nothing was changed.', main: 'sign-in' })
    expect(afterRecheck(undefined, owners, { problem: 'access', cause: 'signed-out' }).clear).toBe(true)
    expect(afterRecheck(undefined, owners, { problem: 'access', cause: 'expired' }).clear).toBe(true)
  })

  it('an offline error clears once the network is back', () => {
    expect(afterRecheck(owners, owners, { problem: 'offline' })).toEqual({ fill: false, clear: true })
    expect(afterRecheck(owners, offline, { problem: 'offline' })).toEqual({ fill: false, clear: false })
    expect(afterRecheck(offline, owners, null)).toEqual({ fill: true, clear: false })
  })
})

describe('fixPrompt', () => {
  it('hands the refusal to the agent, the ask after a list on its own line', () => {
    expect(fixPrompt('share', 'Odoo Helpdesk', 'src/server/odoo.ts contains the value of ODOO_API_KEY.')).toBe(
      'Sharing Odoo Helpdesk was refused: src/server/odoo.ts contains the value of ODOO_API_KEY. Fix it so the app can be shared.'
    )
    expect(fixPrompt('publish', 'X', 'Its skills need fixing:\n- a')).toBe('Publishing X was refused: Its skills need fixing:\n- a\nFix it so the app can be published.')
  })
})
