import type { LucideIcon } from 'lucide-react'
import type { Annotation, Clip, Recording, Screenshot } from '../shared'
import type { PillDetailsProps, RendererKind } from '@/attachables/kind'
import { CaptureAttachmentDetails } from '@/chat/composer/CaptureAttachmentDetails'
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

/** Something of a page added to the chat: an image's picture, else the first words. // wave 1: clips-ui draws the real pill and card. */
export const clipRendererKind: RendererKind<Clip> = {
  label: CAPTURE_LABELS.clip,
  icon: TextSelectIcon,
  tabLabel: () => 'Captures',
  summary: (a) => a.page.title || a.page.url,
  thumbnail: (a) => a.pictures[0]?.file,
  reveal: (a) => ({ tab: 'captures', item: { id: a.id } }),
  mention: () => 'Captures',
  paperclip: () => 'Captures',
  pill: {
    Icon: function ClipIcon({ attachable, className }: { attachable: Clip; className?: string }) {
      return attachable.clip === 'image' ? <ImageIcon className={className} /> : <TextSelectIcon className={className} />
    },
    Details: CaptureAttachmentDetails
  }
}
