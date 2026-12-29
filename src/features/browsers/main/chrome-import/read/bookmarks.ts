import { join } from 'node:path'
import type { ImportBookmark } from '../types'
import { obj, readJson, str } from './files'

/**
 * A profile's bookmarks: `Bookmarks` and, when the browser keeps the Google account's apart, `AccountBookmarks`. Every
 * http(s) one, its folders kept as words (the root's name first: "Bookmarks bar"), each address once.
 */

const ROOTS: [key: string, name: string][] = [
  ['bookmark_bar', 'Bookmarks bar'],
  ['other', 'Other bookmarks'],
  ['synced', 'Mobile bookmarks']
]

export async function readBookmarks(profile: string): Promise<ImportBookmark[]> {
  const out: ImportBookmark[] = []
  const seen = new Set<string>()
  const walk = (node: Record<string, unknown>, folders: string[]) => {
    if (node.type === 'url') {
      const url = str(node.url)
      if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) return
      seen.add(url)
      out.push({ name: str(node.name) ?? url, url, folders })
      return
    }
    const children = Array.isArray(node.children) ? node.children : []
    for (const child of children) {
      const c = obj(child)
      if (c) walk(c, c.type === 'folder' ? [...folders, str(c.name) ?? ''] : folders)
    }
  }
  for (const file of ['Bookmarks', 'AccountBookmarks']) {
    const roots = obj(obj(await readJson(join(profile, file)))?.roots)
    if (!roots) continue
    for (const [key, name] of ROOTS) {
      const root = obj(roots[key])
      if (root) walk(root, [str(root.name) ?? name])
    }
  }
  return out
}
