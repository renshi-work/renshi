import { describe, expect, it, vi } from 'vitest'
import type { ProviderId } from '../../../shared/core/agents'
import type { TitleAsker } from './title'

// Only the pure parts run, with fake askers: no agent process is started.
vi.mock('electron', () => ({ app: { getPath: () => '/tmp/renshi-test', isPackaged: false }, clipboard: {}, nativeImage: {} }))

const { cleanTitle, claudeTitleOptions, codexTitleConfig, codexTitleThread, copilotTitleSession, titleFromMessage, titleProviders, TITLE_ASKERS } =
  await import('./title')

describe('cleanTitle', () => {
  it('keeps a short title as it is', () => {
    expect(cleanTitle('Jira bug ticket for domains')).toBe('Jira bug ticket for domains')
  })

  it('drops quotes, a label, markdown and end punctuation', () => {
    expect(cleanTitle('"Checkout guest payment tests."')).toBe('Checkout guest payment tests')
    expect(cleanTitle('Title: “Fix login redirect loop”!')).toBe('Fix login redirect loop')
    expect(cleanTitle('**Tests Playwright paiement invité**')).toBe('Tests Playwright paiement invité')
    expect(cleanTitle("'Cart total check'")).toBe('Cart total check')
  })

  it('keeps apostrophes inside words', () => {
    expect(cleanTitle("User's cart totals")).toBe("User's cart totals")
  })

  it('reads the first line only and folds spaces', () => {
    expect(cleanTitle('\n  Login   flow  tests\nHere is why I chose it')).toBe('Login flow tests')
  })

  it('refuses what is not a short title', () => {
    expect(cleanTitle('')).toBeNull()
    expect(cleanTitle(' "." ')).toBeNull()
    expect(cleanTitle('I cannot name this session without more context about it')).toBeNull()
    expect(cleanTitle('A'.repeat(61))).toBeNull()
  })
})

/** Fake askers: `usable` lists the agents that can run; each answers with its own name. */
const team = (usable: ProviderId[], answer?: string | Error | Promise<string>) => {
  const asked: Array<[ProviderId, string]> = []
  const make = (id: ProviderId): TitleAsker => ({
    usable: async () => usable.includes(id),
    ask: async (message) => {
      asked.push([id, message])
      if (answer instanceof Error) throw answer
      return answer ?? `Title from ${id}`
    }
  })
  const askers: Record<ProviderId, TitleAsker | null> = { claude: make('claude'), codex: make('codex'), copilot: make('copilot'), deepseek: null }
  return { asked, askers }
}

describe('titleProviders', () => {
  it("puts the chat's agent first, then the others in the app's order", () => {
    expect(titleProviders('claude')).toEqual(['claude', 'codex', 'copilot', 'deepseek'])
    expect(titleProviders('copilot')).toEqual(['copilot', 'claude', 'codex', 'deepseek'])
    expect(titleProviders('deepseek')).toEqual(['deepseek', 'claude', 'codex', 'copilot'])
  })
})

