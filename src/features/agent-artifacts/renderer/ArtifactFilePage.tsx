import { useCallback, useEffect, useState } from 'react'
import { isOpenableFile } from '../../files/shared'
import { FilePage, documentMediaSrc, fileView, useAddToChat, type PageHeaderProps } from '../../files/renderer'
import type { ChatId } from '../../../shared/core/ids'
import type { AgentArtifact, ArtifactComment, ArtifactVersion } from '../shared'
import { useChatTargets } from '@/chat/chat-targets'
import { agentArtifactFileUrl } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { isMarkdownFile } from '@/workspace/list-tab'
import { artifactFileId, artifactFiles, artifactFilesKey, diskFile, nameArtifactFile } from './artifact-files'
import { ArtifactVersionsDialog } from './ArtifactVersionsDialog'
import { agentArtifactsClient as client } from './client'
import { authorLabel } from './lib'

/** Whether a file of an artifact has versions: a text file does, whatever its type. */
export const hasVersions = (path: string) => ['markdown', 'csv', 'text'].includes(fileView(path))

/**
 * A file of an artifact on the shared page (features/files `FilePage`): saved by itself, with its comments and versions.
 * Keyed by the file.
 */
export function ArtifactFilePage({
  sessionId,
  chatId,
  artifact,
  file,
  path,
  comments,
  header,
  error,
  history,
  onHistory,
  onOpenFile,
  onClose
}: {
  sessionId: string
  chatId: ChatId
  artifact: AgentArtifact
  /** The file inside a folder, "" for a document or file at the top. */
  file: string
  /** As the agent names it, for a passage added to the chat. */
  path: string
  /** The artifact's comments. */
  comments: ArtifactComment[]
  header: PageHeaderProps
  /** An action of the tab failed. */
  error?: string
  /** "Version history…" is open. */
  history: boolean
  onHistory: (open: boolean) => void
  /** A link to a file was clicked in the document. */
  onOpenFile: (href: string) => void
  /** A deleted file was closed. */
  onClose: (asked: boolean) => void
}) {
  const files = artifactFiles(sessionId)
  const id = artifactFileId(artifact.id, file)
  const name = file || artifact.path
  const writing = !!artifact.writing
  const [failed, setFailed] = useState('')
  const run = (action: Promise<unknown>) => {
    setFailed('')
    void action.catch((err) => setFailed(errorMessage(err)))
  }

  // The agent wrote something in the artifact, took it away or stopped: the file is looked at again.
  const gone = !!artifact.gone
  useEffect(() => {
    if (gone || artifact.updatedBy === 'agent' || files.get(id)?.writing) files.changed(id, { by: 'agent', writing })
  }, [files, id, artifact.updatedAt, artifact.updatedBy, gone, writing])
  useEffect(() => nameArtifactFile(id, file ? `${artifact.path}/${file}` : artifact.path), [id, artifact.path, file])

  // ---- versions ----------------------------------------------------------------------------

  const [shown, setShown] = useState<{ version: ArtifactVersion; text: string } | null>(null)
  const view = async (version: ArtifactVersion) => {
    await files.save(id)
    setShown({ version, text: await client.version(sessionId, artifact.id, file, version.id) })
  }
  const restore = async (version: ArtifactVersion) => {
    // What was just typed is saved first, so it is the version before this one; what cannot be is kept as one.
    if (!(await files.save(id)) && !(await files.keep(id))) throw new Error('Nothing was restored: your unsaved edits could not be kept first.')
    files.show(id, diskFile(await client.restore(sessionId, artifact.id, file, version.id)))
    setShown(null)
  }

  // ---- comments and the chat -----------------------------------------------------------------

  const chatTargets = useChatTargets()
  const onAddToChat = useAddToChat(sessionId, path)
  const media = useCallback(
    (src: string) => documentMediaSrc(artifact.type === 'folder' ? file : artifact.path, src, (at) => agentArtifactFileUrl(sessionId, artifact.id, at)),
    [sessionId, artifact.id, artifact.type, artifact.path, file]
  )

  return (
    <>
      <FilePage
        files={files}
        id={id}
        path={name}
        header={header}
        noun={isMarkdownFile(name) ? 'document' : 'file'}
        // Another address after each change: the window keeps what it loaded from one.
        mediaUrl={`${agentArtifactFileUrl(sessionId, artifact.id, name)}?v=${artifact.updatedAt}`}
        documentMedia={media}
        onOpenFile={onOpenFile}
        mediaVersion={artifact.updatedAt}
        addMedia={isMarkdownFile(name) ? (added) => client.addMedia(sessionId, artifact.id, file, added) : undefined}
        comments={{
          list: comments.filter((c) => c.file === file),
          // The artifact's chip goes to the chat on screen, the one picked, or a new one; that chat then shows, the
          // caret in its composer (as after a browser comment), so Enter sends.
          async add(anchor, body, chat) {
            const { ref } = await client.addComment(sessionId, chat === undefined ? chatId : chat, artifact.id, { file, anchor, body })
            if (chat === null) chatTargets?.newChat(ref)
            else chatTargets?.show(chat ?? chatId)
          },
          update: (comment, patch) => client.updateComment(sessionId, comment, patch),
          reply: (comment, body) => client.reply(sessionId, comment, body),
          remove: (comment) => client.deleteComment(sessionId, comment),
          // The whole artifact's chip (not this file's): it carries the open comments.
          async attach() {
            await client.attach(chatId, artifact.id)
            chatTargets?.show(chatId)
          }
        }}
        onAddToChat={onAddToChat}
        elsewhere={{
          ...(isOpenableFile(name) && { inDefaultApp: () => run(client.open(sessionId, artifact.id, file)) }),
          reveal: () => run(client.reveal(sessionId, artifact.id, file || undefined))
        }}
        onClose={onClose}
        filesKey={artifactFilesKey(sessionId)}
        version={
          shown && {
            id: shown.version.id,
            text: shown.text,
            label: [`v${shown.version.number}`, authorLabel(shown.version.author), shown.version.label].filter(Boolean).join(' · '),
            onRestore: () => run(restore(shown.version)),
            onBack: () => setShown(null)
          }
        }
        error={failed || error}
      />
      <ArtifactVersionsDialog
        sessionId={sessionId}
        artifactId={artifact.id}
        file={file}
        open={history}
        onOpenChange={onHistory}
        onView={(version) => run(view(version))}
        onRestore={(version) => run(restore(version))}
      />
    </>
  )
}
