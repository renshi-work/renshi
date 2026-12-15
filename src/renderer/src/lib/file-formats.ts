import {
  FileArchiveIcon,
  FileBracesIcon,
  FileChartPieIcon,
  FileCodeIcon,
  FileDatabaseIcon,
  FileHeadphoneIcon,
  FileImageIcon,
  FileKeyIcon,
  FilePlayIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileTypeIcon as FontFileIcon
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { fileExtension } from '../../../features/files/shared'

/** A family of file formats: what the app calls it, its icon in lists and its full-colour icon where there is no preview. */
interface FileFormat {
  extensions: string[]
  /** "Excel spreadsheet"; by extension where the family's members read differently ("PNG image"). */
  label: string | ((ext: string) => string)
  /** The line icon of rows and pills. */
  icon: LucideIcon
  /** The full-colour icon: a file name in assets/file-types without `.svg`. */
  art: string
}

/** "PNG image", "JPEG image": the extension (or its usual name) then the kind. */
const named =
  (kind: string, names: Record<string, string> = {}) =>
  (ext: string) =>
    `${names[ext] ?? ext.toUpperCase()} ${kind}`

// The one table of formats: FileTypeIcon, fileType (lib/uploads) and fileTypeArt (NoPreview) all read it.
const FORMATS: FileFormat[] = [
  { extensions: ['xlsx', 'xlsm', 'xlsb', 'xls', 'xltx', 'xltm', 'xlt'], label: 'Excel spreadsheet', icon: FileSpreadsheetIcon, art: 'excel' },
  {
    extensions: ['docx', 'docm', 'doc', 'dotx', 'dotm', 'dot', 'rtf'],
    label: (ext) => (ext === 'rtf' ? 'Rich Text document' : 'Word document'),
    icon: FileTextIcon,
    art: 'word'
  },
  {
    extensions: ['pptx', 'pptm', 'ppt', 'potx', 'potm', 'pot', 'ppsx', 'ppsm', 'pps'],
    label: 'PowerPoint presentation',
    icon: FileChartPieIcon,
    art: 'powerpoint'
  },
  { extensions: ['pdf'], label: 'PDF document', icon: FileTextIcon, art: 'pdf' },
  { extensions: ['accdb', 'mdb'], label: 'Access database', icon: FileDatabaseIcon, art: 'access' },
  { extensions: ['one'], label: 'OneNote notebook', icon: FileTextIcon, art: 'onenote' },
  { extensions: ['eml', 'msg'], label: 'Email message', icon: FileTextIcon, art: 'email' },
  { extensions: ['odt', 'ott'], label: 'OpenDocument text', icon: FileTextIcon, art: 'odt' },
  { extensions: ['ods', 'ots'], label: 'OpenDocument spreadsheet', icon: FileSpreadsheetIcon, art: 'ods' },
  { extensions: ['odp', 'otp'], label: 'OpenDocument presentation', icon: FileChartPieIcon, art: 'odp' },
  {
    extensions: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst'],
    label: named('archive', { '7z': '7-Zip', gz: 'Gzip', tgz: 'Gzip', bz2: 'Bzip2', zst: 'Zstandard' }),
    icon: FileArchiveIcon,
    art: 'archive'
  },
  {
    extensions: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'oga', 'opus', 'aiff', 'aif', 'wma'],
    label: named('audio', { ogg: 'Ogg', oga: 'Ogg', opus: 'Opus', aif: 'AIFF' }),
    icon: FileHeadphoneIcon,
    art: 'audio'
  },
  {
    extensions: ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv', 'mpg', 'mpeg'],
    label: named('video', { mov: 'QuickTime', webm: 'WebM', mpg: 'MPEG' }),
    icon: FilePlayIcon,
    art: 'video'
  },
  {
    extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'tif', 'tiff', 'bmp', 'ico', 'avif'],
    label: named('image', { jpg: 'JPEG', webp: 'WebP', tif: 'TIFF' }),
    icon: FileImageIcon,
    art: 'image'
  },
  { extensions: ['svg'], label: 'SVG image', icon: FileCodeIcon, art: 'svg' },
  { extensions: ['psd'], label: 'Photoshop document', icon: FileImageIcon, art: 'photoshop' },
  { extensions: ['sketch'], label: 'Sketch document', icon: FileImageIcon, art: 'sketch' },
  {
    extensions: ['ttf', 'otf', 'woff', 'woff2'],
    label: named('font', { ttf: 'TrueType', otf: 'OpenType' }),
    icon: FontFileIcon,
    art: 'font'
  },
  { extensions: ['epub'], label: 'EPUB book', icon: FileTextIcon, art: 'epub' },
  {
    extensions: ['sqlite', 'sqlite3', 'db'],
    label: (ext) => (ext === 'db' ? 'Database' : 'SQLite database'),
    icon: FileDatabaseIcon,
    art: 'database'
  },
  {
    extensions: ['pem', 'key', 'crt', 'cer', 'p12', 'pfx'],
    label: (ext) => (ext === 'key' ? 'Key file' : ext === 'p12' || ext === 'pfx' ? 'Certificate bundle' : 'Certificate'),
    icon: FileKeyIcon,
    art: 'key'
  },
  { extensions: ['csv', 'tsv'], label: (ext) => ext.toUpperCase(), icon: FileSpreadsheetIcon, art: 'csv' },
  { extensions: ['json'], label: 'JSON', icon: FileBracesIcon, art: 'json' },
  { extensions: ['xml'], label: 'XML', icon: FileCodeIcon, art: 'xml' },
  { extensions: ['md', 'markdown'], label: 'Markdown', icon: FileTextIcon, art: 'markdown' },
  { extensions: ['html', 'htm'], label: 'HTML', icon: FileCodeIcon, art: 'html' },
  { extensions: ['yaml', 'yml'], label: 'YAML', icon: FileBracesIcon, art: 'yaml' },
  { extensions: ['log'], label: 'Log', icon: FileTextIcon, art: 'log' },
  { extensions: ['txt'], label: 'Text', icon: FileTextIcon, art: 'text' }
]

