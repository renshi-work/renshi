import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { DEFAULT_CONNECTIONS } from '../../shared'
import { connectionFingerprint } from '../connections'
import { configureAgents, type AgentsHost } from '../host'
import { codexAccount, codexChatgptTokens, codexWorkspace, noteCodexWorkspace } from './account'

const home = mkdtempSync(join(tmpdir(), 'renshi-codex-account-'))
afterAll(() => rmSync(home, { recursive: true, force: true }))
const connections = structuredClone(DEFAULT_CONNECTIONS)
configureAgents({
  settings: () => ({ connections }),
  onSettingsChange: () => {},
  agentEnv: () => ({ CODEX_HOME: home }),
  secrets: { get: () => undefined, set: () => {}, ids: () => [], unreadable: () => [] }
} as unknown as AgentsHost)

const save = (auth: object) => writeFileSync(join(home, 'auth.json'), JSON.stringify(auth))
const token = (workspace: string, plan: string, email?: string) =>
  `h.${Buffer.from(JSON.stringify({ email, 'https://api.openai.com/auth': { chatgpt_account_id: workspace, chatgpt_plan_type: plan } })).toString('base64url')}.s`

describe('the account Codex is signed in to', () => {
  it('is read from its sign-in', () => {
    save({ auth_mode: 'chatgpt', tokens: { id_token: token('ws-1', 'plus', 'a@b.c'), access_token: token('ws-1', 'plus'), account_id: 'ws-1' } })
    expect(codexAccount()).toEqual({ auth: 'ChatGPT login', email: 'a@b.c', plan: 'Plus', workspace: 'ws-1' })
  })

  it('has the plan of the workspace just switched to, though its id token is of the old one', () => {
    save({ auth_mode: 'chatgpt', tokens: { id_token: token('ws-1', 'plus', 'a@b.c'), access_token: token('ws-2', 'business'), account_id: 'ws-2' } })
    expect(codexAccount()).toMatchObject({ plan: 'Business', workspace: 'ws-2' })
  })

  it('gives the ChatGPT tokens of a ChatGPT sign-in only', () => {
    save({ auth_mode: 'chatgpt', tokens: { id_token: token('ws-1', 'plus'), access_token: 'at', account_id: 'ws-2' } })
    expect(codexChatgptTokens()).toEqual({ accessToken: 'at', accountId: 'ws-2' })
    save({ auth_mode: 'chatgpt', tokens: { access_token: token('ws-3', 'team') } })
    expect(codexChatgptTokens()).toEqual({ accessToken: token('ws-3', 'team'), accountId: 'ws-3' })
    save({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk', tokens: { access_token: 'at', account_id: 'ws-2' } })
    expect(codexChatgptTokens()).toBeUndefined()
    rmSync(join(home, 'auth.json'))
    expect(codexChatgptTokens()).toBeUndefined()
  })

  it('has no workspace on an API key, and the one Codex told when its sign-in is elsewhere', () => {
    noteCodexWorkspace('ws-9')
    save({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk' })
    expect(codexAccount()).toMatchObject({ auth: 'API key' })
    expect(codexWorkspace()).toBeUndefined()
    rmSync(join(home, 'auth.json'))
    expect(codexWorkspace()).toBe('ws-9')
    noteCodexWorkspace(undefined)
  })

  it('makes another connection of another workspace on Codex’s own sign-in only, so chats and model lists follow', () => {
    const prints = (method: string) => {
      connections.codex = { method, values: {}, models: {} }
      return ['ws-1', 'ws-2'].map((id) => {
        save({ auth_mode: 'chatgpt', tokens: { id_token: token(id, 'plus'), account_id: id } })
        return connectionFingerprint('codex')
      })
    }
    const own = prints(DEFAULT_CONNECTIONS.codex.method)
    expect(own[0]).not.toBe(own[1])
    const key = prints('api-key')
    expect(key[0]).toBe(key[1])
  })
})