describe('titleFromMessage', () => {
  it("asks the chat's own agent once with the message and returns the cleaned answer", async () => {
    const { asked, askers } = team(['claude', 'codex'], '"Jira bug ticket for domains."')
    expect(await titleFromMessage('  Need to create a bug ticket on Jira for the domains page  ', { provider: 'codex', askers })).toBe(
      'Jira bug ticket for domains'
    )
    expect(asked).toEqual([['codex', 'Need to create a bug ticket on Jira for the domains page']])
  })

  it('falls back to Claude Code, then Codex, then Copilot when the chat’s agent is not usable', async () => {
    expect(await titleFromMessage('Check the cart', { provider: 'copilot', ...team(['claude', 'codex']) })).toBe('Title from claude')
    expect(await titleFromMessage('Check the cart', { provider: 'claude', ...team(['codex', 'copilot']) })).toBe('Title from codex')
    expect(await titleFromMessage('Check the cart', { provider: 'claude', ...team(['copilot']) })).toBe('Title from copilot')
  })

  it('asks another agent for a DeepSeek chat, which has no one-shot', async () => {
    const { asked, askers } = team(['codex', 'deepseek'])
    expect(await titleFromMessage('Check the cart', { provider: 'deepseek', askers })).toBe('Title from codex')
    expect(asked.map(([id]) => id)).toEqual(['codex'])
  })

  it('keeps the fallback when no agent is usable, without asking', async () => {
    const { asked, askers } = team([])
    expect(await titleFromMessage('Check the cart', { provider: 'claude', askers })).toBeNull()
    expect(asked).toEqual([])
  })

  it('keeps the fallback when the call fails or the answer is junk, without asking another agent', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const failing = team(['claude', 'codex'], new Error('not signed in'))
    expect(await titleFromMessage('Check the cart', { provider: 'claude', askers: failing.askers })).toBeNull()
    expect(failing.asked.map(([id]) => id)).toEqual(['claude'])
    expect(await titleFromMessage('Check the cart', { provider: 'claude', ...team(['claude'], 'Sure! Here is a title for your session about the cart') })).toBeNull()
    expect(await titleFromMessage('Check the cart', { provider: 'claude', ...team(['claude'], '   ') })).toBeNull()
    warn.mockRestore()
  })

  it('gives up after the timeout', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { askers } = team(['claude'], new Promise<string>(() => {}))
    expect(await titleFromMessage('Check the cart', { provider: 'claude', askers, timeoutMs: 10 })).toBeNull()
    warn.mockRestore()
  })

  it('stops when its signal aborts', async () => {
    const abort = new AbortController()
    const { askers } = team(['claude'], new Promise<string>(() => {}))
    const title = titleFromMessage('Check the cart', { provider: 'claude', askers, signal: abort.signal })
    abort.abort()
    expect(await title).toBeNull()
  })

  it('asks nothing for an empty message', async () => {
    const { asked, askers } = team(['claude'])
    expect(await titleFromMessage('   ', { provider: 'claude', askers })).toBeNull()
    expect(asked).toEqual([])
  })
})

describe('the askers', () => {
  it('has one per agent, none for DeepSeek', () => {
    expect(Object.keys(TITLE_ASKERS).sort()).toEqual(['claude', 'codex', 'copilot', 'deepseek'])
    expect(TITLE_ASKERS.deepseek).toBeNull()
  })

  it('asks Claude Code for one turn, without tools, thinking, settings or a saved session', () => {
    expect(claudeTitleOptions('claude-haiku-5-5')).toMatchObject({
      model: 'claude-haiku-5-5',
      tools: [],
      maxTurns: 1,
      thinking: { type: 'disabled' },
      persistSession: false,
      settingSources: [],
      strictMcpConfig: true
    })
  })

  it('runs Codex read-only, never asking, without web search or the user’s MCP servers', () => {
    expect(codexTitleThread('gpt-6-luna', 'low')).toMatchObject({
      model: 'gpt-6-luna',
      modelReasoningEffort: 'low',
      sandboxMode: 'read-only',
      approvalPolicy: 'never',
      webSearchMode: 'disabled',
      skipGitRepoCheck: true
    })
    // Never Fast, whatever the user's config.toml says.
    expect(codexTitleConfig({ env: {} })).toEqual({ features: { fast_mode: false }, mcp_servers: {} })
    const provider = { model_provider: 'renshi_ollama', model_providers: { renshi_ollama: { name: 'Ollama' } } }
    expect(codexTitleConfig({ config: provider, env: {} })).toEqual({ ...provider, features: { fast_mode: false }, mcp_servers: {} })
  })

  it('gives Copilot no tools, no discovery or memory, and refuses every permission', async () => {
    const options = copilotTitleSession('claude-haiku-4.5')
    expect(options).toMatchObject({
      model: 'claude-haiku-4.5',
      enableConfigDiscovery: false,
      systemMessage: { mode: 'replace' },
      tools: { availableTools: [] },
      instructions: { skipCustomInstructions: true },
      state: { infiniteSessions: { enabled: false }, memory: { enabled: false } }
    })
    const decide = options.permissions?.onRequest as unknown as () => Promise<{ kind: string }>
    expect((await decide()).kind).toBe('reject')
  })
})
