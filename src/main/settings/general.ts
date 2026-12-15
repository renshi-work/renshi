import { isAbsolute } from 'node:path'
import type { Settings } from '../../shared/app-settings'
import type { ToolId } from '../../shared/core/agents'
import { PROVIDER_IDS } from '../../features/agents/shared'
import { looksLikeEmail } from '../../features/feedback/shared'

/**
 * Settings that are the user's alone (the agent never writes them: access.ts), so not `PREFERENCES`:
 * their name, their email for feedback, the onboarding being done, and where Renshi finds git and the agents.
 */

/** What the user asked to be called; an empty name forgets it. */
export const userNamePatch = (name: string): Partial<Settings> => ({ userName: name.trim() || undefined })

/** Where the Renshi team replies to feedback; an empty address forgets it. */
export function feedbackEmailPatch(email: string): Partial<Settings> {
  const clean = email.trim()
  if (clean && !looksLikeEmail(clean)) throw new Error('That doesn’t look like an email address.')
  return { feedbackEmail: clean || undefined }
}

export const onboardedPatch = (): Partial<Settings> => ({ onboarded: true })

const TOOLS: readonly ToolId[] = [...PROVIDER_IDS, 'git']

/**
 * A tool's executable override: an absolute path ('' goes back to the one found on the PATH). It need not exist:
 * Settings then says "No executable at …", which is how the user learns the path is wrong.
 */
export function executablePatch(settings: Settings, tool: ToolId, path: string): Partial<Settings> {
  if (!TOOLS.includes(tool)) throw new Error(`Unknown tool "${tool}". Tools: ${TOOLS.join(', ')}.`)
  const clean = path.trim()
  if (clean && !isAbsolute(clean)) throw new Error('Give the executable’s absolute path, or leave it empty to use the one on the PATH.')
  const { [tool]: _old, ...rest } = settings.executables
  return { executables: clean ? { ...rest, [tool]: clean } : rest }
}
