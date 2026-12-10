import { DownloadIcon } from 'lucide-react'
import { formatSize } from '../../files/shared'
import { isImageFile } from '../../files/renderer'
import type { Download } from '../shared'
import type { RendererKind } from '@/attachables/kind'
import { CaptureAttachmentDetails } from '@/chat/composer/CaptureAttachmentDetails'
import { shortUrl } from '@/lib/artifacts'

/** The download kind of Attachable, as the renderer shows it. */
export const downloadRendererKind: RendererKind<Download> = {
  label: 'Download',
  icon: DownloadIcon,
  tabLabel: () => 'Downloads',
  summary: (a) => (a.state === 'completed' ? `${formatSize(a.receivedBytes)} · ${shortUrl(a.page.url || a.url)}` : a.error || a.state),
  // Thumbnails travel as data URLs: not for huge images.
  thumbnail: (a) => (a.state === 'completed' && isImageFile(a.file) && a.receivedBytes < 8 * 1024 * 1024 ? a.file : undefined),
  reveal: (a) => ({ tab: 'downloads', item: { id: a.id } }),
  mention: (a) => (a.state === 'completed' ? 'Downloads' : null),
  paperclip: () => 'Captures',
  pill: {
    Icon: function DownloadPillIcon({ className }) {
      return <DownloadIcon className={className} />
    },
    Details: CaptureAttachmentDetails
  }
}
