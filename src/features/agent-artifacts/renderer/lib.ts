import type { AgentArtifact, ArtifactComment, ArtifactRef } from '../shared'

/** The agent changed it since the user last looked. */
export const isUnread = (a: AgentArtifact) => a.updatedBy === 'agent' && a.updatedAt > (a.seenAt ?? 0)

/** The comments on one artifact (every file of a folder). */
export const commentsOf = (comments: ArtifactComment[], artifactId: string) => comments.filter((c) => c.artifactId === artifactId)

/** Saved but not sent yet. */
export const isPending = (c: ArtifactComment) => c.status === 'open'

export const isUnresolved = (c: ArtifactComment) => c.status !== 'resolved'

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
