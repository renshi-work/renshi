import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { CopyIcon, ExternalLinkIcon, FolderOpenIcon, GitCompareIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { IS_WINDOWS } from '../../../shared/core/platform'
import { DropdownMenuItem, DropdownMenuSeparator } from '@renshi/design/components/dropdown-menu'
import { useChatTargets } from '@/chat/chat-targets'
import { attachablesClient } from '@/lib/clients'
import { errorMessage } from '@/lib/errors'
import { useStore } from '@/lib/store'
import { projectFileUrl } from '@/lib/artifacts'
import { SHOW_IN_FOLDER } from '@/lib/platform'
import { baseName, pathInFolder, type NameEditing } from '@/workspace/list-tab'
import { FilePage, documentMediaSrc, fileView, isTextView, useAddToChat, type PathFile, type PathSegment } from '../../files/renderer'
import { isOpenableFile } from '../../files/shared'
import { OpenInItems, useCanOpenIn } from '../../open-in/renderer'
import type { ProjectFileComment } from '../shared'
import { projectFilesClient as client } from './client'
import { openFileLink } from './file-links'
import { filesKey, sessionFiles, useMediaVersion } from './session-files'
import { listFoldersAgain } from './use-folders'

/**
 * A file of the session's folder on the shared page (features/files `FilePage`): saved with ⌘S, with its comments. Keyed
 * by its path. `readOnly` (the reason, in the header): nothing typed, added, renamed or deleted.
 */
export function ProjectFilePage({
  sessionId,
  chatId,
  cwd,
  project,
  path,
  goTo,
  attachedRef,
  comments,
  changed,
  leading,
  onBack,
  onOpen,
  onOpenFolder,
  onShowDiff,
  editing,
  focusText,
  onRename,
  onDelete,
  onClose,
  readOnly
}: {
  sessionId: string
  chatId: ChatId
  /** The session's folder. */
  cwd: string
  /** The project's name: the path starts with it. */
  project: string
  path: string
  goTo?: { line: number }
  /** The id of the file's chip in the active chat's next message. */
  attachedRef: string | undefined
  /** Those of every file. */
  comments: ProjectFileComment[]
  /** It has uncommitted changes. */
  changed: boolean
  leading?: ReactNode
  onBack?: () => void
  onOpen: (path: string) => void
  /** A folder of the path's menus: it opens in the tree. */
  onOpenFolder: (path: string) => void
  onShowDiff: (path: string) => void
  /** Its name typed in the header (Rename while the list is not on screen). */
  editing: NameEditing | null
  /** Just made: the caret goes in it. */
  focusText?: boolean
  /** Left out with `onDelete`: a read-only page has neither. */
  onRename?: () => void
  onDelete?: () => void
  /** It was deleted, and the user closed it. */
  onClose: () => void
  readOnly?: string
}) {
  const [failed, setFailed] = useState('')
  const run = (action: Promise<unknown>) => {
    setFailed('')
    void action.catch((err) => setFailed(errorMessage(err)))
  }
  const absolute = pathInFolder(cwd, path)
  const folder = path.split('/').slice(0, -1).join('/')
  const media = !isTextView(fileView(path))
  const version = useMediaVersion(sessionId, media ? path : null)
  // Gone from the disk: nothing left to rename or delete, only Close.
  const deleted = useStore(sessionFiles(sessionId).store, (all) => !!all.get(path)?.deleted) || (media && version === null)
  const canOpenIn = useCanOpenIn()
  const chatTargets = useChatTargets()
  const onAddToChat = useAddToChat(sessionId, path)

  const filesIn = (dir: string) => async (): Promise<PathFile[]> =>
    (await client.list(sessionId, dir)).map((entry) => ({
      label: entry.name,
      folder: entry.dir,
      current: entry.path === path,
      onSelect: () => (entry.dir ? onOpenFolder(entry.path) : onOpen(entry.path))
    }))
  const folders = folder ? folder.split('/') : []
  const segments: PathSegment[] = [
    { label: project, files: filesIn('') },
    ...folders.map((label, i) => ({ label, files: filesIn(folders.slice(0, i + 1).join('/')) })),
    { label: baseName(path), editing }
  ]
  const openable = isOpenableFile(path)
  const openInDefaultApp = () => run(client.open(sessionId, path))
  const reveal = () => run(client.reveal(sessionId, path))
  const copy = (text: string) => run(navigator.clipboard.writeText(text))

  const list = useMemo(() => comments.filter((c) => c.path === path), [comments, path])
  return (
    <FilePage
      files={sessionFiles(sessionId)}
      id={path}
      path={path}
      goTo={goTo}
      focusText={focusText}
      header={{
        path: segments,
        leading,
        onBack,
        attached: !!attachedRef,
        onAttach: () => run(attachedRef ? attachablesClient.attach(chatId, attachedRef, false) : client.attach(chatId, absolute)),
        menu: [
          ...(deleted || !onRename ? [] : [[{ icon: PencilIcon, label: 'Rename', keys: 'f2', onSelect: onRename }]]),
          [
            { icon: CopyIcon, label: 'Copy path', onSelect: () => copy(absolute) },
            { icon: CopyIcon, label: 'Copy relative path', onSelect: () => copy(IS_WINDOWS ? path.replaceAll('/', '\\') : path) }
          ],
          [
            ...(changed ? [{ icon: GitCompareIcon, label: 'Show diff', onSelect: () => onShowDiff(path) }] : []),
            ...(canOpenIn || openable ? [{
              icon: ExternalLinkIcon,
              label: 'Open in',
              submenu: (
                <>
                  <OpenInItems sessionId={sessionId} path={path} Item={DropdownMenuItem} />
                  {canOpenIn && openable && <DropdownMenuSeparator />}
                  {openable && (
                    <DropdownMenuItem onSelect={openInDefaultApp}>
                      <ExternalLinkIcon />
                      Default app
                    </DropdownMenuItem>
                  )}
                </>
              )
            }] : []),
            { icon: FolderOpenIcon, label: SHOW_IN_FOLDER, onSelect: reveal }
          ],
          ...(deleted || !onDelete ? [] : [[{ icon: Trash2Icon, label: 'Delete', keys: 'delete', destructive: true, onSelect: onDelete }]])
        ]
      }}
      // Deleted: no address, so it says so.
      mediaUrl={version === null ? '' : projectFileUrl(sessionId, path, version)}
      documentMedia={useCallback((src: string) => documentMediaSrc(path, src, (at) => projectFileUrl(sessionId, at)), [sessionId, path])}
      addMedia={
        readOnly
          ? undefined
          : async (added) => {
              const copy = await client.addMedia(sessionId, path, added)
              listFoldersAgain()
              return copy
            }
      }
      onOpenFile={(href) => void openFileLink({ sessionId, cwd, from: folder, href, show: onOpen })}
      comments={{
        list,
        // As an artifact's: the file's chip goes to the chat on screen, the one picked or a new one, which then shows.
        async add(anchor, body, chat) {
          const { ref } = await client.addComment(sessionId, chat === undefined ? chatId : chat, path, { anchor, body })
          if (chat === null) chatTargets?.newChat(ref)
          else chatTargets?.show(chat ?? chatId)
        },
        update: (id, patch) => client.updateComment(sessionId, id, patch),
        reply: (id, body) => client.reply(sessionId, id, body),
        remove: (id) => client.deleteComment(sessionId, id),
        async attach() {
          await client.attach(chatId, absolute)
          chatTargets?.show(chatId)
        }
      }}
      onAddToChat={onAddToChat}
      elsewhere={{ ...(openable && { inDefaultApp: openInDefaultApp }), reveal }}
      onClose={onClose}
      filesKey={filesKey(sessionId)}
      error={failed}
      readOnly={readOnly}
    />
  )
}
