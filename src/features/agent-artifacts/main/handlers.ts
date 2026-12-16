import type { Handlers } from '../../../shared/ipc-contract'
import type { ChatId } from '../../../shared/core/ids'
import type { WebGet } from '../../files/main'
import { isOpenableFile } from '../../files/shared'
import type { AgentArtifactsCalls } from '../shared'
import type { SessionAgentArtifacts } from './session-artifacts'

/** What the IPC handlers need from the app. */
export interface AgentArtifactsHandlersDeps {
  /** The agent artifacts of an open session (throws when it is not open). */
  artifacts(sessionId: string): SessionAgentArtifacts
  /** The agent artifacts of the session an open chat is in (throws when the chat is closed or gone). */
  chatArtifacts(chatId: ChatId): SessionAgentArtifacts
  /** Opens a file with the default app; resolves with an error message, empty when it worked (Electron's `shell.openPath`). */
  openPath(path: string): Promise<string>
  /** "Finder", "File Explorer"…: where a file that is not opened from the app can be shown. */
  fileManager: string
  /** Shows a file or folder in the file manager (Electron's `shell.showItemInFolder`). */
  showInFolder(path: string): void
  /** Downloads a picture the user adds to a document by its address (features/links `webGet`). */
  webGet: WebGet
  /** For telemetry: where a comment's chip went (the chat on screen, another, a new one). */
  captureTarget(chatId: ChatId | null): 'on_screen' | 'other' | 'new'
  track(event: 'artifact_comment_added', properties: { target: 'on_screen' | 'other' | 'new' }): void
  track(event: 'artifact_entry_renamed', properties: { folder: boolean }): void
}

/** Main's side of `window.api.agentArtifacts`. */
export function agentArtifactsHandlers(deps: AgentArtifactsHandlersDeps): Handlers<AgentArtifactsCalls> {
  const store = (sessionId: string) => deps.artifacts(sessionId).store
  return {
    async entries(sessionId, artifactId) {
      return store(sessionId).entries(artifactId)
    },
    read: (sessionId, artifactId, file) => store(sessionId).read(artifactId, file),
    async open(sessionId, artifactId, file) {
      const path = deps.artifacts(sessionId).revealPath(artifactId, file)
      if (!isOpenableFile(path)) throw new Error(`This type of file is not opened from the app. Show it in ${deps.fileManager} instead.`)
      const error = await deps.openPath(path)
      if (error) throw new Error(error)
    },
    async writeText(sessionId, artifactId, file, text, baseMtime) {
      return store(sessionId).writeText(artifactId, file, text, baseMtime)
    },
    addMedia: async (sessionId, artifactId, file, media) => store(sessionId).addMedia(artifactId, file, media, deps.webGet),
    async keepUnsaved(sessionId, artifactId, file, edits) {
      store(sessionId).keepUnsaved(artifactId, file, edits)
    },
    async unsaved(sessionId) {
      return store(sessionId).unsaved()
    },
    async rename(sessionId, artifactId, title) {
      store(sessionId).rename(artifactId, title)
    },
    async renameEntry(sessionId, artifactId, file, name) {
      const renamed = deps.artifacts(sessionId).renameEntry(artifactId, file, name)
      deps.track('artifact_entry_renamed', { folder: renamed.folder })
      return { file: renamed.file }
    },
    async delete(sessionId, artifactId, file) {
      if (file) store(sessionId).forgetFile(artifactId, file)
      else deps.artifacts(sessionId).delete(artifactId)
    },
    async reveal(sessionId, artifactId, file) {
      deps.showInFolder(deps.artifacts(sessionId).revealPath(artifactId, file))
    },
    async seen(sessionId, artifactId) {
      store(sessionId).markSeen(artifactId)
    },
    async versions(sessionId, artifactId, file) {
      return store(sessionId).versions(artifactId, file)
    },
    async version(sessionId, artifactId, file, versionId) {
      return store(sessionId).readVersion(artifactId, file, versionId)
    },
    async restore(sessionId, artifactId, file, versionId) {
      return store(sessionId).restore(artifactId, file, versionId)
    },
    async attach(chatId, artifactId, file) {
      return deps.chatArtifacts(chatId).attach(chatId, artifactId, file).id
    },
    async addComment(sessionId, chatId, artifactId, comment) {
      const artifacts = deps.artifacts(sessionId)
      // The chip goes to a chat of the same session (null: a new chat, which adopts it).
      if (chatId && deps.chatArtifacts(chatId) !== artifacts) throw new Error('That chat is in another session.')
      const added = artifacts.addComment(chatId, artifactId, comment)
      deps.track('artifact_comment_added', { target: deps.captureTarget(chatId) })
      return added
    },
    async updateComment(sessionId, commentId, patch) {
      store(sessionId).threads.update(commentId, patch)
    },
    async reply(sessionId, commentId, body) {
      store(sessionId).threads.reply(commentId, body, 'user')
    },
    async deleteComment(sessionId, commentId) {
      store(sessionId).threads.delete(commentId)
    }
  }
}
