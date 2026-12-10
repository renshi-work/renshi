import { createElement } from 'react'
import type { AttachableKind } from '../../../../shared/attachables'
import { attachableKindIcon } from '@/attachables'

/** The icon of an Attachable kind (`RendererKind.icon`): a camera for recordings, a speech bubble for element comments, a picture for screenshots, a flask for test batches, an arrow for downloads, a page for the agent's artifacts, a file for the user's uploads (UploadIcon tells their types apart). */
export function AttachableIcon({ kind, className }: { kind: AttachableKind; className?: string }) {
  return createElement(attachableKindIcon(kind), { className })
}
