import type { CommentAnchor, SentComment } from '../shared'

/** Lines of a commented passage of code the agent is shown; it has the file for the rest. */
const MAX_LINES = 30

/** "line 4", "lines 4-8". */
function lines({ line, end }: Extract<CommentAnchor, { type: 'line' }>): string {
  return end && end > line ? `lines ${line}-${end}` : `line ${line}`
}

/** Where a comment points, in one line for the agent's list of comments. */
export function anchorBrief(anchor: CommentAnchor): string {
  if (anchor.type === 'file') return 'whole file'
  if (anchor.type === 'text') return `"${anchor.quote}"`
  const [first, ...more] = anchor.text.trim().split('\n')
  return `${lines(anchor)}${first ? ` (\`${first.trim()}${more.length ? ' …' : ''}\`)` : ''}`
}

/** Where a comment points, for the agent: several lines of code go in a block of their own, as they are. */
function anchorText(anchor: CommentAnchor): string {
  if (anchor.type === 'file') return 'the whole file'
  if (anchor.type === 'text') return `"${anchor.quote.replace(/\s+/g, ' ')}"`
  const text = anchor.text.replace(/^\n+|\s+$/g, '')
  if (!text.includes('\n')) return `${anchor.column === undefined ? '' : 'a part of '}${lines(anchor)}: \`${text.trim()}\``
  const code = text.split('\n')
  const cut = code.length > MAX_LINES ? [...code.slice(0, MAX_LINES), `… (${code.length - MAX_LINES} more lines)`] : code
  // Longer than any run of backticks in the code, so the code cannot end the block.
  const fence = '`'.repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map((run) => run.length + 1)))
  return [`${lines(anchor)}:`, fence, ...cut, fence].join('\n')
}

/**
 * The comments that go out with a file, under its section of the message. `file`: the file of a folder each one is on.
 * `canReply`: the chat has the artifact tools (its profile); without them the agent answers the comments in the chat.
 */
export function commentsSection(comments: (SentComment & { file?: string })[], canReply: boolean): string[] {
  const out = [
    '',
    `## Comments (${comments.length})`,
    canReply
      ? 'Address each one in the file, then answer it with reply_to_comment on the "qa" server, using its id: what you changed, or a question. The user resolves comments after reviewing your replies.'
      : 'Address each one in the file, then answer them in your reply (quote each comment briefly): what you changed, or a question. The user resolves comments after reviewing your answers.'
  ]
  for (const c of comments) {
    out.push('', `### Comment ${c.id}`, `- On ${c.file ? `${c.file}, ` : ''}${anchorText(c.anchor)}`)
    for (const reply of c.replies) out.push(`- Earlier, ${reply.author === 'agent' ? 'you' : 'the user'}: ${reply.body.replace(/\s+/g, ' ')}`)
    out.push('', ...c.body.split('\n').map((line) => `> ${line}`))
  }
  return out
}
