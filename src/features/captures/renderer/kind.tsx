import type { LucideIcon } from 'lucide-react'
import { clipTitle, type Annotation, type Clip, type Recording, type Screenshot } from '../shared'
import type { PillDetailsProps, RendererKind } from '@/attachables/kind'
import { CaptureAttachmentDetails } from '@/chat/composer/CaptureAttachmentDetails'
import { artifactFileUrl, shortUrl } from '@/lib/artifacts'
import { clipHeading, clipPictureCount } from './clip-card'
import { ClipAttachmentDetails } from './ClipAttachmentDetails'
import { CAPTURE_ICONS, CAPTURE_LABELS, formatDuration, screenshotExtent } from './lib'

const { recording: VideoIcon, annotation: MessageSquareTextIcon, screenshot: ImageIcon, clip: TextSelectIcon } = CAPTURE_ICONS

/** A pill icon that is the kind's own icon. */
const kindIcon = (Icon: LucideIcon) =>
  function KindIcon({ className }: { className?: string }) {
    return <Icon className={className} />
  }

/** A recording as the renderer shows it: its pill opens it in Captures; its page errors count as problems. */
export const recordingRendererKind: RendererKind<Recording> = {
  label: CAPTURE_LABELS.recording,
  icon: VideoIcon,
  tabLabel: () => 'Captures',
  summary: (a) => `${formatDuration(a.durationMs)} · ${a.steps.length} step${a.steps.length === 1 ? '' : 's'}`,
  thumbnail: (a) => a.steps.find((s) => s.frame)?.frame ?? undefined,
  reveal: (a) => ({ tab: 'captures', item: { id: a.id } }),
  mention: () => 'Captures',
  paperclip: () => 'Captures',
  pill: {
    Icon: kindIcon(VideoIcon),
    Details: function RecordingDetails(props: PillDetailsProps<Recording>) {
      return <CaptureAttachmentDetails {...props} problem="error" />
    }
  }
}

export const annotationRendererKind: RendererKind<Annotation> = {
  label: CAPTURE_LABELS.annotation,
  icon: MessageSquareTextIcon,
  tabLabel: () => 'Captures',
  summary: (a) => a.feedback.replace(/\s+/g, ' '),
  thumbnail: (a) => a.screenshot,
  reveal: (a) => ({ tab: 'captures', item: { id: a.id } }),
  mention: () => 'Captures',
  paperclip: () => 'Captures',
  pill: { Icon: kindIcon(MessageSquareTextIcon), Details: CaptureAttachmentDetails }
}

export const screenshotRendererKind: RendererKind<Screenshot> = {
  label: CAPTURE_LABELS.screenshot,
  icon: ImageIcon,
  tabLabel: () => 'Captures',
  summary: screenshotExtent,
  thumbnail: (a) => a.thumbnail,
  reveal: (a) => ({ tab: 'captures', item: { id: a.id } }),
  mention: () => 'Captures',
  paperclip: () => 'Captures',
  pill: { Icon: kindIcon(ImageIcon), Details: CaptureAttachmentDetails }
}

/**
 * Something of a page added to the chat: an image's pill shows its picture and its page, a selection's its first words
 * (and "· 2 images"). Its card (`ClipAttachmentDetails`) ends with what sending does with its browser.
 */
export const clipRendererKind: RendererKind<Clip> = {
  label: CAPTURE_LABELS.clip,
  icon: TextSelectIcon,
  tabLabel: () => 'Captures',
  summary: (a) => [clipHeading(a), a.page.title.trim() || shortUrl(a.page.url)].filter(Boolean).join(' · '),
  thumbnail: (a) => (a.clip === 'image' ? a.pictures[0]?.file : undefined),
  reveal: (a) => ({ tab: 'captures', item: { id: a.id } }),
  mention: () => 'Captures',
  paperclip: () => 'Captures',
  pill: {
    Icon: function ClipIcon({ attachable, className }: { attachable: Clip; className?: string }) {
      return attachable.clip === 'image' ? <ImageIcon className={className} /> : <TextSelectIcon className={className} />
    },
    // An image's own picture, served from its folder at any size (as an uploaded image's); a selection shows its icon.
    image: (a, sessionId) => (a.clip === 'image' && a.pictures[0] ? artifactFileUrl(sessionId, a.id, a.pictures[0].file) : null),
    Label: function ClipLabel({ attachable }: { attachable: Clip }) {
      const pictures = clipPictureCount(attachable)
      return (
        <span className="flex min-w-0">
          <span className="truncate">{clipTitle(attachable)}</span>
          {pictures && <span className="shrink-0 text-muted-foreground">&nbsp;· {pictures}</span>}
        </span>
      )
    },
    Details: ClipAttachmentDetails
  }
}
