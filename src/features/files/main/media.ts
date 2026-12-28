import { createHash, randomBytes, type Hash } from 'node:crypto'
import { constants, createReadStream, createWriteStream } from 'node:fs'
import { copyFile, link, lstat, mkdir, open, readdir, realpath, rm, rmdir, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { containedPath, isInside, realTarget } from '../../../main/platform'
import { isWebUrl } from '../../../shared/core/links'
import { isPrivateHost } from '../../../shared/core/private-host'
import { mediaKind, servedMediaType } from '../../../shared/core/media'
import { fileExtension, screenshotName, type AddedMedia, type MediaToAdd } from '../shared'
import { safeMediaName } from './media-name'
import { HEAD_BYTES, isPage, mediaTypeOf, whyNotShown, type MediaExtension } from './media-type'

/** A larger file is not copied next to a document. */
export const MEDIA_MAX_BYTES = 100 * 1024 * 1024
/** A whole download, its redirects with it. */
const DOWNLOAD_MS = 60_000
/** Names tried for one file: "a.png", "a-2.png"… */
const MAX_NAMES = 10_000

/** Where a document's media goes, as its owner (the project's files, an artifact) has it. */
export interface MediaHome {
  /** The folder the document is served from: nothing is read into the page, nor copied, outside it. Never created. */
  root: string
  /** The document in that folder, "/"-separated. */
  document: string
  /** The folder beside the document its copies go to; '' for right beside it. */
  into: 'media' | ''
  /** Throws, in words for the user, once nothing may be written here any more; asked again before a file is made. */
  check?(): void
  /** A place of the folder nothing is added to nor shown from (`path` as asked, `real` where it is). */
  isProtected?(path: string, real: string): boolean
  /** Told right before a file or a folder is made at `path`; what it returns is called once it is there, or was not `made`. */
  making?(path: string): (made: boolean) => void
}

/** A GET of a web address; null when the site sends Renshi where it may not go (features/links `webGet`). */
export type WebGet = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response | null>

/** A file to copy next to the document. */
interface Source {
  extension: MediaExtension
  /** The name it came with; undefined when it has none. */
  name?: string
  /** Writes it to a file that does not exist yet. */
  write(temp: string): Promise<{ size: number; hash: string }>
}

/** A file or folder that is there, or about to be, in the home's root. */
interface Place {
  root: string
  real: string
  /** Its folders from the document's own, as the document writes them. */
  names: string[]
}

/**
 * Puts a picture, video or sound where a document can show it and gives its address: a copy beside the document, or the
 * file itself when it is already in the document's root. Nothing is ever replaced, and bytes that are there under the same
 * name are not copied twice. What cannot be shown is refused in words for the user. `made`: a file was made.
 */
export async function addMedia(home: MediaHome, media: MediaToAdd, get: WebGet, { downloadMs = DOWNLOAD_MS } = {}): Promise<AddedMedia & { made: boolean }> {
  try {
    if (!/\.(md|markdown)$/i.test(home.document)) throw new Error('Pictures, videos and sounds are added to markdown documents only.')
    home.check?.()
    if ('path' in media) {
      if (media.pasted) await checkPastedPath(media.path)
      const { source, real } = await fromDisk(media.path)
      if (media.pasted) await checkPastedReal(media.path, real)
      const there = await addressInside(home, real)
      if (there) return { src: there, made: false }
      if (source.size > MEDIA_MAX_BYTES) throw new Error(tooLarge(shownName(source.name)))
      return await place(home, source)
    }
    if ('url' in media && media.pasted) checkPastedUrl(media.url)
    // Refused before the wait, not after it.
    if ('url' in media) await placeFor(home)
    return await place(home, 'url' in media ? await fromWeb(media.url, get, downloadMs) : fromBytes(media))
  } catch (error) {
    throw inWords(error)
  }
}

// ---- what a paste's markup names -----------------------------------------------

/**
 * The folders where Word, Outlook and browsers leave the pictures of a copy: the OS's temp folder, Office's on macOS;
 * each as named and where it really is (macOS's `/var` is `/private/var`, Windows may name one `ADMINI~1`).
 */
async function pasteFolders(): Promise<{ named: string[]; real: string[] }> {
  const office = join(homedir(), 'Library', 'Group Containers')
  const groups = (await readdir(office).catch(() => [] as string[])).filter((name) => name.endsWith('.Office')).map((name) => join(office, name, 'TemporaryItems'))
  const named = [tmpdir(), ...groups]
  return { named, real: await Promise.all(named.map((folder) => realpath(folder).catch(() => folder))) }
}

/** Refused before anything is opened: a network path would have Windows connect to that host. */
async function checkPastedPath(path: string): Promise<void> {
  // A network path (`\\server\share`, `//server/share`, `\\?\UNC\…`), or a doubled separator after a drive.
  if (!isAbsolute(path) || /^[\\/]{2}/.test(path) || /^[a-z]:[\\/]{2}/i.test(path) || path.includes('\0')) throw pastedRefusal(path)
  const { named, real } = await pasteFolders()
  if (![...named, ...real].some((folder) => isInside(folder, resolve(path)))) throw pastedRefusal(path)
}

/** Where a pasted file really is, once opened: only in a temp folder's real place. */
async function checkPastedReal(path: string, real: string): Promise<void> {
  if (!(await pasteFolders()).real.some((folder) => isInside(folder, real))) throw pastedRefusal(path)
}

const pastedRefusal = (path: string) => new Error(`${shownName(basename(path))} is not a picture Renshi can take from a paste: copy it by itself.`)

/** An address a paste's markup gave: downloaded by itself only from a public https site; any other is saved on a click. */
function checkPastedUrl(address: string): void {
  const url = URL.canParse(address) ? new URL(address) : null
  if (!url || url.protocol !== 'https:' || isPrivateHost(url.hostname)) throw new Error(`${url?.hostname || 'This address'} is not a public https site, so its picture was not downloaded.`)
}

const tooLarge = (subject: string) => `${subject} is larger than 100 MB.`

/** A name as a message shows it: one line of sane length, whatever was sent. */
function shownName(name: string): string {
  const clean = [...name.slice(0, 1000).replace(/\p{C}/gu, '')]
  return clean.length > 80 ? `${clean.slice(0, 79).join('')}…` : clean.join('').trim() || 'This file'
}

// ---- what is added -----------------------------------------------------------

/** The type of a file from its first bytes, its name only wording the refusal. */
function typeOf(head: Uint8Array, name: string): MediaExtension {
  if (!head.length) throw new Error(`${shownName(name)} is empty.`)
  const type = mediaTypeOf(head)
  const why = whyNotShown(type ?? fileExtension(name))
  if (why) throw new Error(`${shownName(name)}: ${why}`)
  if (!type) throw new Error(`${shownName(name)} is not a picture, video or sound.`)
  // Phones write sounds in a plain MP4, which only their name tells from a video.
  return type === 'mp4' && /\.m4a$/i.test(name) ? 'm4a' : (type as MediaExtension)
}

async function fromDisk(path: string): Promise<{ source: Source & { name: string; size: number }; real: string }> {
  const name = basename(path)
  const shown = shownName(name)
  if (!isAbsolute(path)) throw new Error(`${shown} is no longer there.`)
  let head: Buffer
  let size: number
  let real: string
  try {
    // Before it is opened: opening a named pipe would wait for its writer.
    const info = await stat(path)
    if (info.isDirectory()) throw new Error(`${shown} is a folder. Add the pictures, videos or sounds in it instead.`)
    if (!info.isFile()) throw new Error(`${shown} is not a file.`)
    size = info.size
    real = await realpath(path)
    const handle = await open(real, 'r')
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0)
      head = buffer.subarray(0, bytesRead)
    } finally {
      await handle.close()
    }
  } catch (error) {
    const code = codeOf(error)
    if (!code) throw error
    throw new Error(code === 'ENOENT' || code === 'ENOTDIR' ? `${shown} is no longer there.` : `${shown} cannot be read.`, { cause: error })
  }
  const extension = typeOf(head, name)
  const write = async (temp: string) => {
    const hash = createHash('sha256')
    let written = 0
    const counted = async function* (chunks: AsyncIterable<Buffer>) {
      for await (const chunk of chunks) {
        // The file may be growing.
        if ((written += chunk.length) > MEDIA_MAX_BYTES) throw new Error(tooLarge(shown))
        hash.update(chunk)
        yield chunk
      }
    }
    await pipeline(createReadStream(real), counted, createWriteStream(temp, { flags: 'wx', flush: true }))
    return { size: written, hash: hash.digest('hex') }
  }
  return { source: { extension, name, size, write }, real }
}

