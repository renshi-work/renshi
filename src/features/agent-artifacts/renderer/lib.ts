import type { AgentArtifact, ArtifactComment, ArtifactRef } from '../shared'
import { agentArtifactFileUrl } from '@/lib/artifacts'

export { anchorLabel, isPending, isUnresolved } from '../../files/shared'

/** The agent changed it since the user last looked. */
export const isUnread = (a: AgentArtifact) => a.updatedBy === 'agent' && a.updatedAt > (a.seenAt ?? 0)

/** The comments on one artifact (every file of a folder). */
export const commentsOf = (comments: ArtifactComment[], artifactId: string) => comments.filter((c) => c.artifactId === artifactId)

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

/**
 * The one gate for what a markdown artifact loads by itself (images, video, audio, posters): where `src` loads from, or
 * "" when it must not. An allow list: a path relative to the file, inside its artifact, comes over renshi-artifact://
 * (`documentId` and "" for a top-level document, whose folder is the artifacts folder), and an image written into the
 * file (`data:image/…`) as written. Never the web: the agent may have been made to write an address that carries the
 * user's data, and opening the document would send it.
 */
export function artifactMediaSrc(sessionId: string, artifactId: string, file: string, src: string): string {
  const address = src.trim()
  if (/^data:image\//i.test(address)) return address
  if (/^[a-z][a-z\d+.-]*:/i.test(address) || /^[/\\]/.test(address)) return ''
  const parts = file.split('/').slice(0, -1)
  for (const written of address.split(/[?#]/)[0].split('/')) {
    const segment = safeDecode(written)
    if (segment === '' || segment === '.') continue
    // An encoded separator would make a path of its own out of one name.
    if (/[/\\]/.test(segment)) return ''
    if (segment !== '..') parts.push(segment)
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
