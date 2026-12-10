import { FolderIcon, TextIcon } from 'lucide-react'
import type { Upload } from '../shared'
import { FileTypeIcon } from '@/components/FileTypeIcon'

/** An upload's icon: a folder, a pasted text, else the file's type (FileTypeIcon). */
export function UploadIcon({ upload, className }: { upload: Upload; className?: string }) {
  if (upload.source === 'folder') return <FolderIcon className={className} />
  if (upload.source === 'text') return <TextIcon className={className} />
  return <FileTypeIcon file={upload.name} className={className} />
}
