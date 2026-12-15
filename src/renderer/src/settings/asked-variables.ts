import type { Settings } from '../../../shared/app-settings'
import type { ProjectSettings } from '../../../shared/core/projects'
import { parseSettingsLink, type SettingsLink } from '../../../shared/core/settings-links'
import type { TranscriptItem } from '../../../shared/core/transcript'
import { scopeEnvironmentId, scopeLabel, variableTable, type VariableAt, type VariableScope } from '../../../shared/variables'

/** What the variables dialog (`VariablesDialog`) shows and does: which variables an answer asks for, and their fields. */

export type VariableLink = Extract<SettingsLink, { kind: 'variable' }>

/** One variable at one scope: a name asked for in two environments is two fields. */
export const variableId = ({ key, scope }: { key: string; scope: VariableScope }) => `${scope} ${key}`

/** Code is shown as it is, never as chips. */
const CODE = /(`{3,}|~{3,})[\s\S]*?(?:\1|$)|`[^`\n]*`/g
/** A settings link's address where markdown makes a link of it: `[…](address)`, `<address>` or `[…]: address`. */
const LINKS = /(?:\(\s*<?|<|\]:\s*)((?:renshi|vqa):\/\/settings\/[^\s)>]+)/g

/** The variables an answer links to, in its order, once each; the one clicked is always among them. */
export function askedVariables(text: string, clicked: VariableLink): VariableLink[] {
  const asked = new Map<string, VariableLink>()
  for (const [, href] of text.replace(CODE, '').matchAll(LINKS)) {
    const link = parseSettingsLink(href.replaceAll('&amp;', '&'))
    if (link?.kind === 'variable' && !asked.has(variableId(link))) asked.set(variableId(link), link)
  }
  if (!asked.has(variableId(clicked))) asked.set(variableId(clicked), clicked)
  return [...asked.values()]
}

/** What the chat's dialog reads of the transcript (`askOf`). */
export interface Ask {
  variables: VariableLink[]
  /** The variables are asked for in the chat's last answer: nothing was sent since. */
  latest: boolean
  /** The turn going on: its opening item's id ('' before any). */
  turn: string
}

const opensTurn = (item: TranscriptItem) => item.kind === 'user' || (item.kind === 'notice' && !!item.resumed)

/**
 * The ask behind a clicked chip, as a string: the same one while a streamed item changes none of it, so the dialog does
 * not re-render per item (`useFromChatItems`). `itemId` null: the chip is not in an answer (a subagent's report), its
 * variable is alone and nothing waits on it.
 */
export function askOf(items: TranscriptItem[], itemId: string | null, clicked: VariableLink): string {
  const at = itemId === null ? -1 : items.findIndex((i) => i.id === itemId)
  const item = items[at]
  const opening = items.findLastIndex(opensTurn)
  const ask: Ask = { variables: askedVariables(item?.kind === 'assistant' ? item.text : '', clicked), latest: at >= 0 && opening < at, turn: items[opening]?.id ?? '' }
  return JSON.stringify(ask)
}

/** What the user entered in the chat's dialog since the agent asked, over several openings: names and scopes, never a value. */
export interface Entered {
  turn: string
  variables: VariableAt[]
}

/** With one more variable saved during `turn`. Those of an earlier turn go (the agent heard of them, or works on something else); one emptied is no longer set. */
export function withEntered(before: Entered | undefined, turn: string, { key, scope }: VariableAt, value: string): Entered {
  const kept = before?.turn === turn ? before.variables : []
  const others = kept.filter((v) => variableId(v) !== variableId({ key, scope }))
  return { turn, variables: value ? [...others, { key, scope }] : others }
}

/** A variable's field in the dialog. */
export interface AskedRow {
  id: string
  key: string
  scope: VariableScope
  secret: boolean
  description?: string
  /** A value reaches that scope (an inherited one too). */
  set: boolean
  /** The value is saved at that very scope: emptying the field clears it. */
  own: boolean
  /** The value that reaches it, when it is not secret: a secret's never comes to the chat. */
  saved: string
}

/** The fields of these variables as the settings are now. A name no longer saved is a secret without a value. */
export function variableRows(settings: Pick<Settings, 'env' | 'projects'>, project: string, links: VariableLink[]): AskedRow[] {
  const table = new Map(variableTable(settings, project).map((row) => [row.key, row]))
  return links.map((link) => {
    const row = table.get(link.key)
    const cell = row?.cells[link.scope]
    const secret = row?.secret ?? true
    const value = cell?.state === 'set' || cell?.state === 'inherited' ? cell.value : undefined
    return {
      id: variableId(link),
      key: link.key,
      scope: link.scope,
      secret,
      description: row?.description,
      set: value !== undefined,
      own: cell?.state === 'set',
      saved: secret ? '' : (value ?? '')
    }
  })
}

/**
 * The dialog's title, naming the environment when the values are all for one. Values for several places: `places`, and
 * each field says its own, or two fields of one name would look the same.
 */
export function dialogTitle(rows: Pick<AskedRow, 'scope'>[], project: ProjectSettings | undefined): { title: string; places: boolean } {
  const scopes = [...new Set(rows.map((row) => row.scope))]
  const places = scopes.length > 1
  return { title: !places && scopes[0] && scopeEnvironmentId(scopes[0]) ? `Variables for ${scopeLabel(scopes[0], project)}` : 'Variables', places }
}

/** The field to type in first: the clicked variable's when it has no value, else the first without one, else the clicked one's. */
export function firstField(rows: AskedRow[], clicked: string): string {
  if (rows.some((row) => row.id === clicked && !row.set)) return clicked
  return rows.find((row) => !row.set)?.id ?? clicked
}

/** What the fields hold now, by row id: only those typed in. */
export type Drafts = Readonly<Record<string, string>>

/** Whether a row's field differs from what is saved. An empty secret field is none typed; an inherited value cannot be emptied here. */
function changed(row: AskedRow, draft: string | undefined): draft is string {
  if (draft === undefined) return false
  if (row.secret) return draft !== ''
  return draft !== row.saved && (draft !== '' || row.own)
}

/** Whether the variable has a value once the dialog is saved. */
function filled(row: AskedRow, draft: string | undefined): boolean {
  if (draft) return true
  if (draft === undefined || row.secret) return row.set
  return row.set && !row.own
}

export interface FormState {
  /** What Save saves, in the fields' order. */
  changes: { row: AskedRow; value: string }[]
  /** Saving also lets the agent carry on: the button says so. */
  canContinue: boolean
}

/**
 * What saving does. The agent carries on when this answer is what it waits on (`latest`, and it is not working), and
 * the last missing value comes in. `resuming`: a save that was to continue stopped half way, so its values saved meanwhile
 * no longer count as missing.
 */
export function formState(rows: AskedRow[], drafts: Drafts, { latest, running, resuming = false }: { latest: boolean; running: boolean; resuming?: boolean }): FormState {
  const changes = rows.flatMap((row) => {
    const draft = drafts[row.id]
    return changed(row, draft) ? [{ row, value: draft }] : []
  })
  const missing = resuming || rows.some((row) => !row.set)
  return { changes, canContinue: latest && !running && missing && rows.every((row) => filled(row, drafts[row.id])) }
}
