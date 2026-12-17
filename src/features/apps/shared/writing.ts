import type { ProviderId } from '../../../shared/core/agents'
import { AGENT_NAMES, PROVIDER_IDS, WRITE_AGENTS } from '../../agents/shared'
import type { AppManifest, AppSettingDef } from './apps'
import type { AppSettingValues } from './setting-values'

/**
 * The setting Renshi adds to an app with `write` (SDK 1.6): which agent writes for it. Kept with the app's own
 * (`AppInstallation.settings`, edited by `set_app_setting`); an app's own ids never start with `renshi.`.
 */
export const WRITING_AGENT_SETTING = 'renshi.writingAgent'

/** The agents a user may pick for an app's writing help: Claude Code and Copilot. */
const WRITERS = PROVIDER_IDS.filter((id) => WRITE_AGENTS[id])

/** The "Writing help" field; `empty`: what unset means here ("Renshi's default (Claude Code)"). */
export function writingAgentField(empty = 'Renshi’s default'): AppSettingDef {
  return {
    id: WRITING_AGENT_SETTING,
    label: 'Writing help',
    description: `The agent that writes when you ask in this app’s editor: ${WRITERS.map((id) => AGENT_NAMES[id]).join(' or ')}.`,
    type: 'choice',
    empty,
    choices: WRITERS.map((id) => ({ value: id, label: AGENT_NAMES[id] }))
  }
}

/** What unset means, said with the agent that writes then ("Renshi's default (Claude Code)"); none known: plain. */
export const writingDefaultLabel = (agent: ProviderId | undefined) => (agent ? `Renshi’s default (${AGENT_NAMES[agent]})` : 'Renshi’s default')

/** Every setting Renshi draws for an app: its own (`fields`), then Renshi's for an app with `write`. */
export function appFields(manifest: Pick<AppManifest, 'fields' | 'write'> | undefined, writingDefault?: string): AppSettingDef[] {
  return [...(manifest?.fields ?? []), ...(manifest?.write ? [writingAgentField(writingDefault)] : [])]
}

/** The agent an app's setting names for its writing help; undefined: Renshi's default. */
export function writingAgentOf(values: AppSettingValues | undefined): ProviderId | undefined {
  // As `settingValue` reads a choice (not imported: it reads this file's fields).
  const kept = values?.app && Object.hasOwn(values.app, WRITING_AGENT_SETTING) ? values.app[WRITING_AGENT_SETTING] : undefined
  return WRITERS.find((id) => id === kept)
}
