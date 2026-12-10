import { FileUpIcon, FolderIcon } from 'lucide-react'
import { formatSize } from '../../files/shared'
import { isUploadImage, type Upload, type UploadRef } from '../shared'
import type { PillDetailsProps, PreviewProps, RendererKind } from '@/attachables/kind'
import { CaptureAttachmentDetails } from '@/chat/composer/CaptureAttachmentDetails'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { artifactFileUrl } from '@/lib/artifacts'
import { uploadsClient } from './client'
import { uploadFacts } from './lib'
import { UploadAttachmentDetails } from './UploadAttachmentDetails'
import { UploadIcon } from './UploadIcon'
import { UploadPreviewDialog } from './UploadPreviewDialog'

/** Thumbnails travel as data URLs: not for huge images. */
const THUMBNAIL_MAX_BYTES = 8 * 1024 * 1024

/** The upload kind of Attachable, as the renderer shows it. */
export const uploadRendererKind: RendererKind<Upload> = {
  label: 'File',
  icon: FileUpIcon,
  tabLabel: () => 'Uploads',
  summary: (a) => uploadFacts(a).join(' · '),
  thumbnail: (a) => (isUploadImage(a) && a.size < THUMBNAIL_MAX_BYTES ? a.file : undefined),
  reveal: (a) => ({ tab: 'uploads', item: { id: a.id } }),
  mention: () => 'Uploads',
  // Only once sent, as in the Uploads tab: one still in a composer is a pill there.
  paperclip: (a) => (a.sent ? 'Uploads' : null),
  // Its own type says what it is ("PNG image").
  selfDescribing: true,
  // A folder's files are browsed in the Uploads tab, which lists it once sent; anything else opens in its preview.
  open: (a, { sent }) => (a.source === 'folder' && a.file && sent ? 'reveal' : 'preview'),
  // A pasted text: "Insert as text".
  inlineText: {
    has: (a) => a.source === 'text',
    read: async (a, sessionId) => {
      const content = await uploadsClient.text(sessionId, a.id)
      if (content.kind !== 'text') throw new Error('This text could not be read back.')
      return content.text
    }
  },
  pill: {
    Icon: function UploadPillIcon({ attachable, className }) {
      return <UploadIcon upload={attachable} className={className} />
    },
    // An image that goes out with the message, served from its folder at any size.
    image: (a, sessionId) => (!a.problem && isUploadImage(a) && a.file ? artifactFileUrl(sessionId, a.id, a.file) : null),
    Details: function UploadDetails({ attachable, thumbnail, onInsertText }: PillDetailsProps<Upload>) {
      return <UploadAttachmentDetails upload={attachable} thumbnail={thumbnail ?? null} problem={attachable.problem} onInsertText={onInsertText} />
    },
    Preview: function UploadPreview({ sessionId, attachable, onClose, onInsertText }: PreviewProps<Upload>) {
      return <UploadPreviewDialog sessionId={sessionId} upload={attachable} onClose={onClose} onInsertText={onInsertText && (() => onInsertText())} />
    }
  }
}

/** A file or folder inside an uploaded folder, as the renderer shows it. */
export const uploadRefRendererKind: RendererKind<UploadRef> = {
  label: 'File',
  icon: FileUpIcon,
  tabLabel: () => 'Uploads',
  summary: (a) => (a.type === 'dir' ? `Folder in ${a.folder}` : `In ${a.folder} · ${formatSize(a.size)}`),
  // Folders inside open too (what they hold).
  reveal: (a) => ({ tab: 'uploads', item: { id: a.uploadId, file: a.file } }),
  pill: {
    Icon: function UploadRefIcon({ attachable: a, className }) {
      return a.type === 'dir' ? <FolderIcon className={className} /> : <FileTypeIcon file={a.file} className={className} />
    },
    Details: function UploadRefDetails(props: PillDetailsProps<UploadRef>) {
      return <CaptureAttachmentDetails {...props} heading={`${props.attachable.type === 'dir' ? 'Folder' : 'File'} · ${props.attachable.file}`} />
    }
  }
}
