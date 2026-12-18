import { join } from 'node:path'
import type { AppItemSet } from '@renshi/app-sdk'
import type { MainKind, PromptContext, PromptServer } from '../../../main/attachables/kind'
import { untrusted } from '../../../shared/core/untrusted'
import type { AppItem } from '../shared'

/** On one line: its kind of item, its key, its link. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()
/** A copied file by its name ("files/trace.zip"). */
const fileName = (kept: string) => oneLine(kept.split('/').pop() ?? kept)

/** Up to this many ids of a set go in its section; more go in a file beside it (`SET_IDS_FILE`). */
export const SET_IDS_INLINE = 200
/** The file of a set's ids, one per line, in the item's folder (written by `session-items.ts`). */
export const SET_IDS_FILE = 'ids.txt'

/** A tool's name as servers give them: anything else is not named to the agent. */
const TOOL_NAME = /^[\w.-]{1,128}$/

const pad = (n: number) => String(n).padStart(2, '0')
/** "14:02 (2026-12-17)", in this computer's time. */
function asOf(at: number): string {
  const d = new Date(at)
  return `${pad(d.getHours())}:${pad(d.getMinutes())} (${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())})`
}

/** "248 conversations", "1 conversation", "12 items". */
const counted = (count: number, noun: string | undefined) => {
  const word = oneLine(noun ?? '') || 'item'
  return `${count} ${count === 1 ? word : `${word}s`}`
}

/** The server of the set's `rest`, as this chat's agent sees it: one of the item's installation's own servers that the chat has. */
function restServer(a: AppItem, set: AppItemSet, servers: PromptServer[] | undefined): PromptServer | undefined {
  const rest = set.rest
  if (!rest || !a.installation || !TOOL_NAME.test(rest.tool)) return undefined
  return servers?.find((s) => s.installationId === a.installation!.id && s.server === rest.server)
}

/**
 * A selection or a search of an app (`AppItemData.set`, SDK 1.6): when it was taken, its query, scope, count and first
 * rows, fenced; every id inline or in `ids.txt`; and how to read the rest, named as this chat's agent sees the app's
 * server (or that it cannot: the chat has no tools of the app). No limit of 10: the agent reads what it needs.
 */
function setPrompt(a: AppItem, set: AppItemSet, from: string, context: Partial<PromptContext>): string {
  const { item } = a
  const what = set.of === 'search' ? 'A search' : 'A selection'
  const rows = set.rows ?? []
  const ids = set.ids ?? []
  const server = context.appTools === false ? undefined : restServer(a, set, context.servers)
  const more = set.count > rows.length
  const reading = !more
    ? ''
    : server
      ? ` To read the rest, call \`${server.name}\` › \`${set.rest!.tool}\` with the input given under "Input for the rest".`
      : ` You have the first ${rows.length} only: ${from}'s tools are not in this chat, so the rest cannot be read here.`
  const idsLine = ids.length > SET_IDS_INLINE ? ` Every one's id (${ids.length}) is in ${join(a.dir, SET_IDS_FILE)}, one per line.` : ''
  const content = [
    `Title: ${item.title}`,
    ...(set.query ? [`Query: ${oneLine(set.query)}`] : []),
    ...(set.scope ? [`Where: ${oneLine(set.scope)}`] : []),
    `Count: ${counted(set.count, set.noun)}`,
    ...(rows.length ? [`The first ${rows.length}:`, ...rows.map((r) => `- ${oneLine(r.title)}${r.line ? ` · ${oneLine(r.line)}` : ''} (id ${oneLine(r.id)})`)] : []),
    ...(ids.length && ids.length <= SET_IDS_INLINE ? [`Ids: ${ids.map(oneLine).join(', ')}`] : []),
    ...(server ? [`Input for the rest: ${JSON.stringify(set.rest!.input ?? {})}`] : []),
    ...(item.text.trim() ? ['', item.text.trim()] : [])
  ].join('\n')
  return [
    `# ${what} from ${from}`,
    `${what} the user handed over from the app ${from}, as of ${asOf(set.at)}; it may have changed in ${from} since.${idsLine}${reading}`,
    '',
    untrusted(a.app.name, content)
  ].join('\n')
}

/**
 * An app's item the user attached: what it is, where from, its link, and its content as the app had it then. Its kind,
 * key, link, title, its line about it and its content were written in the app's tracker by others: they go fenced
 * (`untrusted`), as the names of its files; the heading names only the app, and the folder Renshi copied the files to.
 */
export function appItemPrompt(a: AppItem, context: Partial<PromptContext> = {}): string {
  const { item } = a
  const from = a.installation && a.installation.name !== a.app.name ? `${a.app.name} (${a.installation.name})` : a.app.name
  if (item.set) return setPrompt(a, item.set, from, context)
  const content = [
    ...(item.kind ? [`Kind: ${oneLine(item.kind)}`] : []),
    ...(item.key ? [`Key: ${oneLine(item.key)}`] : []),
    ...(item.url ? [`Link: ${oneLine(item.url)}`] : []),
    `Title: ${item.title}`,
    ...(item.meta ? [item.meta] : []),
    ...(item.files?.length ? [`Files: ${item.files.map(fileName).join(', ')}`] : []),
    ...(item.image ? [`Picture: ${fileName(item.image)}`] : []),
    ...(a.leftOut?.length ? [`Not copied: ${a.leftOut.map(oneLine).join(' ')}`] : []),
    '',
    item.text.trim()
  ].join('\n')
  const copies = item.files?.length || item.image ? ` Its files, copied with it, are in ${join(a.dir, 'files')}: read those you need.` : ''
  return [`# Item from ${from}`, `The user attached it from the app ${from}, as the app had it at that moment.${copies}`, '', untrusted(a.app.name, content)].join('\n')
}

/** The app-item kind of Attachable, as main sees it. */
export const appItemKind: MainKind<AppItem> = {
  folder: 'app-items',
  prompt: (a, context) => appItemPrompt(a, context),
  mainFile: (a) => a.dir,
  titleBy: (a) => a.app.name
}
