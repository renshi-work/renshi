import { FileIcon, FolderIcon } from 'lucide-react'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { fileTypeArt } from '@/lib/file-formats'

/**
 * "No preview", with why when there is a reason: a file the app does not show. A well-known
 * format shows its icon (Excel's for an .xlsx, lib/file-formats), a folder a folder, any other
 * file a plain page, never a question mark: an unknown type is not an error.
 */
export function NoPreview({ file = '', folder = false, reason }: { file?: string; folder?: boolean; reason?: string }) {
  const art = folder ? undefined : fileTypeArt(file)
  const Icon = folder ? FolderIcon : FileIcon
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia>{art ? <img src={art} alt="" className="size-16" /> : <Icon className="size-14 stroke-1 text-muted-foreground" />}</EmptyMedia>
        <EmptyTitle>No preview</EmptyTitle>
        {reason && <EmptyDescription>{reason}</EmptyDescription>}
      </EmptyHeader>
    </Empty>
  )
}
