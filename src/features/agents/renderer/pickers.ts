import type { PermissionMode, ProviderId } from '../../../shared/core/agents'

/** The permission modes the pickers offer, with what each means for each agent. */
export const PERMISSIONS: Array<{ id: PermissionMode; label: string; hint: Record<ProviderId, string> }> = [
  {
    id: 'ask',
    label: 'Ask first',
    hint: {
      claude: 'Asks before running commands or editing files. Browser actions never need approval.',
      codex: 'Codex cannot pause for approval, so it runs sandboxed: writes are confined to the session folder.',
      copilot: 'Asks before running commands, editing files or opening URLs. Browser actions never need approval.',
      deepseek: 'DeepSeek does not pause before each action, so it runs sandboxed: writes are confined to the session folder, and it asks before writing elsewhere.'
    }
  },
  {
    id: 'acceptEdits',
    label: 'Auto-accept edits',
    hint: {
      claude: 'File edits are applied without asking; shell commands still ask.',
      codex: 'Same sandbox as "Ask first": writes are confined to the session folder.',
      copilot: 'File edits are applied without asking; commands and URLs still ask.',
      deepseek: 'Same sandbox as "Ask first", and writes it asks for in the app repository go ahead without asking.'
    }
  },
  {
    id: 'auto',
    label: 'Auto',
    hint: {
      claude: 'Claude Code checks each command and tool call and runs the safe ones without asking; risky ones are blocked. Needs a model and plan with auto mode.',
      codex: 'Not available for Codex: runs as "Auto-accept edits".',
      copilot: 'Not available for Copilot: runs as "Auto-accept edits".',
      deepseek: 'Not available for DeepSeek: runs as "Auto-accept edits".'
    }
  },
  {
    id: 'bypass',
    label: 'Full access',
    hint: {
      claude: 'Runs every command and edit without asking. Only for projects and sites you trust.',
      codex: 'Removes the sandbox entirely. Only for projects and sites you trust.',
      copilot: 'Runs every command, edit and tool without asking. Only for projects and sites you trust.',
      deepseek: 'Removes the sandbox entirely. Only for projects and sites you trust.'
    }
  }
]

/** Drag-and-drop type of a model dragged into (or within) the loadout. */
export const MODEL_DRAG_TYPE = 'application/x-renshi-model'

export interface ModelDrag {
  provider: ProviderId
  model: string
  /** The loadout slot it is dragged from; absent when it comes from an agent's model list. */
  from?: number
}
