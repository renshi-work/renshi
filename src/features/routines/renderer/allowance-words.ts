import { toolLabel } from '@/chat/transcript/tool-labels'
import type { RoutineAllowance } from '../shared'

/** What a routine may do without asking, in words (pure). */

/** `code`: a command, shown as it was written. `detail`: the rest of it, where the words leave it out. */
export function allowanceWords({ tool, what }: RoutineAllowance): { text: string; code?: true; detail?: string } {
  // Several files in one edit are kept a line each.
  const files = what?.split('\n').join(', ')
  switch (tool) {
    case 'Bash':
      return what ? { text: what, code: true } : { text: 'Every command' }
    case 'Edit':
      return { text: files ? `Edit ${files}` : 'Edits in its folder' }
    case 'Read':
      return { text: files ? `Read ${files}` : 'Read any file' }
    case 'WebFetch':
      return { text: what ? `Fetch ${what}` : 'Fetch any site' }
    default:
      return { text: toolLabel(tool), ...(what && { detail: what }) }
  }
}

/** The button: "2 commands", "3 permissions". */
export function allowedCount(allowed: RoutineAllowance[]): string {
  const word = allowed.every((a) => a.tool === 'Bash') ? 'command' : 'permission'
  return `${allowed.length} ${word}${allowed.length === 1 ? '' : 's'}`
}
