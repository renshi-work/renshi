import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { copyFile, lstat, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { basename, join, relative, sep } from 'node:path'
import { fileExtension } from '../../files/shared'
import { nameBesideRecord, sanitizeFilename } from '../../files/main'
import {
  NATIVE_IMAGE_TYPES,
  UPLOAD_FOLDER_MAX_BYTES,
  UPLOAD_FOLDER_MAX_FILES,
  UPLOAD_MAX_BYTES,
  UPLOAD_SKIPPED_NAMES,
  imageExtension,
  isUploadImage,
  lineCount,
  screenshotName,
  type Upload,
  type UploadItem
} from '../shared'
import { fitImage, type ImageCodec } from './images'

/** Where the copies go and how pictures are measured. */
export interface WriteUploadsOptions {
  /** A new, empty folder for one upload: <session files folder>/uploads/<time>-<id>. */
  folder(id: string, createdAt: number): string
  images: ImageCodec
}

/** MIME types by extension, for files that come as a path (the renderer only knows a dropped file's). */
const MIME_TYPES: Record<string, string> = {
  ...NATIVE_IMAGE_TYPES,
  pdf: 'application/pdf',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  txt: 'text/plain',
  log: 'text/plain',
  md: 'text/markdown',
  html: 'text/html',
  xml: 'application/xml',
  svg: 'image/svg+xml',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm'
}

/** The upload's own record, next to the copy. */
const RECORD_FILE = 'upload.json'

/** The name the copy is saved under: the file's own, made safe, never the record's. */
const copyName = (name: string) => nameBesideRecord(name, RECORD_FILE)

/** Copies each item (a folder whole) into its own folder (`options.folder`), with upload.json. */
export async function writeUploads(items: UploadItem[], options: WriteUploadsOptions): Promise<Upload[]> {
  const uploads: Upload[] = []
  for (const item of items) uploads.push(await writeUpload(item, options))
  return uploads
}

async function writeUpload(item: UploadItem, { folder, images }: WriteUploadsOptions): Promise<Upload> {
  const id = randomUUID()
  const createdAt = Date.now()
  const dir = folder(id, createdAt)
  const base = { kind: 'upload' as const, id, dir, createdAt }
  let upload: Upload
  if ('text' in item) {
    // A text with a name (an app's object attached to a chat) keeps it, file and pill alike.
    const file = item.name ? copyName(`${sanitizeFilename(item.name).slice(0, 80)}.txt`) : 'pasted-text.txt'
    await writeFile(join(dir, file), item.text)
    upload = {
      ...base,
      source: 'text',
      name: item.name || 'Pasted text',
      file,
      path: join(dir, file),
      mimeType: 'text/plain',
      size: Buffer.byteLength(item.text),
      lines: lineCount(item.text),
      chars: item.text.length,
      excerpt: item.text.split(/\r\n|\r|\n/).slice(0, 8).join('\n').slice(0, 600)
    }
  } else if ('data' in item) {
    const ext = imageExtension(item.mimeType)
    const name = sanitizeFilename(item.name?.trim() || screenshotName(new Date(createdAt), ext || 'png'))
    const file = copyName(name)
    upload = { ...base, source: 'file', name, path: join(dir, file), mimeType: item.mimeType, size: item.data.byteLength }
    if (item.data.byteLength > UPLOAD_MAX_BYTES) upload.problem = 'too-large'
    else {
      await writeFile(upload.path, item.data)
      upload.file = file
    }
  } else {
    upload = await uploadFromPath(base, item.path)
  }
  if (upload.file && !upload.problem && isUploadImage(upload)) {
    try {
      await fitImage(upload, images)
    } catch {
      upload.problem = 'unreadable'
    }
  }
  writeFileSync(join(dir, RECORD_FILE), JSON.stringify(upload, null, 2))
  return upload
}

async function uploadFromPath(base: Pick<Upload, 'kind' | 'id' | 'dir' | 'createdAt'>, path: string): Promise<Upload> {
  const name = basename(path) || path
  const mimeType = MIME_TYPES[fileExtension(name)] ?? ''
  const info = await stat(path).catch(() => null)
  const from = { ...base, from: path }
  if (!info) return { ...from, source: 'file', name, path, mimeType, size: 0, problem: 'unreadable' }
  if (info.isDirectory()) return uploadFolder(from, path, name)
  if (!info.isFile()) return { ...from, source: 'file', name, path, mimeType, size: info.size, problem: 'unreadable' }
  if (info.size > UPLOAD_MAX_BYTES) return { ...from, source: 'file', name, path, mimeType, size: info.size, problem: 'too-large' }
  const file = copyName(name)
  try {
    await copyFile(path, join(base.dir, file))
  } catch {
    return { ...from, source: 'file', name, path, mimeType, size: info.size, problem: 'unreadable' }
  }
  return { ...from, source: 'file', name, file, path: join(base.dir, file), mimeType, size: info.size }
}

/** At most this many left-out paths are kept on the record (the agent and the user get the first ones). */
const LEFT_OUT_KEPT = 50

/** What a folder copy takes: its files (relative paths, "/"-separated), their bytes, and what it leaves out. */
interface FolderPlan {
  dirs: string[]
  files: { path: string; size: number }[]
  bytes: number
  leftOut: string[]
  /** Past UPLOAD_FOLDER_MAX_FILES or UPLOAD_FOLDER_MAX_BYTES: the walk stopped. */
  tooLarge: boolean
  /** The folder itself cannot be listed. */
  unreadable: boolean
}

/**
 * Walks the folder before copying anything, so a folder over the limits copies nothing. Links are
 * left out (never followed: one could lead anywhere on the disk), and so are UPLOAD_SKIPPED_NAMES and
 * entries that cannot be read.
 */
async function planFolder(root: string): Promise<FolderPlan> {
  const plan: FolderPlan = { dirs: [], files: [], bytes: 0, leftOut: [], tooLarge: false, unreadable: false }
  const rel = (abs: string) => relative(root, abs).split(sep).join('/')
  const visit = async (dir: string) => {
    const names = await readdir(dir).catch(() => null)
    if (!names) {
      if (dir === root) plan.unreadable = true
      else plan.leftOut.push(rel(dir))
      return
    }
    for (const name of names.sort((a, b) => a.localeCompare(b))) {
      if (plan.tooLarge) return
      const abs = join(dir, name)
      if (UPLOAD_SKIPPED_NAMES.has(name)) {
        plan.leftOut.push(rel(abs))
        continue
      }
      const info = await lstat(abs).catch(() => null)
      if (info?.isDirectory()) {
        plan.dirs.push(rel(abs))
        await visit(abs)
      } else if (info?.isFile()) {
        plan.files.push({ path: rel(abs), size: info.size })
        plan.bytes += info.size
        if (plan.files.length > UPLOAD_FOLDER_MAX_FILES || plan.bytes > UPLOAD_FOLDER_MAX_BYTES) plan.tooLarge = true
      } else {
        plan.leftOut.push(rel(abs))
      }
    }
  }
  await visit(root)
  return plan
}

/** A folder copied whole into the upload's folder (sub-folders and files), within the folder limits. */
async function uploadFolder(base: Pick<Upload, 'kind' | 'id' | 'dir' | 'createdAt' | 'from'>, path: string, name: string): Promise<Upload> {
  const folder = { ...base, source: 'folder' as const, name, path, mimeType: '' }
  const plan = await planFolder(path)
  if (plan.unreadable) return { ...folder, size: 0, problem: 'unreadable' }
  if (plan.tooLarge) return { ...folder, size: plan.bytes, files: plan.files.length, problem: 'too-large' }
  const file = copyName(sanitizeFilename(name) || 'folder')
  const target = join(base.dir, file)
  const leftOut = [...plan.leftOut]
  let bytes = 0
  let files = 0
  try {
    await mkdir(target, { recursive: true })
    for (const dir of plan.dirs) await mkdir(join(target, ...dir.split('/')), { recursive: true })
    for (const entry of plan.files) {
      const parts = entry.path.split('/')
      try {
        await copyFile(join(path, ...parts), join(target, ...parts))
        bytes += entry.size
        files++
      } catch {
        leftOut.push(entry.path)
      }
    }
  } catch {
    await rm(target, { recursive: true, force: true })
    return { ...folder, size: plan.bytes, problem: 'unreadable' }
  }
  return {
    ...folder,
    file,
    path: target,
    size: bytes,
    files,
    ...(leftOut.length ? { leftOut: leftOut.slice(0, LEFT_OUT_KEPT) } : {})
  }
}
