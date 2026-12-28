import { useEffect, useState } from 'react'
import { ClipboardPasteIcon, CopyIcon, ExternalLinkIcon, FilePlusIcon, FolderOpenIcon, FolderPlusIcon, GitCompareIcon, PaperclipIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { IS_WINDOWS } from '../../../shared/core/platform'
import { OpenInItems, useCanOpenIn } from '../../open-in/renderer'
import {
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger
} from '@renshi/design/components/context-menu'
import { SHOW_IN_FOLDER } from '@/lib/platform'
import { shortcutLabel } from '@/lib/shortcuts'
import { ignore, report } from '@/lib/report'
import { copiedFiles } from '../../files/renderer'
import { isOpenableFile } from '../../files/shared'
import { pathInFolder } from '@/workspace/list-tab'
import { projectFilesClient } from './client'
import type { FileRow } from './file-rows'

const copy = (text: string) => report(navigator.clipboard.writeText(text), 'Could not copy the path')

/**
 * The right-click menu of a row of the Files tree: a deleted file only has its paths and its diff. Rename, Delete and New
 * act through the tab; left out (a read-only tab), they are not there.
 */
export function FileMenu({
  row,
  sessionId,
  chatId,
  cwd,
  changed,
  onShowDiff,
  onRename,
  onDelete,
  onCreate,
  onCopy,
  onPaste
}: {
  row: FileRow
  sessionId: string
  /** The chat whose next message Attach goes to. */
  chatId: ChatId
  /** The session's folder. */
  cwd: string
  /** The file has uncommitted changes. */
  changed: boolean
  onShowDiff: (path: string) => void
  onRename?: (path: string, folder: boolean) => void
  onDelete?: (path: string, folder: boolean) => void
  /** A folder's New file, New folder: made inside it. */
  onCreate?: (parent: string, kind: 'file' | 'folder') => void
  /** Copy: the file or folder on the system's clipboard. */
  onCopy: (path: string) => void
  /** A folder's Paste: the files copied elsewhere (absolute paths) copied inside it. Left out with New: read-only. */
  onPaste?: (folder: string, sources: string[]) => void
}) {
  const { path, dir } = row.entry
  const canOpenIn = useCanOpenIn(dir)
  const onDisk = !row.deleted
  const openable = !dir && isOpenableFile(path)
  const absolute = pathInFolder(cwd, path)
  return (
    <>
      {onDisk && dir && onCreate && onPaste && (
        <>
          <FolderItems onCreate={(kind) => onCreate(path, kind)} onPaste={(sources) => onPaste(path, sources)} />
          <ContextMenuSeparator />
        </>
      )}
      {onDisk && (
        <>
          <ContextMenuGroup>
            <ContextMenuItem onSelect={() => report(projectFilesClient.attach(chatId, absolute), 'Could not attach it')}>
              <PaperclipIcon />
              Attach to chat
            </ContextMenuItem>
          </ContextMenuGroup>
          <ContextMenuSeparator />
          {onRename && (
            <>
              <ContextMenuGroup>
                <ContextMenuItem onSelect={() => onRename(path, dir)}>
                  <PencilIcon />
                  Rename
                  <ContextMenuShortcut>{shortcutLabel('f2')}</ContextMenuShortcut>
                </ContextMenuItem>
              </ContextMenuGroup>
              <ContextMenuSeparator />
            </>
          )}
        </>
      )}
      <ContextMenuGroup>
        {onDisk && (
          <ContextMenuItem onSelect={() => onCopy(path)}>
            <CopyIcon />
            Copy
            <ContextMenuShortcut>{shortcutLabel('mod+c')}</ContextMenuShortcut>
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={() => copy(absolute)}>
          <CopyIcon />
          Copy path
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => copy(IS_WINDOWS ? path.replaceAll('/', '\\') : path)}>
          <CopyIcon />
          Copy relative path
        </ContextMenuItem>
      </ContextMenuGroup>
      {(onDisk || changed) && <ContextMenuSeparator />}
      <ContextMenuGroup>
        {changed && (
          <ContextMenuItem onSelect={() => onShowDiff(path)}>
            <GitCompareIcon />
            Show diff
          </ContextMenuItem>
        )}
        {onDisk && (
          <>
            {(canOpenIn || openable) && (
              <ContextMenuSub>
                <ContextMenuSubTrigger>
                  <ExternalLinkIcon />
                  Open in
                </ContextMenuSubTrigger>
                <ContextMenuSubContent className="min-w-44">
                  <OpenInItems sessionId={sessionId} path={path} folder={dir} Item={ContextMenuItem} />
                  {openable && (
                    <>
                      {canOpenIn && <ContextMenuSeparator />}
                      <ContextMenuItem onSelect={() => report(projectFilesClient.open(sessionId, path), 'Could not open the file')}>
                        <ExternalLinkIcon />
                        Default app
                      </ContextMenuItem>
                    </>
                  )}
                </ContextMenuSubContent>
              </ContextMenuSub>
            )}
            <ContextMenuItem onSelect={() => report(projectFilesClient.reveal(sessionId, path), 'Could not show it')}>
              <FolderOpenIcon />
              {SHOW_IN_FOLDER}
            </ContextMenuItem>
          </>
        )}
      </ContextMenuGroup>
      {onDisk && onDelete && (
        <>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            <ContextMenuItem variant="destructive" onSelect={() => onDelete(path, dir)}>
              <Trash2Icon />
              Delete
              <ContextMenuShortcut>{shortcutLabel('delete')}</ContextMenuShortcut>
            </ContextMenuItem>
          </ContextMenuGroup>
        </>
      )}
    </>
  )
}

/** New file, New folder: a folder's menu, the room under the rows. */
export function NewEntryItems({ onCreate }: { onCreate: (kind: 'file' | 'folder') => void }) {
  return (
    <ContextMenuGroup>
      <ContextMenuItem onSelect={() => onCreate('file')}>
        <FilePlusIcon />
        New file
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => onCreate('folder')}>
        <FolderPlusIcon />
        New folder
      </ContextMenuItem>
    </ContextMenuGroup>
  )
}

/** A folder's own items, also the room under the rows': New file, New folder, then Paste. */
export function FolderItems({ onCreate, onPaste }: { onCreate: (kind: 'file' | 'folder') => void; onPaste: (sources: string[]) => void }) {
  return (
    <>
      <NewEntryItems onCreate={onCreate} />
      <ContextMenuSeparator />
      <PasteItem onPaste={onPaste} />
    </>
  )
}

/** Paste: the files copied in the file manager (or Copy), as main reads them when the menu opens; disabled while there are none. */
function PasteItem({ onPaste }: { onPaste: (sources: string[]) => void }) {
  const [paths, setPaths] = useState<string[]>([])
  useEffect(() => {
    let open = true
    copiedFiles().then((files) => open && setPaths(files.flatMap((file) => ('path' in file ? [file.path] : []))), ignore)
    return () => {
      open = false
    }
  }, [])
  return (
    <ContextMenuGroup>
      <ContextMenuItem disabled={!paths.length} onSelect={() => onPaste(paths)}>
        <ClipboardPasteIcon />
        Paste
        <ContextMenuShortcut>{shortcutLabel('mod+v')}</ContextMenuShortcut>
      </ContextMenuItem>
    </ContextMenuGroup>
  )
}
