/** How a tool call reads in the transcript and the approvals: its name and the one input that says what it does. */

/** "browser_click" -> "click"; "mcp__claude_ai_Linear__save_issue" -> "Linear: save issue". */
export function toolLabel(name: string): string {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name)
  if (mcp) return `${mcp[1].replace(/^claude_ai_/, '').replace(/_/g, ' ')}: ${mcp[2].replace(/_/g, ' ')}`
  return name.replace(/^browser_/, '').replace(/_/g, ' ')
}

export function toolSummary(name: string, input: unknown): string {
  if (!input || typeof input !== 'object') return ''
  const i = input as Record<string, unknown>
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
