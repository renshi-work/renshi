import { FileCodeIcon, FolderIcon } from 'lucide-react'
import { formatSize, isPending } from '../../files/shared'
import { SentComments } from '../../files/renderer'
import { pathInSession, type FileRef } from '../shared'
import type { PillDetailsProps, RendererKind } from '@/attachables/kind'
import { CaptureAttachmentDetails } from '@/chat/composer/CaptureAttachmentDetails'
import { FileTypeIcon } from '@/components/FileTypeIcon'

/** A project file or folder, as the renderer shows it: its pill opens the file in Files, and shows the comments on it. */
export const fileRefRendererKind: RendererKind<FileRef> = {
  label: 'Project file',
  icon: FileCodeIcon,
  tabLabel: () => 'Files',
  summary: (a) => (a.type === 'dir' ? a.file : `${a.file} · ${formatSize(a.size)}`),
  reveal: (a, session) => {
    // Files inside the session's folder open in Files (the app repository's are not listed there).
    const id = a.type === 'file' ? pathInSession(a, session.meta.cwd) : undefined
    return { tab: 'files', item: id ? { id } : undefined }
  },
  paperclip: () => 'Captures',
  pill: {
    Icon: function FileRefIcon({ attachable: a, className }) {
      return a.type === 'dir' ? <FolderIcon className={className} /> : <FileTypeIcon file={a.file} className={className} />
    },
    pendingComments: (a, { meta, fileComments }) => {
      const path = a.type === 'file' ? pathInSession(a, meta.cwd) : undefined
      return path ? fileComments.filter((c) => c.path === path && isPending(c)).length : 0
    },
    count: (a, pending) => a.comments?.length || pending,
    Details: function FileRefDetails(props: PillDetailsProps<FileRef>) {
      const { attachable: a, pendingComments, unsent } = props
      const comments = a.comments?.length || pendingComments || 0
      if (!comments) return <CaptureAttachmentDetails {...props} />
      return <CaptureAttachmentDetails {...props} summary={`${a.file} · ${comments} comment${comments === 1 ? '' : 's'}${unsent ? ' going out with this message' : ''}`} />
    },
    // The comments that went out with it, as its card with the sent message.
    AfterMessage: function FileRefAfterMessage({ attachable: a, onOpen }) {
      const icon = <FileTypeIcon file={a.file} className="size-3.5 shrink-0 text-muted-foreground" />
      return <SentComments icon={icon} title={a.file} comments={a.comments ?? []} onOpen={onOpen} />
    }
  }
}
