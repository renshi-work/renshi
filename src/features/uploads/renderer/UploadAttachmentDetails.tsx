import { TextCursorInputIcon } from 'lucide-react'
import { formatSize } from '../../../features/files/shared'
import { UPLOAD_FOLDER_MAX_BYTES, UPLOAD_FOLDER_MAX_FILES, UPLOAD_MAX_BYTES, type Upload, type UploadProblem } from '../shared'
import { uploadFacts } from './lib'

/** The hover card's sentence for a pill that is left out of the message. */
function problemDetails(upload: Upload, problem: UploadProblem): string {
  if (problem === 'unreadable') return `The ${upload.source === 'folder' ? 'folder' : 'file'} could not be read: it is not sent.`
  if (upload.source === 'folder') {
    return `More than ${UPLOAD_FOLDER_MAX_FILES.toLocaleString()} files or ${formatSize(UPLOAD_FOLDER_MAX_BYTES)}: it is not copied or sent.`
  }
  return `Larger than ${formatSize(UPLOAD_MAX_BYTES)}: it is not sent.`
}

/** The hover card of an upload's pill: the picture or the text's first lines, name, facts, why it is left out, "Insert as text". */
export function UploadAttachmentDetails({
  upload,
  thumbnail,
  problem,
  onInsertText
}: {
  upload: Upload
  thumbnail: string | null
  problem?: UploadProblem
  onInsertText?: () => void
}) {
  return (
    <>
      {thumbnail && <img src={thumbnail} alt="" className="max-h-40 w-56 rounded-sm object-contain" />}
      {upload.source === 'text' && upload.excerpt && (
        <pre className="w-64 rounded-sm bg-muted px-2 py-1.5 font-mono text-xs whitespace-pre-wrap">{upload.excerpt.split('\n').slice(0, 6).join('\n')}</pre>
      )}
      <span className="flex max-w-64 flex-col gap-0.5 px-1 pb-0.5">
        <span className="font-medium wrap-break-word">{upload.source === 'text' ? 'Pasted text' : upload.name}</span>
        <span className="text-muted-foreground">{uploadFacts(upload).join(' · ')}</span>
        {problem && <span className="text-muted-foreground">{problemDetails(upload, problem)}</span>}
      </span>
      {onInsertText && upload.source === 'text' && (
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-sm bg-muted px-2 py-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onInsertText}
        >
          <TextCursorInputIcon className="size-3.5" />
          Insert as text
        </button>
      )}
    </>
  )
}
