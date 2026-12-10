import type { AgentArtifact, ArtifactComment, ArtifactRef, CommentAnchor } from '../shared'
import { agentArtifactFileUrl } from '@/lib/artifacts'

/** The agent changed it since the user last looked. */
export const isUnread = (a: AgentArtifact) => a.updatedBy === 'agent' && a.updatedAt > (a.seenAt ?? 0)

/** The comments on one artifact (every file of a folder). */
export const commentsOf = (comments: ArtifactComment[], artifactId: string) => comments.filter((c) => c.artifactId === artifactId)

/** Saved but not sent yet. */
export const isPending = (c: ArtifactComment) => c.status === 'open'

export const isUnresolved = (c: ArtifactComment) => c.status !== 'resolved'

/** What a comment points at, in one line. */
export function anchorLabel(c: { anchor: CommentAnchor; file?: string }): string {
  switch (c.anchor.type) {
    case 'text':
      return c.anchor.quote.replace(/\s+/g, ' ').trim()
    case 'line':
      return `L${c.anchor.line} · ${c.anchor.text.trim()}`
    case 'file':
      return c.file ? `Whole file · ${c.file}` : 'Whole document'
  }
}

/** The last thing that happened to an artifact: its write, the user's save or a comment. */
export function artifactActivity(a: AgentArtifact, comments: ArtifactComment[]): number {
  let at = a.updatedAt
  for (const c of comments) {
    if (c.artifactId !== a.id) continue
    at = Math.max(at, c.createdAt, c.resolvedAt ?? 0, ...c.replies.map((r) => r.createdAt))
  }
  return at
}

/** Newest activity first, with the one being written on top. */
export function sortAgentArtifacts(list: AgentArtifact[], comments: ArtifactComment[]): AgentArtifact[] {
  return [...list].sort((a, b) => {
    if (!!a.writing !== !!b.writing) return a.writing ? -1 : 1
    return artifactActivity(b, comments) - artifactActivity(a, comments)
  })
}

export const authorLabel = (author: 'agent' | 'user') => (author === 'agent' ? 'Agent' : 'You')

/** The unsent ref among a chat's attachments for exactly that file or sub-folder of a folder artifact ("/"-separated); unset or "" = the whole artifact. */
export function refFor(attached: ArtifactRef[], artifactId: string, file?: string): ArtifactRef | undefined {
  return attached.find((r) => r.artifactId === artifactId && (r.file ?? '') === (file ?? ''))
}

/** YAML front matter at the top of a markdown file, kept verbatim and put back on save. */
export function splitFrontMatter(text: string): { frontMatter: string; body: string } {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(text)
  if (!match) return { frontMatter: '', body: text }
  return { frontMatter: match[0], body: text.slice(match[0].length) }
}

export function joinFrontMatter(frontMatter: string, body: string): string {
  if (!frontMatter) return body
  return frontMatter.endsWith('\n') ? frontMatter + body : `${frontMatter}\n${body}`
}


/**
 * Where an image of a markdown artifact loads from: a path relative to the file, inside its artifact, comes
 * over renshi-artifact:// (`documentId` and "" for a top-level document, whose folder is the artifacts folder);
 * a URL (`https:`, `data:`…) as written; a path leaving the artifact, or an absolute one, nowhere.
 */
export function artifactImageSrc(sessionId: string, artifactId: string, file: string, src: string): string {
  if (/^[a-z][a-z\d+.-]*:/i.test(src)) return src
  if (src.startsWith('/') || src.startsWith('\\')) return ''
  const path = src.split(/[?#]/)[0]
  const parts = file.split('/').slice(0, -1)
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment !== '..') parts.push(safeDecode(segment))
    else if (!parts.pop()) return ''
  }
  return parts.length ? agentArtifactFileUrl(sessionId, artifactId, parts.join('/')) : ''
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}
