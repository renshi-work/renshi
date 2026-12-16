import { FileCodeIcon, FileIcon } from 'lucide-react'
import { fileFormat, isCodeFile } from '@/lib/file-formats'

/** The icon of a file by its format (lib/file-formats): a spreadsheet for CSV/XLSX, braces for JSON and YAML, a picture for images, a page of code for sources… */
export function FileTypeIcon({ file, className }: { file: string; className?: string }) {
  const Icon = fileFormat(file)?.icon ?? (isCodeFile(file) ? FileCodeIcon : FileIcon)
  return <Icon className={className} />
}