const BY_EXTENSION = new Map(FORMATS.flatMap((format) => format.extensions.map((ext) => [ext, format] as const)))

// vscode-icons' SVGs (MIT, assets/file-types/LICENSE), each its own file loaded when an <img> shows it,
// never inlined into the startup bundle as a data URL.
const ART_URLS = import.meta.glob<string>('../assets/file-types/*.svg', { eager: true, query: '?no-inline', import: 'default' })

/** Source code: no format of its own here (`fileType` says "TS file"), but a page of code as its icon. */
const CODE = new Set(
  'ts mts cts tsx js mjs cjs jsx vue svelte astro css scss sass less py rb php go rs java kt kts swift c h cc cpp hpp m mm cs fs dart lua pl r scala ex exs erl clj hs sql graphql gql proto sh bash zsh fish ps1 bat'.split(' ')
)

export const isCodeFile = (file: string): boolean => CODE.has(fileExtension(file))

/** The format family of a file by its extension; undefined for others. */
export function fileFormat(file: string): FileFormat | undefined {
  return BY_EXTENSION.get(fileExtension(file))
}

/** "PNG image", "Excel spreadsheet"; else the extension in capitals ("XYZ file"), else "File". */
export function fileType(name: string): string {
  const ext = fileExtension(name)
  const format = BY_EXTENSION.get(ext)
  if (format) return typeof format.label === 'string' ? format.label : format.label(ext)
  return ext ? `${ext.toUpperCase()} file` : 'File'
}

/** The full-colour icon of a well-known format (Excel's for an .xlsx…), by extension; undefined for others. */
export function fileTypeArt(file: string): string | undefined {
  const format = fileFormat(file)
  return format && ART_URLS[`../assets/file-types/${format.art}.svg`]
}
