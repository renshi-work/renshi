import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { describe, expect, it } from 'vitest'
import type { AppSkill, SkillAction, SkillSettings } from '../shared'
import { registerSkillTools, type SkillChange } from './tools'

const odoo: AppSkill = {
  id: 'chatgpt:hz_1',
  name: 'odoo-guidelines',
  description: 'Odoo rules',
  body: 'Follow the rules.',
  files: { 'references/models.md': 'Models' },
  chatgpt: { id: 'hz_1', version: '2' }
}

/** The skill tools on settings with one ChatGPT skill; each write is applied as Settings would, without asking. */
async function tools() {
  let settings: SkillSettings = { skills: [], disabledSkills: [], projects: {}, appSkills: [], chatgptSkills: [odoo] }
  const changes: SkillChange[] = []
  const apply = (action: SkillAction) => {
    if (action.type === 'skill.save') settings = { ...settings, skills: [...settings.skills, action.skill] }
    if (action.type === 'skill.enable') settings = { ...settings, disabledSkills: action.enabled ? [] : [action.id] }
  }
  const server = new McpServer({ name: 'settings', version: '0' })
  registerSkillTools(server, { project: '/p', settings: () => settings, write: async (change) => (changes.push(change), apply(change.action)) })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'agent', version: '0' })
  await client.connect(clientSide)
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as { content: Array<{ text?: string }>; isError?: boolean }
    return { text: result.content.map((c) => c.text ?? '').join('\n'), isError: !!result.isError }
  }
  return { call, changes, settings: () => settings }
}

describe("the skill tools on a ChatGPT account's skill", () => {
  it('list and read it as ChatGPT’s, read-only', async () => {
    const { call } = await tools()
    expect((await call('list_skills')).text).toContain("- **odoo-guidelines** (ChatGPT's, on, all projects): Odoo rules")
    const read = (await call('read_skill', { name: 'odoo-guidelines' })).text
    expect(read).toContain("The ChatGPT account's (read-only: edit_skill makes the user's copy, which replaces it)")
    expect(read).toContain('## references/models.md')
  })

  it('edit makes the user’s copy, with its files, which replaces it', async () => {
    const { call, changes, settings } = await tools()
    const result = await call('edit_skill', { name: 'odoo-guidelines', edits: [{ old: 'the rules', new: 'our rules' }] })
    expect(result.isError).toBe(false)
    expect(changes[0]?.change).toBe("Customize ChatGPT's skill odoo-guidelines (your copy replaces it): 1 change to the instructions")
    const [copy] = settings().skills
    expect(copy).toMatchObject({ name: 'odoo-guidelines', body: 'Follow our rules.', files: { 'references/models.md': 'Models' } })
    expect(copy?.id).not.toBe(odoo.id)
    expect(copy?.chatgpt).toBeUndefined()
    expect((await call('list_skills')).text).toContain("(yours, replacing ChatGPT's own, on, all projects)")
    expect((await call('edit_skill', { name: 'odoo-guidelines', newName: 'other', body: 'x' })).isError).toBe(false)
  })

  it('switch it off by its id', async () => {
    const { call, changes } = await tools()
    await call('set_skill_enabled', { name: 'odoo-guidelines', enabled: false })
    expect(changes[0]?.action).toEqual({ type: 'skill.enable', id: 'chatgpt:hz_1', enabled: false })
    expect((await call('list_skills')).text).toContain("(ChatGPT's, OFF, all projects)")
  })
})
