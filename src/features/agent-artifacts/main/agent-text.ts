import { dirname } from 'node:path'
import type { ArtifactRef, CommentAnchor } from '../shared'

/** The briefing's "# Artifacts you write": where long-form output goes and how comments come back. `artifactsDir`: the session's artifacts folder; `results`: the profile records results (a testing chat). */
export function agentArtifactsSection(artifactsDir: string, results: boolean): string {
  const examples = results ? 'test plans, test cases, reports, analyses, generated test data' : 'plans, specifications, reports, analyses, documentation drafts'
  return `
# Artifacts you write
Long-form output the user should read, review or edit (${examples}) goes in ${artifactsDir}, never only in the chat. The user sees it in the Artifacts tab, edits it there and comments on passages.
- A document is one markdown file at the top of that folder; several related files go in one top-level folder (any file types, nested folders allowed). Any other file at the top (a CSV, JSON, a script, a PDF) is an artifact of its own; the user edits and comments text files like documents.
- A document with images, video (mp4, webm) or audio (mp3, m4a, wav, ogg) is a folder: README.md and the files beside it, referenced by a relative path, \`![what it shows](media/login-error.png)\`. Copy a screenshot or a recording into that folder to show it. Never a web address, an absolute path or SVG: they are not shown.
- Call create_artifact (on the "qa" server) to get the path and give it a title, or set_artifact_title after writing. Use clear markdown: headings, lists, tables.
- Re-read an artifact before editing it: the user may have changed it. Edit it in place rather than writing a copy.
- The user's comments arrive with their message under "Artifact: …", each with an id and the passage it is about. Change the file, then answer every comment with reply_to_comment: what you changed, or a question when you disagree or need more. Never consider a comment closed yourself: the user reviews your replies and resolves them. list_artifact_comments shows them all.
- In the chat, say briefly what you wrote and where; do not paste the whole document.
`
}

/** Where a comment points, for the agent. */
export function anchorText(anchor: CommentAnchor): string {
  if (anchor.type === 'file') return 'the whole file'
  if (anchor.type === 'line') {
    const lines = anchor.end && anchor.end > anchor.line ? `lines ${anchor.line} to ${anchor.end}` : `line ${anchor.line}`
    const text = anchor.text.trim()
    return text.includes('\n') ? `${lines}:\n\`\`\`\n${anchor.text}\n\`\`\`` : `${lines}: \`${text}\``
  }
  return `"${anchor.quote.replace(/\s+/g, ' ')}"`
}

/** One of the agent's artifacts handed back with the message, with the user's comments on it. */
/** `canReply`: the chat has the artifact tools (its profile); without them the agent answers the comments in the chat. */
export function artifactRefPrompt(ref: ArtifactRef, canReply = true): string {
  if (ref.file) {
    // A file or sub-folder inside a folder artifact: no comments travel with it (commenting attaches the whole artifact).
    const what = ref.fileType === 'dir' ? 'folder' : 'file'
    const folder = ref.file.split('/').reduce((path) => dirname(path), ref.path)
    return [
      `# Artifact ${what}: ${ref.title}`,
      `The user refers to the ${what} ${ref.file} inside the folder you wrote at ${folder}${ref.folder ? ` (the artifact "${ref.folder}")` : ''}: ${ref.path}. Re-read it before changing it: the user may have edited it.`
    ].join('\n')
  }
  const lines = [
    `# Artifact: ${ref.title}`,
    `The user refers to the ${ref.type} you wrote at ${ref.path}. Re-read it before changing it: the user may have edited it.`
  ]
  if (!ref.comments.length) return lines.join('\n')
  lines.push(
    '',
    `## Comments (${ref.comments.length})`,
    canReply
      ? 'Address each one in the file, then answer it with reply_to_comment on the "qa" server, using its id: what you changed, or a question. The user resolves comments after reviewing your replies.'
      : 'Address each one in the file, then answer them in your reply (quote each comment briefly): what you changed, or a question. The user resolves comments after reviewing your answers.'
  )
  for (const c of ref.comments) {
    lines.push('', `### Comment ${c.id}`, `- On ${c.file ? `${c.file}, ` : ''}${anchorText(c.anchor)}`)
    for (const reply of c.replies) lines.push(`- Earlier, ${reply.author === 'agent' ? 'you' : 'the user'}: ${reply.body.replace(/\s+/g, ' ')}`)
    lines.push('', ...c.body.split('\n').map((line) => `> ${line}`))
  }
  return lines.join('\n')
}

