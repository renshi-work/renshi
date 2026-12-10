import { describe, expect, it } from 'vitest'
import { parsePullRequest, pullRequestFailure, pullRequestStateOf } from './pr'

describe('reading the pull request', () => {
  it('keeps the pull request and reduces each check to pass, fail, pending or skipped', () => {
    const out = JSON.stringify({
      number: 42,
      url: 'https://github.com/acme/shop/pull/42',
      title: 'Checkout flow',
      state: 'OPEN',
      isDraft: false,
      mergeable: 'MERGEABLE',
      reviewDecision: 'REVIEW_REQUIRED',
      baseRefName: 'main',
      statusCheckRollup: [
        { __typename: 'CheckRun', name: 'test', workflowName: 'CI', status: 'COMPLETED', conclusion: 'SUCCESS', detailsUrl: 'https://ci/1' },
        { __typename: 'CheckRun', name: 'lint', status: 'COMPLETED', conclusion: 'FAILURE' },
        { __typename: 'CheckRun', name: 'e2e', status: 'IN_PROGRESS' },
        { __typename: 'CheckRun', name: 'docs', status: 'COMPLETED', conclusion: 'SKIPPED' },
        { __typename: 'StatusContext', context: 'deploy/preview', state: 'PENDING', targetUrl: 'https://preview' },
        { __typename: 'StatusContext', state: 'ERROR' }
      ]
    })
    const pr = parsePullRequest(out)
    expect(pr).toMatchObject({ number: 42, state: 'OPEN', baseRefName: 'main' })
    expect(pr).not.toHaveProperty('statusCheckRollup')
    expect(pr.checks).toEqual([
      { name: 'test', workflow: 'CI', state: 'pass', url: 'https://ci/1' },
      { name: 'lint', workflow: undefined, state: 'fail', url: undefined },
      { name: 'e2e', workflow: undefined, state: 'pending', url: undefined },
      { name: 'docs', workflow: undefined, state: 'skipped', url: undefined },
      { name: 'deploy/preview', workflow: undefined, state: 'pending', url: 'https://preview' },
      { name: 'Check', workflow: undefined, state: 'fail', url: undefined }
    ])
  })

  it('tells no pull request yet from why none can be shown', () => {
    expect(pullRequestFailure('no pull requests found for branch "x"')).toEqual({ pr: null })
    expect(pullRequestFailure('none of the git remotes configured for this repository point to a known GitHub host')).toEqual({ pr: null, unavailable: 'no-github' })
    expect(pullRequestFailure('The GitHub CLI (gh) is not installed.')).toMatchObject({ pr: null, unavailable: 'no-gh' })
    expect(pullRequestFailure('To get started with GitHub CLI, please run:  gh auth login')).toEqual({
      pr: null,
      unavailable: 'no-auth',
      error: 'Run "gh auth login" in a terminal to see pull requests.'
    })
    expect(pullRequestFailure('HTTP 502')).toEqual({ pr: null, error: 'HTTP 502' })
  })
})

describe('pullRequestStateOf', () => {
  const pr = (state: 'OPEN' | 'CLOSED' | 'MERGED') => ({ pr: { state } as never })
  it("keeps gh's state, null without a pull request, nothing when it cannot be known", () => {
    expect(pullRequestStateOf(pr('MERGED'))).toBe('merged')
    expect(pullRequestStateOf(pr('CLOSED'))).toBe('closed')
    expect(pullRequestStateOf(pr('OPEN'))).toBe('open')
    expect(pullRequestStateOf({ pr: null })).toBeNull()
    expect(pullRequestStateOf({ pr: null, unavailable: 'no-auth' })).toBeUndefined()
    expect(pullRequestStateOf({ pr: null, error: 'offline' })).toBeUndefined()
  })
})
