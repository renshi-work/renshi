import { skillInvocation } from '../../agents/shared'
import type { ProviderId } from '../../../shared/core/agents'
import { SKILLS_PLUGIN, hasOwnSkill } from '../shared'

/** The built-in skill that writes the first artifact. */
export const DRAFT_TEST_CASES_SKILL = 'draft-test-cases'

/** What the composer gets to call a skill: `/renshi:name ` for Claude, `$name ` for Codex, `/name ` for Copilot and DeepSeek. */
export function skillCommand(provider: ProviderId, name: string): string {
  return `${skillInvocation(provider, name, SKILLS_PLUGIN)} `
}

/** Whether the project's sessions have a `draft-test-cases` skill (built-in or the user's) switched on. */
export function canDraftTestCases(settings: Parameters<typeof hasOwnSkill>[0], project: string): boolean {
  return hasOwnSkill(settings, project, DRAFT_TEST_CASES_SKILL)
}
