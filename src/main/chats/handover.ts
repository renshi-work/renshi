/**
 * The hand-over: a branched chat whose agent cannot copy its own conversation (`EXACT_BRANCH`) gets it as a file of
 * the context folder, which its first message asks the agent to read. Pure: what the file says, from the items copied.
 */
import { attachableTitle } from '../../shared/attachables'
import type { TranscriptItem } from '../../shared/core/transcript'

/** The context folder's file a branched chat's hand-over is written to. */
export const handoverFile = (slot: number) => `chat-${slot}-earlier.md`

/** The one input that says what a call did (its command, URL, file, pattern…), on one line. */
function callTarget(input: unknown): string {
  if (!input || typeof input !== 'object') return ''
  const i = input as Record<string, unknown>
  const value = i.description ?? i.command ?? i.url ?? i.file_path ?? i.path ?? i.pattern ?? i.query ?? i.title ?? i.name
  if (typeof value !== 'string') return ''
  const line = value.replace(/\s+/g, ' ').trim()
  return line.length > 160 ? `${line.slice(0, 160)}…` : line
}

/** The conversation up to the branch point as Markdown: each message, the agent's words, its calls one line each. */
export function handoverMarkdown(items: TranscriptItem[], fromName: string): string {
  const out = [
    `# Earlier conversation: "${fromName}"`,
    '',
    `This chat was branched from the chat "${fromName}". Below is what was said there up to the branch point, oldest first. Tool calls are listed by what they did; their output is not kept.`
  ]
  let calls: string[] = []
  const flush = () => {
    if (calls.length) out.push('', ...calls)
    calls = []
  }
  for (const item of items) {
    switch (item.kind) {
      case 'user': {
        flush()
        const attached = (item.artifacts ?? []).map(attachableTitle)
        out.push('', '## The user', '', item.text || '(attachments only)')
        if (attached.length) out.push('', `Attached: ${attached.join(', ')}`)
        break
      }
      case 'assistant':
        if (!item.text.trim()) break
        flush()
        out.push('', '## You', '', item.text.trim())
        break
      case 'tool':
        // A subagent's own calls are left out: its row is the call that started it.
        if (item.parent || !item.name) break
        calls.push(`- ${item.name}${callTarget(item.input) ? `: ${callTarget(item.input)}` : ''}${item.status === 'error' && !item.stopped ? ' (failed)' : ''}`)
        break
      case 'notice':
        flush()
        out.push('', `> ${item.level === 'error' ? 'Error' : 'Note'}: ${item.text.replace(/\n/g, '\n> ')}`)
        break
      case 'turn-end':
        flush()
        if (item.stopped) out.push('', '> The user stopped this turn.')
        break
    }
  }
  flush()
  return `${out.join('\n')}\n`
}