function fromBytes({ name = '', data }: { name?: string; data: Uint8Array }): Source {
  // Chromium calls every copied picture "image.png".
  const named = name.trim() && !/^image\.\w+$/i.test(name) ? name : undefined
  if (data.byteLength > MEDIA_MAX_BYTES) throw new Error(tooLarge(shownName(named ?? 'The pasted file')))
  return { extension: typeOf(data, named ?? 'The pasted file'), name: named, write: writeBytes(data) }
}

const writeBytes = (data: Uint8Array) => async (temp: string) => {
  const handle = await open(temp, 'wx')
  try {
    await handle.writeFile(data)
    await handle.sync()
  } finally {
    await handle.close()
  }
  return { size: data.byteLength, hash: createHash('sha256').update(data).digest('hex') }
}

/** Downloads it whole, unless its first bytes say it is of no use. Messages name the site, never the address, which may hold a key. */
async function fromWeb(address: string, get: WebGet, ms: number): Promise<Source> {
  if (!isWebUrl(address) || !URL.canParse(address)) throw new Error('Only a web address (http or https) can be downloaded.')
  const url = new URL(address)
  const site = url.hostname
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), ms)
  const stopped = new Promise<never>((_, reject) => stop.signal.addEventListener('abort', () => reject(stop.signal.reason), { once: true }))
  stopped.catch(() => {})
  /** A request, or a piece of its body, or why it cannot be had. */
  const answered = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await Promise.race([work, stopped])
    } catch (error) {
      throw new Error(stop.signal.aborted ? `${site} took too long to answer.` : `${site} did not answer.`, { cause: error })
    }
  }
  try {
    const headers = { Accept: 'image/png,image/jpeg,image/gif,image/webp,video/*,audio/*;q=0.9,*/*;q=0.1' }
    const response = await answered(get(address, { headers, signal: stop.signal }))
    if (!response) throw new Error(`${site} leads to an address that is not allowed.`)
    if (!response.ok) throw new Error(`${site} answered ${response.status}.`)
    if (Number(response.headers.get('content-length')) > MEDIA_MAX_BYTES) throw new Error(tooLarge(`The file of ${site}`))

    const reader = response.body?.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    let extension: MediaExtension | undefined
    for (let done = !reader; !done; ) {
      const read = await answered(reader!.read())
      done = read.done
      if (read.value) {
        chunks.push(read.value)
        size += read.value.byteLength
      }
      if (size > MEDIA_MAX_BYTES) throw new Error(tooLarge(`The file of ${site}`))
      if (!extension && size >= HEAD_BYTES) extension = typeFromSite(Buffer.concat(chunks), site)
    }
    const data = Buffer.concat(chunks)
    extension ??= typeFromSite(data, site)
    return { extension, name: nameIn(url), write: writeBytes(data) }
  } finally {
    clearTimeout(timer)
    // The rest of it, when it was refused on the way.
    stop.abort()
  }
}

