import type { MainKind } from '../../../main/attachables/kind'
import { untrusted } from '../../../shared/core/untrusted'
import type { AppItem } from '../shared'

/** On one line: its kind of item, its key, its link. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/**
 * An app's item the user attached: what it is, where from, its link, and its content as the app had it then. Its kind,
 * key, link, title, its line about it and its content were written in the app's tracker by others: they go fenced
 * (`untrusted`); the heading names only the app.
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
    '',
    item.text.trim()
  ].join('\n')
  return [`# Item from ${from}`, `The user attached it from the app ${from}, as the app had it at that moment.`, '', untrusted(a.app.name, content)].join('\n')
}

/** The app-item kind of Attachable, as main sees it. */
export const appItemKind: MainKind<AppItem> = {
  folder: 'app-items',
  prompt: (a) => appItemPrompt(a),
  mainFile: (a) => a.dir,
  titleBy: (a) => a.app.name
}
