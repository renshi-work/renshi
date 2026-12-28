import { beforeEach, describe, expect, it, vi } from 'vitest'

type SignIn = { login: string } | { problem: 'missing' | 'signed-out' | 'expired' | 'offline' }
const github = vi.hoisted(() => ({ signIn: { problem: 'signed-out' } as SignIn, access: undefined as 'push' | 'read' | 'none' | 'expired' | undefined, refreshed: [] as boolean[] }))
vi.mock('../../../../main/platform/git', async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  githubSignIn: async (refresh?: boolean) => {
    github.refreshed.push(!!refresh)
    return github.signIn
  },
  githubRepoAccess: async () => github.access
}))

const { gitMissing, hostOf, hostRefusal, hostWords, problemOf } = await import('./problems')

const onGithub = { id: 'acme.renshi-apps', name: 'acme/renshi-apps', github: 'acme/renshi-apps', url: 'https://github.com/acme/renshi-apps.git' }
const elsewhere = { id: 'git_git.acme.dev_tools_renshi-apps', name: 'git.acme.dev:tools/renshi-apps', url: 'git@git.acme.dev:tools/renshi-apps.git' }
const notFound = new Error("remote: Repository not found.\nfatal: repository 'https://github.com/acme/renshi-apps.git/' not found")

const signedIn = { login: 'maya-chen' }

beforeEach(() => {
  github.signIn = { problem: 'signed-out' }
  github.access = undefined
  github.refreshed = []
})

describe('problemOf', () => {
  it('on GitHub with nobody signed in: signed out', async () => {
    expect(await problemOf(notFound, onGithub)).toMatchObject({ problem: 'access', name: 'acme/renshi-apps', github: true, cause: 'signed-out', details: notFound.message })
  })

  it('reads the sign-in afresh: one that expired since the login was cached is expired', async () => {
    github.signIn = { problem: 'expired' }
    expect(await problemOf(new Error('remote: Invalid username or token.\nfatal: Authentication failed'), onGithub)).toMatchObject({ cause: 'expired' })
    expect(github.refreshed).toEqual([true])
  })

  it('a sign-in GitHub no longer takes when it is asked about the repository: expired, not "cannot write"', async () => {
    github.signIn = signedIn
    github.access = 'expired'
    expect(await problemOf(notFound, onGithub)).toMatchObject({ login: 'maya-chen', cause: 'expired' })
  })

  it('the GitHub CLI missing: its own cause, never "sign in"', async () => {
    github.signIn = { problem: 'missing' }
    const problem = await problemOf(notFound, onGithub)
    expect(problem).toMatchObject({ problem: 'access', cause: 'gh-missing' })
  })

  it('gh offline: offline', async () => {
    github.signIn = { problem: 'offline' }
    expect(await problemOf(notFound, onGithub)).toEqual({ problem: 'offline' })
  })

  it('on GitHub, signed in: no such repository, or one the account can only read', async () => {
    github.signIn = signedIn
    github.access = 'none'
    expect(await problemOf(notFound, onGithub)).toMatchObject({ problem: 'access', login: 'maya-chen', cause: 'not-found' })
    github.access = 'read'
    expect(await problemOf(new Error('remote: Permission to acme/renshi-apps.git denied to maya-chen.'), onGithub)).toMatchObject({ login: 'maya-chen', cause: 'read-only' })
  })

  it('on GitHub, when its API does not answer: no cause', async () => {
    github.signIn = signedIn
    const problem = await problemOf(notFound, onGithub)
    expect(problem).toMatchObject({ problem: 'access', login: 'maya-chen' })
    expect(problem).not.toHaveProperty('cause')
  })

  it('on another host: its name and Git’s words', async () => {
    const err = new Error('git@git.acme.dev: Permission denied (publickey).\nfatal: Could not read from remote repository.')
    expect(await problemOf(err, elsewhere)).toEqual({ problem: 'access', name: elsewhere.name, github: false, host: 'git.acme.dev', details: err.message })
  })

  it('no network wins over access', async () => {
    expect(await problemOf(new Error("fatal: unable to access 'https://github.com/acme/x.git/': Could not resolve host: github.com (not found)"), onGithub)).toEqual({ problem: 'offline' })
    expect(await problemOf(new Error('dial tcp: lookup api.github.com: no such host'), onGithub)).toEqual({ problem: 'offline' })
  })

  it('a missing git is no access problem', async () => {
    expect(await problemOf(new Error('spawn git ENOENT: no such file or directory'), onGithub)).toBeUndefined()
  })
})

