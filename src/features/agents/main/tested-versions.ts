import { claudeCodeVersion } from '../../../../node_modules/@anthropic-ai/claude-agent-sdk/package.json'
import { copilotCliVersion } from '../../../../node_modules/@microsoft/copilot-sdk/package.json'
import { version as codexVersion } from '../../../../node_modules/@openai/codex-sdk/package.json'
import { olderThan, versionNumber } from '../../../main/platform'
import type { ProviderId } from '../../../shared/core/agents'
import { AGENT_NAMES } from '../shared'

/**
 * The version of each agent its SDK was built with, so the one Renshi is tested with. Read from the SDKs' package.json
 * when Renshi is built (the number is bundled, not the file), so it moves with them. DeepSeek has no SDK: not known.
 */
export const TESTED_VERSION: Record<ProviderId, string | undefined> = {
  claude: claudeCodeVersion,
  // The SDK and the CLI are released together, under one number.
  codex: codexVersion,
  copilot: copilotCliVersion,
  deepseek: undefined
}

/**
 * The oldest version Renshi runs, for the agents told by their number. Claude Code: the SDK's own, as an older one ends
 * at the first message ("too old to read MCP servers from the initialize request"). Copilot is told by its protocol
 * (`copilotMismatch`), DeepSeek by its descriptor (`AcpAgent.minVersion`).
 */
export const MIN_VERSION: Record<ProviderId, string | undefined> = { claude: claudeCodeVersion, codex: undefined, copilot: undefined, deepseek: undefined }

/** "Version 2.1.311 is installed. Renshi needs 2.1.326 or newer.", from a `--version` line and the version needed. */
export function needsUpdateText(version: string | undefined, needed: string | undefined): string {
  const have = versionNumber(version ?? '')
  // A version that should do by its number, and still does not: no number to ask for.
  const need = needed && (!have || olderThan(have, needed)) ? `${needed} or newer` : 'a newer one'
  return `${have ? `Version ${have} is installed. ` : ''}Renshi needs ${need}.`
}

/** What a failed turn's error is about when it is not the agent's version: the account, a limit, the network or the provider's service, Renshi itself. */
export type TurnErrorCause = 'account' | 'limit' | 'service' | 'renshi'

/** The causes told by an error's words, for agents that report nothing else (Codex) and errors thrown on the way. */
const CAUSE_WORDS: Array<[TurnErrorCause, RegExp]> = [
  ['limit', /usage limit|rate.?limit|too many requests|\b429\b|quota|out of credits|context (window|length)/i],
  [
    'account',
    /\b(sign(ed)?|log(ged)?) ?(in|out)\b|unauthori[sz]ed|authenticat|\b40[123]\b|api key|credential|expired|billing|balance is|subscription|not supported when using|not available (to|for) (this|your)/i
  ],
  [
    'service',
    /network|offline|connection (error|refused|reset|closed|failed)|(could not|unable to|failed to) connect|stream disconnected|fetch failed|timed? ?out|overloaded|service unavailable|\b50[0-4]\b|\b529\b|ENOTFOUND|ECONN[A-Z]+|EAI_AGAIN|ETIMEDOUT|certificate/i
  ]
]

export const causeFromWords = (error: string): TurnErrorCause | undefined => CAUSE_WORDS.find(([, words]) => words.test(error))?.[0]

/**
 * The line under a failed turn's error when the installed agent is newer than the one Renshi was tested with: the
 * update may be why. None when the error is clearly about something else (`cause`, as the agent reported it, or its words).
 */
export function newerThanTestedNote(id: ProviderId, installed: string | undefined, error: string, cause?: TurnErrorCause): string | undefined {
  const tested = TESTED_VERSION[id]
  if (!installed || !tested || olderThan(tested, installed) !== true) return undefined
  if (cause ?? causeFromWords(error)) return undefined
  return `You have ${AGENT_NAMES[id]} ${installed}, newer than the version Renshi was tested with (${tested}). If this keeps happening, update Renshi.`
}
