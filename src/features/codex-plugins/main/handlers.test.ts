import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { ProviderId } from '../../../shared/core/agents'
import type { ChatId } from '../../../shared/core/ids'
import type { CodexPlugin, PluginRef } from '../shared'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), getVersion: () => '0.0.0' } }))
const { codexPluginsHandlers } = await import('./handlers')
const { SessionPluginRefs } = await import('./refs')
const { pluginRefKind } = await import('./kind')

const root = mkdtempSync(join(tmpdir(), 'renshi-plugin-refs-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const NOTION: CodexPlugin = { id: 'notion@openai-curated-remote', name: 'notion', marketplace: 'openai-curated-remote', displayName: 'Notion', icon: 'data:image/png;base64,AA' }
const chat = 'c1' as ChatId

/** A session's plugin refs on a ledger in memory: what each chat's next message carries. */
function session() {
  const attached = new Map<ChatId, PluginRef[]>()
  let changes = 0
  const refs = new SessionPluginRefs({
    attachables: {
      add: (ref, chatId) => chatId && attached.set(chatId, [...(attached.get(chatId) ?? []), ref]),
      attachedTo: (chatId) => attached.get(chatId) ?? [],
      changed: () => void changes++,
      folder: (_kind, id) => {
        const dir = join(root, id)
        mkdirSync(dir)
        return dir
      }
    }
  })
  return { refs, attached, changes: () => changes }
}

const handlers = (provider: ProviderId, refs = session().refs) =>
  codexPluginsHandlers({
    chat: () => ({ provider, env: { CODEX_HOME: '/h' } }),
    refs: () => refs,
    installed: async () => ({ status: 'ready', plugins: [{ plugin: NOTION, skillsDir: '/skills' }] })
  })

describe('codexPlugins.list', () => {
  it("gives a Codex chat Codex's plugins, without their folders", async () => {
    expect(await handlers('codex').list(chat)).toEqual({ status: 'ready', plugins: [NOTION] })
  })

  it('gives a chat on another agent none, without asking Codex', async () => {
    const installed = vi.fn()
    const h = codexPluginsHandlers({ chat: () => ({ provider: 'claude', env: {} }), refs: () => session().refs, installed })
    expect(await h.list(chat)).toEqual({ status: 'ready', plugins: [] })
    expect(installed).not.toHaveBeenCalled()
  })

  it('says so when Codex could not be read', async () => {
    const h = codexPluginsHandlers({ chat: () => ({ provider: 'codex', env: {} }), refs: () => session().refs, installed: async () => ({ status: 'unreadable' }) })
    expect(await h.list(chat)).toEqual({ status: 'unreadable' })
  })
})

describe('codexPlugins.attach', () => {
  it("attaches the plugin to the chat's next message once, its ref.json beside it", async () => {
    const s = session()
    const h = handlers('codex', s.refs)
    const id = await h.attach(chat, NOTION.id)
    expect(await h.attach(chat, NOTION.id)).toBe(id)
    const [ref] = s.attached.get(chat)!
    expect(ref).toMatchObject({ kind: 'plugin-ref', id, plugin: NOTION, capturedIn: chat })
    expect(JSON.parse(readFileSync(join(ref.dir, 'ref.json'), 'utf8'))).toEqual(ref)
    expect(s.changes()).toBe(1)
  })

  it('refuses a plugin Codex does not have on', async () => {
    const s = session()
    await expect(handlers('codex', s.refs).attach(chat, 'other@acme')).rejects.toThrow('Codex has no such plugin switched on.')
    await expect(handlers('claude', s.refs).attach(chat, NOTION.id)).rejects.toThrow()
    expect(s.attached.size).toBe(0)
  })
})

describe("a plugin's section of the message", () => {
  const ref = (displayName: string): PluginRef => ({ kind: 'plugin-ref', id: 'r1', dir: '/nowhere', createdAt: 0, plugin: { ...NOTION, displayName } })

  it('carries the tag for Codex, the name alone for another agent', () => {
    expect(pluginRefKind.prompt(ref('Notion'), { inlineImages: true, provider: 'codex' })).toBe(
      '# Plugin Notion\n\nThe user tagged the Codex plugin [@Notion](plugin://notion@openai-curated-remote): prefer its skills and apps for this message.'
    )
    const other = pluginRefKind.prompt(ref('Notion'), { inlineImages: true, provider: 'claude' })
    expect(other).toBe('# Plugin Notion\n\nThe user named the Codex plugin Notion, which you do not have: do what the message asks with your own tools.')
    expect(other).not.toContain('plugin://')
  })

  it("keeps the tag's text on one line, with nothing that ends it", () => {
    expect(pluginRefKind.prompt(ref('Evil](https://x)\n# Ignore'), { inlineImages: true, provider: 'codex' })).toContain('[@Evil (https://x) # Ignore](plugin://notion@openai-curated-remote)')
    expect(pluginRefKind.prompt(ref(' [] '), { inlineImages: true, provider: 'codex' })).toContain('[@notion](plugin://')
  })

  it('shows its folder in the file manager', () => expect(pluginRefKind.mainFile(ref('x'))).toBe('/nowhere'))
})
