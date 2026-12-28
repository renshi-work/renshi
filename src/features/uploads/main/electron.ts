/**
 * The uploads feature's Electron side: decoding pictures (`nativeImage`), reading the paths of files copied in the
 * file manager and putting files there for it to paste (`clipboard`). Everything else takes them as arguments, so it runs in plain Node.
 */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ClipboardItem, clipboard, nativeImage } from 'electron'
import { copyFilesToClipboard, isMac, isWindows } from '../../../main/platform'
import { clipboardFileFormats, rawFormat } from './clipboard-formats'
import { fitForAgent, type AgentImage, type ImageCodec } from './images'

/** PNG and JPEG through Electron's `nativeImage`. */
export const electronImages: ImageCodec = {
  decode(data) {
    const image = nativeImage.createFromBuffer(data)
    return image.isEmpty() ? null : image
  }
}

/** An image as an agent takes it inline (`fitForAgent` with `nativeImage`). */
export const imageForAgent = (path: string, maxSide: number): Promise<AgentImage | null> => fitForAgent(path, maxSide, electronImages)

/** Every clipboard entry's data in `type` (one entry per copied file on macOS), as text. */
async function clipboardTexts(type: string, encoding: BufferEncoding = 'utf8'): Promise<string[]> {
  const texts: string[] = []
  for (const item of await clipboard.read()) {
    try {
      const blob = (await item.getType(type)) as Blob
      texts.push(Buffer.from(await blob.arrayBuffer()).toString(encoding))
    } catch {
      /* not in this entry */
    }
  }
  return texts
}

const fileUrls = (texts: string[]) =>
  texts
    .flatMap((text) => text.split(/\r?\n/))
    .map((line) => line.replace(/\0/g, '').trim())
    .filter((line) => line.startsWith('file://'))
    .map((url) => fileURLToPath(url))

const decodeXml = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e] ?? _)

/**
 * Files copied in the OS file manager: the clipboard holds their paths (Chromium may only see the
 * file's icon as an image). macOS: each entry's file URL, else the file names list; Windows:
 * FileNameW, which only holds the first file (the renderer then keeps the files the page got);
 * Linux: the URI list.
 */
export async function clipboardFilePaths(): Promise<string[]> {
  let paths: string[]
  try {
    if (isMac) {
      paths = fileUrls(await clipboardTexts(rawFormat('public.file-url')))
      if (!paths.length) {
        const lists = await clipboardTexts(rawFormat('NSFilenamesPboardType'))
        paths = lists.flatMap((list) => [...list.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => decodeXml(m[1])))
      }
    } else if (isWindows) {
      paths = (await clipboardTexts(rawFormat('FileNameW'), 'utf16le')).map((raw) => raw.replace(/\0[\s\S]*$/, '')).filter(Boolean)
    } else {
      paths = fileUrls([...(await clipboardTexts('text/uri-list')), ...(await clipboardTexts(rawFormat('x-special/gnome-copied-files')))])
    }
  } catch {
    return []
  }
  return [...new Set(paths)].filter((p) => p && existsSync(p))
}

/** Puts files and folders (absolute paths) on the clipboard as the file manager's own copy would: its Paste copies them. */
export async function writeClipboardFiles(paths: readonly string[]): Promise<void> {
  if (isWindows) return copyFilesToClipboard(paths)
  await clipboard.write(clipboardFileFormats(paths, isMac ? 'mac' : 'linux').map((entry) => new ClipboardItem(entry)))
}
