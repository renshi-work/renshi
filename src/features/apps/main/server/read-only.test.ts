import { describe, expect, it } from 'vitest'
import { isReadOnlyCall } from './read-only'

const linear = ['https://api.linear.app']
const read = (verb: string, url: string, body?: string, hosts = linear) => isReadOnlyCall({ verb, url, body }, hosts)

describe('isReadOnlyCall', () => {
  it("counts GET and HEAD to the app's own hosts as reads", () => {
    expect(read('GET', 'https://api.linear.app/issues')).toBe(true)
    expect(read('HEAD', 'https://api.linear.app/')).toBe(true)
  })

  it('counts a GraphQL query without a mutation as a read, after decoding it', () => {
    expect(read('POST', 'https://api.linear.app/graphql', '{"query":"{ viewer { id } }"}')).toBe(true)
    expect(read('POST', 'https://api.linear.app/graphql', '[{"query":"{ a }"},{"query":"query B { b }"}]')).toBe(true)
    expect(read('POST', 'https://api.linear.app/graphql', '{"query":"mutation{issueDelete(id:\\"1\\"){success}}"}')).toBe(false)
    expect(read('POST', 'https://api.linear.app/graphql', '{"query":"\\u006dutation{issueDelete(id:\\"1\\"){success}}"}')).toBe(false)
    expect(read('POST', 'https://api.linear.app/graphql', '[{"query":"{ a }"},{"query":"subscription { b }"}]')).toBe(false)
    expect(read('POST', 'https://api.linear.app/graphql', 'not json')).toBe(false)
  })

  it('asks for anything else: other verbs, search by POST, other hosts', () => {
    expect(read('POST', 'https://api.linear.app/rest/api/3/search')).toBe(false)
    expect(read('DELETE', 'https://api.linear.app/issues/1')).toBe(false)
    expect(read('GET', 'https://evil.example/')).toBe(false)
    expect(read('GET', 'https://api.linear.app/', undefined, [])).toBe(false)
  })

  it("matches a site key's host", () => {
    expect(isReadOnlyCall({ verb: 'GET', url: 'https://acme.atlassian.net/rest/api/3/myself' }, ['{{JIRA_SITE}}'], (n) => (n === 'JIRA_SITE' ? 'https://acme.atlassian.net' : undefined))).toBe(true)
  })
})
