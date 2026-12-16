import { SERVED_MEDIA } from '../../../shared/core/media'
import { whyNotShown, type MediaExtension } from './media-type'

/** Characters of a name, its extension with it; and bytes, since a disk allows 255 of them and a "-2" may follow. */
const MAX_CHARACTERS = 100
const MAX_BYTES = 200

/** What a markdown address, a URL, a shell or Windows gives a meaning of its own. */
const SPECIAL = /[\\/:*?"<>|#%()[\]{}&'`]/g
/** Windows keeps these for its devices, whatever comes after a dot. */
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[\d¹²³])$/i
/** What a web server calls the script that gave the picture. */
const SCRIPT = /^(jfif|jpe|apng|html?|php|aspx?|ashx|jspx?|cgi)$/

const isServed = (extension: string) => Object.values(SERVED_MEDIA).some((types) => Object.hasOwn(types, extension))

/** Without the dots and dashes at its ends (and a "~", with which programs start the names of their own files). */
function trimmed(text: string): string {
  let start = 0
  while (start < text.length && '.-~'.includes(text[start])) start++
  return trimmedEnd(text.slice(start))
}

function trimmedEnd(text: string): string {
  let end = text.length
  while (end > 0 && '.-~'.includes(text[end - 1])) end--
  return text.slice(0, end)
}

/**
 * A name a file may be saved under next to a document, from one that may come from anywhere (a web page, an address):
 * readable, the same on every system, in git and in a markdown address, never a hidden file nor one the artifacts list
 * takes for a leftover ("a.part.png"). Its extension is the one it has when that says `extension`, else that one.
 * `fallback`: what to call it when nothing is left.
 */
export function safeMediaName(name: string, extension: MediaExtension, fallback: string): { stem: string; extension: string } {
  // Cut first: what follows then takes no time, whatever was sent.
  const clean = trimmedEnd(
    name
      .slice(0, 1000)
      .normalize('NFC')
      .replace(/\s/g, '-')
      .replace(/\p{C}/gu, '')
      .replace(SPECIAL, '')
  )
  const dot = clean.lastIndexOf('.')
  const last = clean.slice(dot + 1).toLowerCase()
  const says = dot >= 0 && (last === extension || (extension === 'jpg' && last === 'jpeg'))
  const known = dot >= 0 && (isServed(last) || SCRIPT.test(last) || !!whyNotShown(last))
  const suffix = says ? clean.slice(dot) : `.${extension}`
  let stem = (says || known ? clean.slice(0, dot) : clean).replace(/-+/g, '-').replace(/\.(?=(tmp|swp|part|crdownload)(\.|$))/gi, '-')
  let bytes = 0
  // By character, never through the middle of one.
  stem = [...trimmed(stem)]
    .slice(0, MAX_CHARACTERS - suffix.length)
    .filter((character) => (bytes += Buffer.byteLength(character)) <= MAX_BYTES)
    .join('')
  stem = trimmed(stem) || fallback
  return { stem: RESERVED.test(stem.split('.')[0]) ? `_${stem}` : stem, extension: suffix }
}
