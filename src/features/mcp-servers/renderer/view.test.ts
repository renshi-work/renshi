import { describe as group, expect, it } from 'vitest'
import type { McpServerRow, McpStatus } from '../shared'
import { describe, destinationOf, iconOf, inOrder, letterName, matching, nowSeen, openFailure, statusOf, whileChecking } from './view'

const row = (name: string, status: McpStatus, extra: Partial<McpServerRow> = {}): McpServerRow => ({ id: `own:${name}`, name, owner: 'own', status, ...extra })

group('a row', () => {
  it('says each status in a word, with a glyph only where something is known', () => {
    const all: McpStatus[] = ['connected', 'used', 'checking', 'needs-sign-in', 'failed', 'not-used', 'key-refused', 'unreachable', 'missing', 'unknown']
    expect(all.map((status) => Object.values(statusOf({ status })).join(' / '))).toEqual([
      'Connected / ok', 'Used / ok', 'Checking', 'Needs sign-in / warning', 'Failed / failed', 'Not used', 'Key refused / warning', 'Unreachable / failed', 'Missing', ''
    ])
    expect([0, 1, 2].map((tools) => statusOf({ status: 'connected', tools }).word)).toEqual(['0 tools', '1 tool', '2 tools'])
  })

  it('says where its click goes', () => {
    expect(destinationOf({ kind: 'claude.ai' })).toEqual({ word: 'Open claude.ai', leaves: true })
    expect(destinationOf({ kind: 'sign-in' })).toEqual({ word: 'Sign in', leaves: true })
    expect(destinationOf({ kind: 'agent-file', name: '.claude.json' })).toEqual({ word: 'Open .claude.json', leaves: true })
    expect(destinationOf({ kind: 'project-file', name: '.mcp.json', path: '.mcp.json' })).toEqual({ word: 'Open .mcp.json', leaves: false })
    expect(destinationOf({ kind: 'app', installation: 'i' })).toEqual({ word: 'Open in Settings', leaves: false })
    expect(openFailure(row('github', 'needs-sign-in', { place: { kind: 'sign-in' } }))).toBe('Could not sign in to github')
    expect(openFailure(row('x', 'connected', { place: { kind: 'agent-file', name: 'config.toml' } }))).toBe('Could not open config.toml')
  })

  it('reads its card to a screen reader', () => {
    const place = { kind: 'project-file', name: '.mcp.json', path: '.mcp.json' } as const
    expect(describe(row('pg', 'failed', { reason: 'Failed. Not found: pg-mcp', where: 'pg-mcp · .mcp.json in the project', place }))).toBe(
      'Failed. Not found: pg-mcp. pg-mcp · .mcp.json in the project. Open .mcp.json'
    )
    expect(describe(row('wiki', 'needs-sign-in', { reason: 'Needs sign-in', where: 'Set by your organization' }))).toBe('Needs sign-in. Set by your organization')
    expect(describe(row('x', 'connected'))).toBe('')
  })

  it('has the letter of its service', () => {
    expect(['claude.ai Sentry', 'github', '@org/pg', 'claude.ai'].map((n) => letterName(n)[0])).toEqual(['S', 'g', 'o', 'c'])
  })

  it('of the user reads "Checking" during a check when it is not connected; nothing else moves', () => {
    const rows = [row('a', 'failed', { reason: 'Failed' }), row('b', 'connected'), row('c', 'unknown'), row('d', 'key-refused', { owner: 'app' })]
    expect(whileChecking(rows).map((r) => r.status)).toEqual(['checking', 'connected', 'unknown', 'key-refused'])
    expect(whileChecking(rows)[0].reason).toBeUndefined()
  })
})

group('the list', () => {
  it('finds by name, every word', () => {
    const rows = [row('claude.ai Linear', 'connected'), row('claude.ai Notion', 'connected')]
    expect(matching(rows, ' CLAUDE lin').map((r) => r.name)).toEqual(['claude.ai Linear'])
    expect(matching(rows, '')).toHaveLength(2)
  })

  it('keeps the order it opened in', () => {
    expect(inOrder([row('new', 'failed'), row('b', 'failed'), row('a', 'connected')], ['own:a', 'own:b']).map((r) => r.name)).toEqual(['a', 'b', 'new'])
  })
})

group('the icon', () => {
  const signIn = row('a', 'needs-sign-in')
  const failed = row('b', 'failed')

  it('has an amber dot for a sign-in, a red one when a server failed too', () => {
    expect(iconOf([signIn], 'claude', [])).toEqual({ dot: 'warning', label: 'MCP servers, 1 needs sign-in' })
    expect(iconOf([signIn, row('c', 'needs-sign-in'), failed], 'claude', [])).toEqual({ dot: 'failed', label: 'MCP servers, 1 failed, 2 need sign-in' })
    expect(iconOf([row('x', 'key-refused')], 'claude', [])).toEqual({ dot: 'warning', label: 'MCP servers, 1 key refused' })
  })

  it('has none for what is fine, unknown or a mere state', () => {
    for (const status of ['connected', 'used', 'checking', 'not-used', 'missing', 'unknown'] as const) expect(iconOf([row('a', status)], 'claude', [])).toEqual({ label: 'MCP servers' })
  })

  it('loses it once the list was opened, until a new problem', () => {
    const seen = nowSeen([], 'claude', [signIn], true)
    expect(iconOf([signIn], 'claude', seen).dot).toBeUndefined()
    expect(iconOf([signIn, failed], 'claude', seen).dot).toBe('failed')
    expect(iconOf([row('a', 'failed')], 'claude', seen).dot).toBe('failed')
    expect(iconOf([signIn], 'codex', seen).dot).toBe('warning')
    // Nothing changes while it is not open, nor for a problem already seen.
    expect(nowSeen(seen, 'claude', [signIn, failed], false)).toBe(seen)
    expect(nowSeen(seen, 'claude', [signIn], true)).toBe(seen)
  })

  it('comes back when a server that worked again has a problem', () => {
    const seen = nowSeen([], 'claude', [signIn], true)
    const worked = nowSeen(seen, 'claude', [row('a', 'connected')], false)
    expect(worked).toEqual([])
    expect(iconOf([signIn], 'claude', worked).dot).toBe('warning')
  })
})
