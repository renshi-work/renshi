import { join } from 'node:path'
import type { MainKind } from '../../../main/attachables/kind'
import { untrusted } from '../../../shared/core/untrusted'
import type { AppItem } from '../shared'

/** On one line: its kind of item, its key, its link. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()
/** A copied file by its name ("files/trace.zip"). */
const fileName = (kept: string) => oneLine(kept.split('/').pop() ?? kept)

/**
 * An app's item the user attached: what it is, where from, its link, and its content as the app had it then. Its kind,
 * key, link, title, its line about it and its content were written in the app's tracker by others: they go fenced
 * (`untrusted`), as the names of its files; the heading names only the app, and the folder Renshi copied the files to.
 */
export function appItemPrompt(a: AppItem): string {
  const { item } = a
  const from = a.installation && a.installation.name !== a.app.name ? `${a.app.name} (${a.installation.name})` : a.app.name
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
  prompt: (a) => appItemPrompt(a),
  mainFile: (a) => a.dir,
  titleBy: (a) => a.app.name
}
