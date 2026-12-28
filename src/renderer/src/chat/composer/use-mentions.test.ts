import { describe, expect, it } from 'vitest'
import type { CodexPlugin } from '../../../../features/codex-plugins/shared'
import { mentionItems, type MentionCandidate } from './use-mentions'

const plugin = (name: string, displayName: string, description?: string): CodexPlugin => ({ id: `${name}@market`, name, marketplace: 'market', displayName, description })
const PLUGINS = [
  plugin('sowhatssistant', 'SoWhatSsistant', 'Votre assistant Odoo made by SoWhat!'),
  plugin('notion', 'Notion', 'Search, read and write your Notion pages'),
  plugin('pages', 'Pages', 'Write documents with ChatGPT'),
  plugin('sites', 'Sites', 'Build and publish websites'),
  plugin('google-drive', 'Google Drive')
]
const candidate = (key: string, group: MentionCandidate['group'], title: string, at: number): MentionCandidate => ({ key, group, title, fact: group, at })
const CANDIDATES = [
  candidate('a1', 'Artifacts', 'invoicing-audit.md', 3),
  candidate('c1', 'Captures', 'Screenshot of Invoices', 2),
  candidate('u1', 'Uploads', 'acl-matrix.png', 1),
  candidate('c2', 'Captures', 'Screenshot of Sites', 0)
]
const FILES = [{ path: '/repo/security/ir.model.access.csv', file: 'security/ir.model.access.csv', type: 'file' as const }]
const rows = (query: string, plugins: CodexPlugin[] = PLUGINS, inMessage?: Set<string>) =>
  mentionItems(query, { candidates: CANDIDATES, plugins, inMessage, files: FILES }).map((i) => `${i.group}: ${i.title}${i.kind !== 'file' && i.attached ? ' (in the message)' : ''}`)

describe('the @ menu with Codex plugins', () => {
  it('a bare "@" lists every plugin first, in Codex\'s order, then the session\'s newest', () => {
    expect(rows('')).toEqual([
      'Plugins: SoWhatSsistant',
      'Plugins: Notion',
      'Plugins: Pages',
      'Plugins: Sites',
      'Plugins: Google Drive',
      'Artifacts: invoicing-audit.md',
      'Captures: Screenshot of Invoices',
      'Uploads: acl-matrix.png',
      'Captures: Screenshot of Sites'
    ])
  })
  it('a query: the 3 best plugins by display name or name, then each group, then the files', () => {
    expect(rows('s')).toEqual([
      'Plugins: SoWhatSsistant',
      'Plugins: Sites',
      'Plugins: Pages',
      'Captures: Screenshot of Invoices',
      'Captures: Screenshot of Sites',
      'Files: ir.model.access.csv'
    ])
    // The name counts too ("google-drive"), not only the display name.
    expect(rows('drive')).toEqual(['Plugins: Google Drive', 'Files: ir.model.access.csv'])
  })
  it('no plugin matches, or none is there: no Plugins rows', () => {
    expect(rows('acl')).toEqual(['Uploads: acl-matrix.png', 'Files: ir.model.access.csv'])
    expect(rows('', [])).toEqual(['Artifacts: invoicing-audit.md', 'Captures: Screenshot of Invoices', 'Uploads: acl-matrix.png', 'Captures: Screenshot of Sites'])
  })
  it('a folder\'s query lists only its files', () => {
    expect(rows('security/')).toEqual(['Files: ir.model.access.csv'])
  })
  it('a plugin already in the message is marked, and its row is keyed by its id', () => {
    expect(rows('notion', PLUGINS, new Set(['notion@market']))).toEqual(['Plugins: Notion (in the message)', 'Files: ir.model.access.csv'])
    const [first] = mentionItems('', { candidates: [], plugins: PLUGINS })
    expect(first).toMatchObject({ kind: 'plugin', key: 'plugin:sowhatssistant@market', fact: 'Votre assistant Odoo made by SoWhat!' })
    expect(mentionItems('', { candidates: [], plugins: [PLUGINS[4]] })[0].fact).toBe('')
  })
})
