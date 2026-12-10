import type { LucideIcon } from 'lucide-react'
import type { Annotation, Recording, Screenshot } from '../shared'
import type { PillDetailsProps, RendererKind } from '@/attachables/kind'
import { CaptureAttachmentDetails } from '@/chat/composer/CaptureAttachmentDetails'
import { CAPTURE_ICONS, CAPTURE_LABELS, formatDuration, screenshotExtent } from './lib'

const { recording: VideoIcon, annotation: MessageSquareTextIcon, screenshot: ImageIcon } = CAPTURE_ICONS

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
