import { isFileLink } from '@/lib/file-links'

/** "a/../b/./c" as "b/c"; null when it leaves the root. */
function normalized(path: string): string | null {
  const parts: string[] = []
  for (const part of path.split(/[\\/]/)) {
    if (part === '' || part === '.') continue
    if (part !== '..') parts.push(part)
    else if (!parts.pop()) return null
  }
  return parts.length ? parts.join('/') : null
}

/**
 * The files a document's link may mean, best first, "/"-separated under `root` (an absolute folder): from the document's
 * own folder `from`, then from the root, as agents often write them; an absolute path only inside the root. The part
 * after `#` or `?` and a line number ("a.ts:14") are left out.
 */
export function linkedPaths(href: string, { from, root }: { from: string; root: string }): string[] {
  if (!isFileLink(href)) return []
  let path = href.trim().split(/[?#]/)[0].replace(/:\d+(:\d+)?$/, '')
  try {
    path = decodeURIComponent(path)
  } catch {
    /* Not encoded: as written. */
  }
  const slashes = (p: string) => p.replace(/\\/g, '/')
  const base = `${slashes(root).replace(/\/+$/, '')}/`
  const absolute = /^([\\/]|[a-z]:[\\/])/i.test(path)
  if (absolute && !slashes(path).startsWith(base)) return []
  const found = absolute ? [normalized(slashes(path).slice(base.length))] : [normalized(`${from}/${path}`), normalized(path)]
  return [...new Set(found.filter((p) => p !== null))]
}
