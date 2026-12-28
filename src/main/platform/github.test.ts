import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type * as Platform from './index'

vi.mock('./index', async (actual) => ({ ...(await actual<typeof Platform>()), adoptUserPath: async () => {}, findOnPath: async () => undefined }))

const { ghProblem, githubRepoAccess, githubSignIn, githubUser } = await import('./git')

describe('ghProblem', () => {
  it('tells a signed-out gh', () => {
    expect(ghProblem('To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.')).toBe('signed-out')
  })

  it('tells a sign-in that expired or was revoked', () => {
    expect(ghProblem('gh: Bad credentials (HTTP 401)')).toBe('expired')
    expect(ghProblem('HTTP 401: Bad credentials (https://api.github.com/user)\nTry authenticating with:  gh auth login')).toBe('expired')
  })

  it("tells no network, in Go's words", () => {
    expect(ghProblem('Get "https://api.github.com/user": proxyconnect tcp: dial tcp 127.0.0.1:9: connect: connection refused')).toBe('offline')
    expect(ghProblem('Get "https://api.github.com/user": dial tcp: lookup api.github.com: no such host')).toBe('offline')
    expect(ghProblem('Get "https://api.github.com/user": dial tcp 140.82.121.6:443: i/o timeout')).toBe('offline')
    expect(ghProblem('net/http: TLS handshake timeout')).toBe('offline')
  })

  it('takes anything else for signed out', () => {
    expect(ghProblem('something went wrong')).toBe('signed-out')
  })
})

describe('githubSignIn', () => {
  it('says gh is missing when it is not on the PATH', async () => {
    await expect(githubSignIn(true)).resolves.toEqual({ problem: 'missing' })
    await expect(githubUser()).resolves.toBeNull()
  })
})

describe.skipIf(process.platform === 'win32')('githubRepoAccess', () => {
  // A gh that answers as GitHub does, first on the PATH.
  const bin = mkdtempSync(join(tmpdir(), 'renshi-fake-gh-'))
  const path = process.env.PATH
  afterAll(() => {
    process.env.PATH = path
    rmSync(bin, { recursive: true, force: true })
  })
  const answer = (script: string) => {
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\n${script}\n`)
    chmodSync(join(bin, 'gh'), 0o755)
    process.env.PATH = `${bin}${delimiter}${path}`
  }

  it('tells push, read, no such repository and a sign-in GitHub no longer takes', async () => {
    answer('echo true')
    expect(await githubRepoAccess('acme/apps')).toBe('push')
    answer('echo false')
    expect(await githubRepoAccess('acme/apps')).toBe('read')
    answer('echo "gh: Not Found (HTTP 404)" >&2; exit 1')
    expect(await githubRepoAccess('acme/apps')).toBe('none')
    answer('echo "gh: Bad credentials (HTTP 401)" >&2; exit 1')
    expect(await githubRepoAccess('acme/apps')).toBe('expired')
    answer('echo "gh: Server Error (HTTP 502)" >&2; exit 1')
    expect(await githubRepoAccess('acme/apps')).toBeUndefined()
  })
})
