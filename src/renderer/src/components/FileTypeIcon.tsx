import { FileIcon } from 'lucide-react'
import { fileFormat } from '@/lib/file-formats'

/** The icon of a file by its format (lib/file-formats): a spreadsheet for CSV/XLSX, braces for JSON, a picture for images… */
export function FileTypeIcon({ file, className }: { file: string; className?: string }) {
  const Icon = fileFormat(file)?.icon ?? FileIcon
  return <Icon className={className} />
}
