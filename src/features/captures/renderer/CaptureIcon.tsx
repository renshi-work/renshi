import { ImageIcon } from 'lucide-react'
import type { Capture } from '../shared'
import { CAPTURE_ICONS } from './lib'

/** A capture's own icon (a Captures row, its page's header): its kind's, but an image clip's is a picture. */
export function CaptureIcon({ capture, className }: { capture: Capture; className?: string }) {
  if (capture.kind === 'clip' && capture.clip === 'image') return <ImageIcon className={className} />
  const Icon = CAPTURE_ICONS[capture.kind]
  return <Icon className={className} />
}
