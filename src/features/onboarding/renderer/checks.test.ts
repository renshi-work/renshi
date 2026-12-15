import { describe, expect, it } from 'vitest'
import type { ProviderStatus } from '../../agents/shared'
import type { SystemChecks } from '../shared'
import { agentReady, gatePasses, setupComplete } from './checks'

const agent = (id: ProviderStatus['id'], installed: boolean, loggedIn?: boolean): ProviderStatus => ({
  id,
  installed,
  loggedIn,
  detail: '',
  connection: 'cli',
  secrets: []
})

const checks = (gitOk: boolean, agents: ProviderStatus[]): SystemChecks => ({
  git: { ok: gitOk, install: '' },
  agents,
  install: { claude: '', codex: '', copilot: '', deepseek: '' },
  gh: { installed: false, install: '' },
  node: true
})

describe('setup checks', () => {
  it('an agent is ready once installed and not signed out', () => {
    expect(agentReady(checks(true, [agent('claude', true)]))).toBe(true)
    expect(agentReady(checks(true, [agent('claude', true, false), agent('codex', false)]))).toBe(false)
    expect(agentReady(checks(true, []))).toBe(false)
  })

  it('setup is complete with git and one ready agent', () => {
    expect(setupComplete(checks(true, [agent('codex', true, true)]))).toBe(true)
    expect(setupComplete(checks(false, [agent('codex', true, true)]))).toBe(false)
    expect(setupComplete(checks(true, [agent('codex', false)]))).toBe(false)
  })

  it('an only agent that needs an update shows the app, where its chats say so, and does not end the setup', () => {
    const old = checks(true, [{ ...agent('claude', true), outdated: 'agent' }, agent('codex', false)])
    expect(gatePasses(old)).toBe(true)
    expect(setupComplete(old)).toBe(false)
    expect(gatePasses({ ...old, git: { ok: false, install: '' } })).toBe(false)
    expect(gatePasses(checks(true, [agent('claude', true, false), agent('codex', false)]))).toBe(false)
    expect(gatePasses(checks(true, [agent('codex', true, true)]))).toBe(true)
  })
})
