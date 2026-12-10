import { FileCodeIcon, FolderIcon } from 'lucide-react'
import { formatSize } from '../../files/shared'
import type { FileRef } from '../shared'
import type { RendererKind } from '@/attachables/kind'
import { CaptureAttachmentDetails } from '@/chat/composer/CaptureAttachmentDetails'
import { FileTypeIcon } from '@/components/FileTypeIcon'

/** A project file or folder, as the renderer shows it: its pill opens the file in Files. */
export const fileRefRendererKind: RendererKind<FileRef> = {
  label: 'Project file',
  icon: FileCodeIcon,
  tabLabel: () => 'Files',
  summary: (a) => (a.type === 'dir' ? a.file : `${a.file} · ${formatSize(a.size)}`),
  reveal: (a, session) => {
    // Files inside the session's folder open in Files (the app repository's are not listed there).
    const root = session.meta.cwd.replace(/[\\/]+$/, '')
    const inside = a.type === 'file' && a.path.startsWith(root) && /[\\/]/.test(a.path[root.length] ?? '')
    return { tab: 'files', item: inside ? { id: a.file } : undefined }
  },
  paperclip: () => 'Captures',
  pill: {
    Icon: function FileRefIcon({ attachable: a, className }) {
      return a.type === 'dir' ? <FolderIcon className={className} /> : <FileTypeIcon file={a.file} className={className} />
    },
    Details: CaptureAttachmentDetails
  }
}