function typeFromSite(head: Uint8Array, site: string): MediaExtension {
  if (!head.length) throw new Error(`${site} gave an empty file.`)
  const type = mediaTypeOf(head)
  const why = type && whyNotShown(type)
  if (why) throw new Error(`${site}: ${why}`)
  if (!type) throw new Error(isPage(head) ? `${site} gave a page, not a picture.` : `${site} gave a file that is not a picture, video or sound.`)
  return type as MediaExtension
}

/** What an address calls its file: the end of its path, else its site. */
function nameIn(url: URL): string {
  const last = url.pathname.split('/').findLast(Boolean)
  if (!last) return url.hostname
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}

// ---- where it goes -----------------------------------------------------------

/** The folders of the document, from the root. */
const foldersOf = (document: string) => document.split('/').slice(0, -1)

/** The address, from the document, of a file that is already where it can be shown; undefined for any other. */
async function addressInside(home: MediaHome, real: string): Promise<string | undefined> {
  const root = await rootOf(home)
  if (!isInside(root, real) || !servedMediaType(real)) return undefined
  const path = relative(root, real)
  if (home.isProtected?.(join(home.root, path), real)) return undefined
  const names = path.split(sep)
  // A "\" in a name is a separator to whoever reads the address.
  if (names.some((name) => name.includes('\\'))) return undefined
  return addressOf(posix.relative(`/${foldersOf(home.document).join('/')}`, `/${names.join('/')}`).split('/'))
}

