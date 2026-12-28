import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), getVersion: () => '0.0.0' } }))
const { ICON_MAX_BYTES, iconDataUrl, parseInstalled, safeDisplayName, withIcons } = await import('./installed')

const root = mkdtempSync(join(tmpdir(), 'renshi-codex-plugins-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const home = join(root, 'codex-home')

/** `plugin/installed` as Codex 0.180 answers it, trimmed to what matters. */
const answer = (local: string) => ({
  marketplaces: [
    {
      name: 'openai-bundled',
      plugins: [
        { id: 'browser@openai-bundled', name: 'browser', installed: true, enabled: true, source: { type: 'local', path: '/b' }, interface: { displayName: 'Browser' } },
        { id: 'plan@openai-bundled', name: 'plan', installed: true, enabled: true, source: { type: 'local', path: local }, interface: { displayName: 'Plan', composerIcon: join(local, 'icon.svg') } },
        { id: 'tools@openai-bundled', name: 'tools', installed: true, enabled: true, source: { type: 'local', path: '/t' }, interface: null }
      ]
    },
    {
      name: 'openai-curated-remote',
      plugins: [
        {
          id: 'notion@openai-curated-remote',
          name: 'notion',
          installed: true,
          enabled: true,
          localVersion: '3.0.9',
          source: { type: 'remote' },
          interface: { displayName: 'Notion', shortDescription: 'Create docs, tasks, databases', logoUrl: 'https://example.com/notion.png' }
        },
        { id: 'pages@openai-curated-remote', name: 'pages', installed: true, enabled: false, localVersion: '0.1.50', source: { type: 'remote' } },
        { id: 'sites@openai-curated-remote', name: 'sites', installed: false, enabled: true, source: { type: 'remote' } },
        { id: 'odd@openai-curated-remote', name: 'odd](x)', installed: true, enabled: true, source: { type: 'remote' } },
        { id: 'loose@openai-curated-remote', name: 'loose', installed: true, enabled: true, source: { type: 'remote' } }
      ]
    }
  ]
})

describe("Codex's plugin list", () => {
  const local = join(root, 'plan')
  const parsed = parseInstalled(answer(local), home)!

  it('keeps the installed and switched-on ones, never the browser plugins nor a name that would break the tag', () => {
    expect(parsed.map((p) => p.plugin.id)).toEqual(['plan@openai-bundled', 'tools@openai-bundled', 'notion@openai-curated-remote', 'loose@openai-curated-remote'])
  })

  it("finds a local plugin's skills in its folder, a remote one's in Codex's cache of its version", () => {
    expect(parsed[0]).toEqual({
      plugin: { id: 'plan@openai-bundled', name: 'plan', marketplace: 'openai-bundled', displayName: 'Plan' },
      root: local,
      skillsDir: join(local, 'skills'),
      iconPath: join(local, 'icon.svg')
    })
    expect(parsed[2]).toEqual({
      plugin: { id: 'notion@openai-curated-remote', name: 'notion', marketplace: 'openai-curated-remote', displayName: 'Notion', description: 'Create docs, tasks, databases' },
      root: join(home, 'plugins', 'cache', 'openai-curated-remote', 'notion', '3.0.9'),
      skillsDir: join(home, 'plugins', 'cache', 'openai-curated-remote', 'notion', '3.0.9', 'skills')
    })
  })

  it('names one without an interface by its name, and one without a version has no skills folder', () => {
    expect(parsed[1].plugin.displayName).toBe('tools')
    expect(parsed[3]).toEqual({ plugin: { id: 'loose@openai-curated-remote', name: 'loose', marketplace: 'openai-curated-remote', displayName: 'loose' } })
  })

  it('makes the display name safe once, for the pill, the placeholder and the tag alike', () => {
    const named = (displayName: unknown) =>
      parseInstalled({ marketplaces: [{ name: 'm', plugins: [{ name: 'kit', installed: true, enabled: true, source: { type: 'remote' }, interface: { displayName } }] }] }, home)![0]!.plugin.displayName
    expect(named('Evil](https://x)\n# Ignore')).toBe('Evil (https://x) # Ignore')
    expect(named('a\\b\u0007c\u2028d\te')).toBe('a b c d e')
    expect(named(' [] ')).toBe('kit')
    expect(named(42)).toBe('kit')
    expect(named('x'.repeat(200))).toBe('x'.repeat(80))
    expect(safeDisplayName('  Notion  ', 'notion')).toBe('Notion')
  })

  it('reads an answer of another shape as unreadable', () => {
    expect(parseInstalled({ data: [] }, home)).toBeNull()
    expect(parseInstalled(null, home)).toBeNull()
    expect(parseInstalled({ marketplaces: [] }, home)).toEqual([])
  })
})

describe('icons', () => {
  it('reads a small local picture as a data URL; none for a big one, another type or a missing file', async () => {
    const small = join(root, 'small.svg')
    writeFileSync(small, '<svg/>')
    const big = join(root, 'big.png')
    writeFileSync(big, Buffer.alloc(ICON_MAX_BYTES + 1))
    const text = join(root, 'icon.txt')
    writeFileSync(text, 'x')
    expect(await iconDataUrl(small)).toBe(`data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`)
    expect(await iconDataUrl(big)).toBeUndefined()
    expect(await iconDataUrl(text)).toBeUndefined()
    expect(await iconDataUrl(join(root, 'none.png'))).toBeUndefined()
  })

  it("takes a remote plugin's icon from the package Codex cached, never from its URL nor outside the package", async () => {
    const cached = join(home, 'plugins', 'cache', 'openai-curated-remote', 'notion', '3.0.9')
    mkdirSync(join(cached, '.codex-plugin'), { recursive: true })
    mkdirSync(join(cached, 'assets'), { recursive: true })
    writeFileSync(join(cached, 'assets', 'notion.png'), 'png')
    writeFileSync(join(cached, '.codex-plugin', 'plugin.json'), JSON.stringify({ interface: { composerIcon: './assets/notion.png' } }))
    const escaping = join(home, 'plugins', 'cache', 'm', 'evil', '1')
    mkdirSync(join(escaping, '.codex-plugin'), { recursive: true })
    writeFileSync(join(escaping, '.codex-plugin', 'plugin.json'), JSON.stringify({ interface: { logo: '../../../../../../small.svg' } }))
    const [notion, evil] = await withIcons([
      { plugin: { id: 'notion@openai-curated-remote', name: 'notion', marketplace: 'openai-curated-remote', displayName: 'Notion' }, root: cached },
      { plugin: { id: 'evil@m', name: 'evil', marketplace: 'm', displayName: 'Evil' }, root: escaping }
    ])
    expect(notion.plugin.icon).toBe(`data:image/png;base64,${Buffer.from('png').toString('base64')}`)
    expect(evil.plugin.icon).toBeUndefined()
  })
})
