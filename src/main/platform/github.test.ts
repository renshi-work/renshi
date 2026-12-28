import { describe, expect, it, vi } from 'vitest'
import type * as Platform from './index'

vi.mock('./index', async (actual) => ({ ...(await actual<typeof Platform>()), adoptUserPath: async () => {}, findOnPath: async () => undefined }))

const { ghProblem, githubSignIn, githubUser } = await import('./git')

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
