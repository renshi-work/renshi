import { describe, expect, it, vi } from 'vitest'
import type { AppSkill } from '../../../skills/shared'
import type { ChatId } from '../../../../shared/core/ids'
import { composeSkill, type ComposeSkillPorts } from './compose-skill'

const testing = { kind: 'installation' as const, installationId: 'i1' }
const skill = (over: Partial<AppSkill & { left: string }> = {}) => ({ id: 'app:i1:set-up', name: 'testing:set-up', description: 'd', body: 'b', app: { id: 'i1', name: 'Testing' }, ...over })
const copy: AppSkill = { id: 'own', name: 'testing:set-up', description: 'd', body: 'b' }

function ports(over: Partial<ComposeSkillPorts> = {}) {
  const write = vi.fn()
  const made: ComposeSkillPorts = {
    chat: () => ({ id: 'c1' as ChatId, provider: 'codex', project: '/p', skills: true }),
    sourceSkills: async () => ({ skills: [skill()], problems: [] }),
    settings: () => ({ skills: [], disabledSkills: [] }),
    write,
    ...over
  }
  return { write, ports: made }
}

describe('composeSkill', () => {
  it("writes the call the chat's agent takes, then the app's words", async () => {
    const { ports: p, write } = ports()
    expect(await composeSkill(p, testing, 'set-up')).toBe('written')
    expect(write).toHaveBeenLastCalledWith('c1', '$testing:set-up ')
    await composeSkill(p, testing, 'set-up', ' Start with the basket ')
    expect(write).toHaveBeenLastCalledWith('c1', '$testing:set-up Start with the basket ')
  })

  it("says 'off' and writes nothing when the agent does not get it", async () => {
    const off: Partial<ComposeSkillPorts>[] = [
      { settings: () => ({ skills: [], disabledSkills: ['app:i1:set-up'] }) },
      { settings: () => ({ skills: [copy], disabledSkills: ['own'] }) },
      { settings: () => ({ skills: [copy], disabledSkills: [], skillProjects: { own: { all: false, projects: ['/other'] } } }) },
      { settings: () => ({ skills: [], disabledSkills: [], skillProjects: { 'app:i1:set-up': { all: false, projects: [] } } }) },
      { sourceSkills: async () => ({ skills: [skill({ left: 'Left out' })], problems: [] }) },
      { chat: () => ({ id: 'c1' as ChatId, provider: 'codex', project: '/p', skills: false }) }
    ]
    for (const over of off) {
      const { ports: p, write } = ports(over)
      expect(await composeSkill(p, testing, 'set-up')).toBe('off')
      expect(write).not.toHaveBeenCalled()
    }
    // The copy is the one that counts, not the app's own switched off under it.
    const { ports: p } = ports({ settings: () => ({ skills: [copy], disabledSkills: ['app:i1:set-up'] }) })
    expect(await composeSkill(p, testing, 'set-up')).toBe('written')
  })

  it("does nothing without a chat on screen, and refuses a skill that is not the app's", async () => {
    const { ports: p, write } = ports({ chat: () => null })
    expect(await composeSkill(p, testing, 'set-up')).toBeUndefined()
    await expect(composeSkill(ports().ports, testing, 'build-app')).rejects.toThrow('no skill named "build-app"')
    expect(write).not.toHaveBeenCalled()
  })
})