describe('hostOf', () => {
  it('reads the host of every kind of address, none for a folder', () => {
    expect(hostOf('git@git.acme.dev:tools/renshi-apps.git')).toBe('git.acme.dev')
    expect(hostOf('https://gitlab.com/acme/apps.git')).toBe('gitlab.com')
    expect(hostOf('ssh://git@git.acme.dev:2222/tools/apps.git')).toBe('git.acme.dev')
    expect(hostOf('file:///tmp/apps')).toBeUndefined()
  })
})

const pushError = (...remote: string[]) => new Error([...remote.map((line) => `remote: ${line}`), ' ! [remote rejected] HEAD -> main (pre-receive hook declined)', "error: failed to push some refs to 'x'"].join('\n'))

describe('hostRefusal', () => {
  it('a protected main branch', () => {
    const refused = hostRefusal(pushError('error: GH006: Protected branch update failed for refs/heads/main.', 'error: Changes must be made through a pull request.'), onGithub)
    expect(refused.message).toBe('acme/renshi-apps does not take changes straight to its main branch. Ask its owner to allow it, or share to another repository.')
    expect(refused.details).toBe('GH006: Protected branch update failed for refs/heads/main.\nChanges must be made through a pull request.')
    expect(refused).not.toHaveProperty('fix')
  })

  it('a protected main branch, in Publish: no other repository to go to', () => {
    expect(hostRefusal(pushError('error: GH006: Protected branch update failed for refs/heads/main.'), onGithub, 'publish').message).toBe(
      'acme/renshi-apps does not take changes straight to its main branch. Ask its owner to allow it.'
    )
  })

  it('a secret GitHub found, for the agent to take out', () => {
    const refused = hostRefusal(pushError('error: GH013: Repository rule violations found for refs/heads/main.', '- Push cannot contain secrets'), onGithub)
    expect(refused).toMatchObject({ message: 'GitHub found a secret in the app’s files.', fix: 'GitHub found a secret in the app’s files.' })
    expect(refused.details).toContain('GH013')
  })

  it('a ruleset alone is no specific claim', () => {
    expect(hostRefusal(pushError('error: GH013: Repository rule violations found for refs/heads/main.', '- Cannot update this protected ref.'), onGithub).message).toBe('GitHub refused the app.')
  })

  it('a file too large', () => {
    const refused = hostRefusal(pushError('error: GH001: Large files detected.', 'error: File data.bin is 120.00 MB; this exceeds GitHub\'s file size limit of 100.00 MB'), onGithub)
    expect(refused).toMatchObject({ message: 'GitHub takes no file over 100 MB, and the app has one.', fix: 'GitHub takes no file over 100 MB, and the app has one.' })
  })

  it('any other refusal names the host, with its words', () => {
    const refused = hostRefusal(pushError('pre-receive hook declined: commits must be signed'), elsewhere)
    expect(refused).toEqual({ message: 'git.acme.dev refused the app.', details: 'pre-receive hook declined: commits must be signed' })
    expect(hostRefusal(new Error('error: failed to push some refs'), onGithub)).toEqual({ message: 'GitHub refused the app.', details: 'failed to push some refs' })
  })
})

describe('hostWords', () => {
  it('keeps every line the host printed', () => {
    expect(hostWords(pushError('error: GH006: Protected branch update failed.', 'error: Changes must be made through a pull request.'))).toBe('GH006: Protected branch update failed. Changes must be made through a pull request.')
  })

  it('else the push’s reason', () => {
    expect(hostWords(new Error(' ! [rejected] main -> main (fetch first)'))).toBe('fetch first')
  })
})

describe('gitMissing', () => {
  it('tells git not found from any other failure', () => {
    expect(gitMissing(new Error('spawn /usr/bin/git ENOENT', { cause: Object.assign(new Error('x'), { code: 'ENOENT' }) }))).toBe(true)
    expect(gitMissing(new Error('spawn git ENOENT'))).toBe(true)
    expect(gitMissing(notFound)).toBe(false)
  })
})
