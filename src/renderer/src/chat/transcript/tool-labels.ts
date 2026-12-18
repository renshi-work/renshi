/** How a tool call reads in the transcript and the approvals: its name and the one input that says what it does. */

/** The routine tools in plain words: they are on the `settings` server, and no setting. */
const ROUTINE_TOOLS: Record<string, string> = {
  mcp__settings__list_routines: 'List routines',
  mcp__settings__read_routine: 'Read a routine',
  mcp__settings__create_routine: 'Create a routine',
  mcp__settings__change_routine: 'Change a routine',
  mcp__settings__pause_routine: 'Pause or resume a routine',
  mcp__settings__run_routine: 'Run a routine now',
  mcp__settings__delete_routine: 'Delete a routine'
}

/** "browser_click" -> "click"; "mcp__claude_ai_Linear__save_issue" -> "Linear: save issue". */
export function toolLabel(name: string): string {
  if (ROUTINE_TOOLS[name]) return ROUTINE_TOOLS[name]
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name)
  if (mcp) return `${mcp[1].replace(/^claude_ai_/, '').replace(/_/g, ' ')}: ${mcp[2].replace(/_/g, ' ')}`
  return name.replace(/^browser_/, '').replace(/_/g, ' ')
}

export function toolSummary(name: string, input: unknown): string {
  if (!input || typeof input !== 'object') return ''
  const i = input as Record<string, unknown>
  // The routine, by the name the agent gave; an id says nothing.
  if (ROUTINE_TOOLS[name]) {
    const named = i.routine ?? i.name
    return typeof named === 'string' && !/^[\da-f]{8}-[\da-f-]+$/i.test(named) ? named.trim() : ''
  }
  // `script` / `instructions`: the project tools' one-field writes (set_setup_script, set_project_instructions).
  const first = i.command ?? i.url ?? i.file_path ?? i.path ?? i.pattern ?? i.query ?? i.title ?? i.script ?? i.instructions ?? i.name
  if (typeof first === 'string') return first.replace(/\s+/g, ' ').trim()
  if (name === 'browser_type') return `${i.element ?? i.ref ?? ''} ← "${String(i.text ?? '').slice(0, 60)}"`
  for (const key of ['element', 'ref', 'key', 'text', 'description']) {
    if (i[key]) return String(i[key])
  }
  const json = JSON.stringify(input)
  return json === '{}' ? '' : json
}

/** A tool by its own name, as a result's tab says it: the title its server gives, else its name in words ("Search mail"). */
export function toolTitle(name: string, title?: string): string {
  if (title?.trim()) return title.trim()
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name)
  const words = (mcp ? mcp[2].replace(/_/g, ' ') : toolLabel(name)).trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * The tabs of a result's frame, one a call: each named by its tool; two that would share a name are told apart by what
 * the agent gave the call (its short title, or the one input that says what it does).
 */
export function tabNames(calls: readonly { name: string; input: unknown; page?: { title?: string } }[]): string[] {
  const names = calls.map((call) => toolTitle(call.name, call.page?.title))
  return names.map((name, i) => (names.filter((n) => n === name).length > 1 ? toolSummary(calls[i].name, calls[i].input) || name : name))
}
