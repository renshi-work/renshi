import { existsSync } from 'node:fs'
import type { ChatId } from '../../../shared/core/ids'
import { CommentThreads, insideFolder } from '../../files/main'
import type { PageComment } from '../../files/shared'
import type { ProjectFileComment } from '../shared'
import { projectFileLabel } from './search'

/** The session file's own object: its `fileComments` (StoredSession), never a copy. */
export interface ProjectFileCommentsData {
  fileComments: ProjectFileComment[]
}

/**
 * The user's comments on the project's files, by the file's path relative to the session's folder. They are the
 * session's and never written in the project. A file that is gone (renamed, deleted, another branch checked out) keeps
 * its comments: they are its again when that path is back, and go only when the user deletes them or the session.
 */
export class ProjectFileComments {
  /** What happens to them once they exist, the same as on an artifact. */
  readonly threads: CommentThreads<ProjectFileComment>

  constructor(
    private data: ProjectFileCommentsData,
    private cwd: () => string,
    changed: () => void
  ) {
    this.threads = new CommentThreads({ list: () => data.fileComments, replace: (comments) => (data.fileComments = comments), changed })
  }

  get list(): ProjectFileComment[] {
    return this.data.fileComments
  }

  add(path: string, comment: Pick<ProjectFileComment, 'anchor' | 'body'>): ProjectFileComment {
    return this.threads.add({ path: this.key(path) }, comment)
  }

  /** The ones on that file not sent yet, now marked sent. */
  takeOpen(path: string, chatId: ChatId): ProjectFileComment[] {
    return this.threads.takeOpen((c) => c.path === path, chatId)
  }

  // ---- the agent's tools (agent-artifacts' `OtherComments`) ---------------------

  /**
   * Each one with its file's absolute path; `path` (absolute or relative to the session's folder): that file's only,
   * undefined when it names no file of the folder, there or commented.
   */
  located(path?: string): { comment: PageComment; path: string; gone: boolean }[] | undefined {
    let only: string | undefined
    if (path !== undefined) {
      try {
        only = this.key(path)
      } catch {
        return undefined
      }
    }
    const comments = this.list.filter((c) => only === undefined || c.path === only)
    if (path !== undefined && !comments.length && !existsSync(insideFolder(this.cwd(), path))) return undefined
    return comments.map((comment) => {
      const at = insideFolder(this.cwd(), comment.path)
      return { comment, path: at, gone: !existsSync(at) }
    })
  }

  has(id: string): boolean {
    return this.threads.has(id)
  }

  /** The agent's answer. */
  reply(id: string, body: string) {
    this.threads.reply(id, body, 'agent')
  }

  /** The path as it is kept, however it was written; throws for one that leaves the folder, or the folder itself. */
  private key(path: string): string {
    const key = projectFileLabel(this.cwd(), undefined, insideFolder(this.cwd(), path))
    if (!key) throw new Error('Only a file of the folder takes comments.')
    return key
  }
}