/**
 * An address as a document writes it, for `documentMediaSrc` and any markdown to read back: what ends an address or a
 * path, or means something in markdown, is percent-encoded; letters of any language stay.
 */
const addressOf = (names: string[]) =>
  names.map((name) => name.replace(/[\s%?#:()<>[\]"'`&|*\p{Cc}]/gu, (character) => [...Buffer.from(character)].map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`).join(''))).join('/')

async function rootOf(home: MediaHome): Promise<string> {
  try {
    return await realpath(home.root)
  } catch (error) {
    throw new Error(GONE, { cause: error })
  }
}

const GONE = 'The folder of this document is no longer there.'

/** The folder a copy goes to, made or not, refused when it is not really in the root: a link may lead anywhere. */
async function placeFor(home: MediaHome): Promise<Place> {
  home.check?.()
  const root = await rootOf(home)
  const document = containedPath(home.root, home.document)
  if (!document) throw new Error('That document is outside its folder.')
  const names = home.into ? [await folderBeside(dirname(document), home.into)] : []
  const asked = resolve(dirname(document), ...names)
  const real = realTarget(asked)
  if (!real || !isInside(root, real, { allowRoot: true })) throw new Error(`The folder ${names[0] ? `“${names[0]}” beside` : 'of'} this document is a link to another place: nothing is added there.`)
  if (home.isProtected?.(asked, real)) throw new Error('This folder belongs to git or to Renshi: nothing is added to it.')
  return { root, real, names }
}

/** The folder's name as it is on disk ("Media"): the address must say the same, as most servers and Linux tell cases apart. */
async function folderBeside(dir: string, name: string): Promise<string> {
  const there = (await readdir(dir).catch(() => [])).filter((entry) => entry.toLowerCase() === name)
  if (!there.length) return name
  const found = there.includes(name) ? name : there[0]
  const info = await stat(join(dir, found)).catch(() => null)
  if (!info?.isDirectory()) throw new Error(`“${found}” beside this document is not a folder: nothing can be added to it.`)
  return found
}

async function place(home: MediaHome, source: Source): Promise<AddedMedia & { made: boolean }> {
  // Looked at again: a download takes a while.
  const { root, real, names } = await placeFor(home)
  const making = (path: string) => home.making?.(join(home.root, relative(root, path)))
  const folders: { path: string; told: ReturnType<typeof making> }[] = []
  let made = false
  try {
    // One by one from the root, which is never made: a separate copy that was removed stays so.
    let path = root
    for (const name of relative(root, real).split(sep).filter(Boolean)) {
      path = join(path, name)
      if (await stat(path).catch(() => null)) continue
      const told = making(path)
      const isNew = await mkdir(path).then(
        () => true,
        (error: unknown) => {
          if (codeOf(error) === 'EEXIST') return false
          told?.(false)
          throw error
        }
      )
      if (isNew) folders.unshift({ path, told })
      else told?.(false)
    }
    const temp = join(real, `.renshi-${randomBytes(6).toString('hex')}.tmp`)
    try {
      const written = await source.write(temp)
      home.check?.()
      const named = await giveName(real, temp, nameFor(source), written, making)
      made = named.made
      return { src: addressOf([...names, named.name]), made }
    } finally {
      await rm(temp, { force: true })
    }
  } finally {
    for (const { path, told } of folders) {
      // Left empty by a copy that failed; one that holds something stays.
      if (!made) await rmdir(path).catch(() => {})
      told?.(made)
    }
  }
}

function nameFor({ name, extension }: Source) {
  const kind = mediaKind(`a.${extension}`)
  const fallback = kind === 'video' ? 'video' : kind === 'audio' ? 'sound' : 'picture'
  return safeMediaName(name ?? (kind === 'image' ? screenshotName(new Date()) : fallback), extension, fallback)
}

/** As macOS and Windows compare names. */
const folded = (name: string) => name.normalize('NFC').toLowerCase()
const namesIn = async (dir: string) => new Map((await readdir(dir)).map((name) => [folded(name), name]))

/** Gives `temp` the first free name of `dir`, or finds the same file under one of the names before. */
async function giveName(
  dir: string,
  temp: string,
  { stem, extension }: { stem: string; extension: string },
  written: { size: number; hash: string },
  making: (path: string) => ((made: boolean) => void) | undefined
): Promise<{ name: string; made: boolean }> {
  let names = await namesIn(dir)
  for (let n = 1; n <= MAX_NAMES; n++) {
    const name = n === 1 ? `${stem}${extension}` : `${stem}-${n}${extension}`
    if (!names.has(folded(name))) {
      const path = join(dir, name)
      const told = making(path)
      let made = false
      try {
        made = await putAt(temp, path)
      } finally {
        told?.(made)
      }
      if (made) return { name, made }
      // Someone else's came first.
      names = await namesIn(dir)
    }
    const there = names.get(folded(name)) ?? name
    if (await holds(join(dir, there), written)) return { name: there, made: false }
  }
  throw new Error('Too many files beside this document have this name.')
}

/** The whole file under its name at once, unless something is there: false then. Unlike a rename, a hard link never replaces. */
async function putAt(temp: string, path: string): Promise<boolean> {
  const isTaken = (error: unknown) => {
    if (codeOf(error) === 'EEXIST') return false
    throw error
  }
  try {
    await link(temp, path)
    return true
  } catch (error) {
    if (codeOf(error) === 'EEXIST') return false
    // A disk without hard links (exFAT, some network drives).
    return copyFile(temp, path, constants.COPYFILE_EXCL).then(() => true, isTaken)
  }
}

/** Whether the file at `path` has these very bytes. A link does not count: it may lead anywhere. */
async function holds(path: string, { size, hash }: { size: number; hash: string }): Promise<boolean> {
  try {
    const info = await lstat(path)
    if (!info.isFile() || info.size !== size) return false
    const found: Hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) found.update(chunk as Buffer)
    return found.digest('hex') === hash
  } catch {
    return false
  }
}

// ---- failures ----------------------------------------------------------------

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code

/** A refusal as it is; what the disk said, in words for the user. */
function inWords(error: unknown): unknown {
  const code = codeOf(error)
  if (!code) return error
  const words = ['EACCES', 'EPERM', 'EROFS'].includes(code)
    ? 'The folder of this document does not allow writing.'
    : ['ENOSPC', 'EDQUOT'].includes(code)
      ? 'The disk is full.'
      : ['ENOENT', 'ENOTDIR'].includes(code)
        ? GONE
        : 'The file could not be saved next to this document.'
  return new Error(words, { cause: error })
}
