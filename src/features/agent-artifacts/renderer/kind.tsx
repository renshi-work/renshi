import { FileTextIcon, FolderIcon } from 'lucide-react'
import { fileType } from '@/lib/file-formats'
import { CaptureAttachmentDetails } from '@/chat/composer/CaptureAttachmentDetails'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import type { PillDetailsProps, RendererKind } from '@/attachables/kind'
import type { ArtifactRef } from '../shared'
import { SentComments } from '../../files/renderer'
import { isPending } from './lib'

/** A file or folder by its name's type. */
function PartIcon({ file, dir, className }: { file: string; dir: boolean; className?: string }) {
  return dir ? <FolderIcon className={className} /> : <FileTypeIcon file={file} className={className} />
}

/** "Folder", "Document", or what a file at the top is ("CSV"). */
const typeName = (a: ArtifactRef) => (a.type === 'folder' ? 'Folder' : a.type === 'document' ? 'Document' : fileType(a.path))

export const artifactRefRendererKind: RendererKind<ArtifactRef> = {
  label: 'Artifact',
  icon: FileTextIcon,
  tabLabel: () => 'Artifacts',
  summary: (a) => {
    if (a.file) return `${a.fileType === 'dir' ? 'Folder in' : 'In'} ${a.folder ?? 'a folder artifact'}`
    return a.comments.length ? `${a.comments.length} comment${a.comments.length === 1 ? '' : 's'}` : typeName(a)
  },
  reveal: (a) => ({ tab: 'artifacts', item: { id: a.artifactId, file: a.file || undefined } }),
  // A ref to the whole artifact (not one of a folder artifact's files) stands for that artifact: the paperclip ticks it.
  refersTo: (a) => (a.file ? undefined : a.artifactId),
  pill: {
    Icon: function ArtifactRefIcon({ attachable: a, className }) {
      if (a.file) return <PartIcon file={a.file} dir={a.fileType === 'dir'} className={className} />
      return <PartIcon file={a.path} dir={a.type === 'folder'} className={className} />
    },
    pendingComments: (a, { comments }) => (a.file ? 0 : comments.filter((c) => c.artifactId === a.artifactId && isPending(c)).length),
    count: (a, pending) => a.comments.length || pending,
    // A file or sub-folder of a folder artifact reads like a part of an uploaded folder: its path, then its folder.
    Details: function ArtifactRefDetails(props: PillDetailsProps<ArtifactRef>) {
      const { attachable: a, pendingComments, unsent } = props
      if (a.file) return <CaptureAttachmentDetails {...props} heading={`${a.fileType === 'dir' ? 'Folder' : 'File'} · ${a.file}`} />
      const comments = a.comments.length || pendingComments || 0
      const summary = comments
        ? `${comments} comment${comments === 1 ? '' : 's'}${unsent ? ' going out with this message' : ''}`
        : a.type === 'folder'
          ? 'The folder’s files and their contents'
          : `The whole ${a.type}`
      return <CaptureAttachmentDetails {...props} heading={typeName(a)} summary={summary} />
    },
    // The comments that went out with it, as its card with the sent message.
    AfterMessage: function ArtifactRefAfterMessage({ attachable: a, onOpen }) {
      const Icon = a.type === 'folder' ? FolderIcon : FileTextIcon
      return <SentComments icon={<Icon className="size-3.5 shrink-0 text-muted-foreground" />} title={a.title} comments={a.comments} onOpen={onOpen} />
    }
  }
}
