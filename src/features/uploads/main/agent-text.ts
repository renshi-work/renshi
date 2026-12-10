import { fileExtension, formatSize } from '../../files/shared'
import { isUploadImage, sendsAsImage, type Upload, type UploadRef } from '../shared'

/**
 * An upload as the agent sees it, appended to the user's message. Uploads with a problem never get here.
 * `inlineImages` is false when the message sends its images as paths only (past MESSAGE_IMAGES_MAX).
 */
export function uploadPrompt(u: Upload, inlineImages = true): string {
  switch (u.source) {
    case 'folder': {
      const files = u.files ?? 0
      const lines = [
        `# Folder from the user: ${u.name}`,
        `The user attached the folder ${u.name} (${files} file${files === 1 ? '' : 's'}, ${formatSize(u.size)}), copied with its sub-folders to ${u.path}. Read it there.`
      ]
      if (u.leftOut?.length) lines.push(`Not copied: ${u.leftOut.join(', ')}.`)
      return lines.join('\n')
    }
    case 'text':
      return `# Text from the user\nThe user pasted this text (${u.lines ?? 0} lines), saved at ${u.path}; read it.`
    case 'file': {
      const type = u.mimeType || fileExtension(u.name) || 'file'
      const image = u.image
      const pixels = image
        ? `, ${image.width}×${image.height} px${image.resizedFrom ? `, scaled down from ${image.resizedFrom.width}×${image.resizedFrom.height}` : ''}`
        : ''
      const lines = [`# File from the user: ${u.name}`, `The user attached ${u.name} (${type}, ${formatSize(u.size)}${pixels}): ${u.path}`]
      lines.push(
        sendsAsImage(u) && inlineImages
          ? 'The image is also included in this message; open the file if you do not see it.'
          : isUploadImage(u)
            ? 'Open it from that path.'
            : 'Read it from that path.'
      )
      return lines.join('\n')
    }
  }
}

/** A file or folder of an uploaded folder, handed to the agent with a message. */
export function uploadRefPrompt(ref: UploadRef): string {
  const what = ref.type === 'dir' ? 'folder' : 'file'
  return [
    `# ${ref.type === 'dir' ? 'Folder' : 'File'} from the user: ${ref.file.split('/').pop() || ref.file}`,
    `The user points at the ${what} ${ref.file} of the folder ${ref.folder} they uploaded earlier${ref.type === 'file' ? ` (${formatSize(ref.size)})` : ''}: ${ref.path}. ${ref.type === 'dir' ? 'Read it there.' : 'Open it from that path.'}`
  ].join('\n')
}
