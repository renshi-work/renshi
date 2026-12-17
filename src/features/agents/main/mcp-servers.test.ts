import { describe, expect, it, vi } from 'vitest'
import { APP_SERVER_TIMEOUT_S, CONNECTOR_TIMEOUT_S, type AppServer } from '../../../shared/core/app-servers'

// Only the pure parts run: no agent process is started.
vi.mock('@openai/codex-sdk', () => ({ Codex: class {} }))
vi.mock('@microsoft/copilot-sdk', () => ({ CopilotClient: class {}, RuntimeConnection: {} }))
vi.mock('electron', () => ({ app: { getPath: () => '/tmp/renshi-test', isPackaged: false }, clipboard: {}, nativeImage: {} }))

const { MCP_TOKEN_VAR, codexMcpServers } = await import('./codex')
const { copilotMcpServers } = await import('./copilot')
const { claudeMcpServers } = await import('./claude')

const servers: Record<AppServer, string> = { playwright: 'http://x/browser', qa: 'http://x/report', settings: 'http://x/settings' }
const connectors = { servers: [{ name: 'linear', url: 'http://x/apps/1/linear' }], exclude: [] }

describe("the app's MCP servers", () => {
  it('give Codex (seconds) and Copilot (milliseconds) the same timeouts, from one table', () => {
    const codex = codexMcpServers(servers, connectors, '')
    const copilot = copilotMcpServers(servers, connectors)
    for (const name of Object.keys(servers) as AppServer[]) {
      const seconds = APP_SERVER_TIMEOUT_S[name]
      expect(codex[name]).toMatchObject({ url: servers[name] })
      expect(copilot[name]).toMatchObject({ url: servers[name] })
      expect((codex[name] as { tool_timeout_sec?: number }).tool_timeout_sec).toBe(seconds)
      expect(copilot[name].timeout).toBe(seconds === undefined ? undefined : seconds * 1000)
    }
    expect(codex.linear).toMatchObject({ tool_timeout_sec: CONNECTOR_TIMEOUT_S })
    expect(copilot.linear).toMatchObject({ timeout: CONNECTOR_TIMEOUT_S * 1000 })
  })

  // `codex exec`'s arguments (its `-c` overrides) can be read by other processes: the chat's token never goes there.
  it('give Codex the URLs without the chat’s token, which it sends from a variable kept out of its shell', () => {
    const token = '0123456789abcdef0123456789abcdef' // gitleaks:allow (fake token)
    const withToken = (path: string) => `http://127.0.0.1:5/mcp/${token}/s1/c1/${path}`
    const codex = codexMcpServers({ qa: withToken('report'), settings: withToken('settings') }, { servers: [{ name: 'linear', url: withToken('app/i1/linear') }], exclude: [] }, token)
    expect(JSON.stringify(codex)).not.toContain(token)
    expect(codex.qa).toMatchObject({ url: 'http://127.0.0.1:5/mcp/s1/c1/report', bearer_token_env_var: MCP_TOKEN_VAR })
    expect(codex.settings).toMatchObject({ url: 'http://127.0.0.1:5/mcp/s1/c1/settings', bearer_token_env_var: MCP_TOKEN_VAR })
    expect(codex.linear).toMatchObject({ url: 'http://127.0.0.1:5/mcp/s1/c1/app/i1/linear', bearer_token_env_var: MCP_TOKEN_VAR })
  })

  // Claude Code drops an HTTP server's call after 60 s without a response unless the server has a longer `timeout`
  // (ms): a question the tool asks the user (a settings change, an app connector's Ask tool) was lost after a minute.
  it('give Claude Code the same timeouts, in milliseconds, per server', () => {
    const claude = claudeMcpServers(servers, connectors)
    for (const name of Object.keys(servers) as AppServer[]) {
      const seconds = APP_SERVER_TIMEOUT_S[name]
      expect(claude[name]).toMatchObject({ type: 'http', url: servers[name] })
      expect((claude[name] as { timeout?: number }).timeout).toBe(seconds === undefined ? undefined : seconds * 1000)
    }
    expect(claude.linear).toMatchObject({ type: 'http', url: connectors.servers[0].url, timeout: CONNECTOR_TIMEOUT_S * 1000 })
    // The browser and report tools load up front; the settings tools and connectors are deferred.
    expect(claude.playwright).toMatchObject({ alwaysLoad: true })
    expect(claude.qa).toMatchObject({ alwaysLoad: true })
    expect(claude.settings).not.toHaveProperty('alwaysLoad')
    expect(claude.linear).not.toHaveProperty('alwaysLoad')
  })

  // An app's own server that says `always` (Testing's): its tools are on hand from the start, not behind a search.
  it("load an app's server that says always up front, in the agents that can (Codex and DeepSeek cannot say it per server)", () => {
    const always = { servers: [...connectors.servers, { name: 'testing_tests', url: 'http://x/apps/2/tests', always: true }], exclude: [] }
    expect(claudeMcpServers(servers, always).testing_tests).toMatchObject({ alwaysLoad: true, timeout: CONNECTOR_TIMEOUT_S * 1000 })
    expect(claudeMcpServers(servers, always).linear).not.toHaveProperty('alwaysLoad')
    expect(copilotMcpServers(servers, always).testing_tests).toMatchObject({ deferTools: 'never' })
    expect(copilotMcpServers(servers, always).linear).not.toHaveProperty('deferTools')
    expect(codexMcpServers(servers, always, '').testing_tests).toMatchObject({ url: 'http://x/apps/2/tests' })
  })

  // The qa server's tools that ask the user (call_app_api, check_app's keys, an Ask identity) wait as long as the settings ones.
  it('keep the waits the tools need: qa, settings and connectors 900 s, the browser the agent default', () => {
    expect(APP_SERVER_TIMEOUT_S).toEqual({ playwright: undefined, qa: 900, settings: 900 })
    expect(CONNECTOR_TIMEOUT_S).toBe(900)
  })
})
