import { useState } from 'react'
import type { ReactNode } from 'react'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { Spinner } from '@renshi/design/components/spinner'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import type { FolderListing } from './use-folder-listings'
import { FoundName } from './FoundName'
import type { FoundItem } from './item-found'
import { baseName, buildTree, type TreeItem, type TreeNode } from './item-tree'
import { TreeMenu } from './TreeMenu'
import { RowTooltip, TREE_ICON, TreeFolderIcon, treeIndent, TreeRow, type ItemDrag } from './TreeRow'
import { useTreeKeys } from './use-tree-keys'
import { NameField, type NameEditing } from './NameField'
import { cn } from '@/lib/utils'

interface Row {
  key: string
  /** 1 for the items, then one more per folder. */
  level: number
  /** `note`: a quiet line (loading, empty, error) the keyboard skips. */
  kind: 'item' | 'dir' | 'file' | 'note'
  item: TreeItem
  /** Inside the folder item; "" for the item itself. */
  path: string
  name: string
  /** Set on rows that fold. */
  expanded?: boolean
  /** The row this one sits in. */
  parent: string | null
  /** A note telling why the folder's files are missing. */
  failed?: boolean
  /** A search hit: where it is (`FoundItem.where`). */
  where?: string
}

const itemKey = (id: string) => `a:${id}`
const entryKey = (id: string, path: string) => `f:${id}/${path}`

/**
 * A list tab's list in tree mode (ListDetail's rail; Artifacts, Uploads): one explorer-style tree
 * where the items are the first level and a folder item unfolds its files in place, every row the
 * same height at every depth. A folder (the item or one inside it) opens like a file, showing what
 * it holds and attaching on its own; clicking it again, or its chevron, folds it. The selected folder
 * unfolds; inner folders start open. Its keys are every tree's (`useTreeKeys`); F2 renames (where
 * `onRename` is given). While the list is searched (`found`), the hits replace the tree as flat rows, with the same keys,
 * marks, drag and menu; once the search is cleared the tree comes back unfolded on what is open.
 */
export function ItemTree({
  label,
  items,
  selected,
  openOf,
  listingOf,
  marks,
  drag,
  menu,
  onSelect,
  onOpen,
  onRename,
  editingOf,
  found
}: {
  /** The tree's accessible name ("Artifacts", "Uploads"). */
  label: string
  /** In list order. */
  items: TreeItem[]
  /** The item on screen. */
  selected: string
  /** What a folder item shows: a file or folder inside it, "" for the folder itself, null while unknown. */
  openOf: (id: string) => string | null
  listingOf: (id: string) => FolderListing
  /** The trailing marks (ItemMarks) of an item (`path` "") or of a file or folder inside it. */
  marks?: (id: string, path: string) => ReactNode
  /** What a row drags to the composer (an item: `path` ""); null when it does not drag. */
  drag?: (id: string, path: string) => ItemDrag | null
  /** A row's right-click menu (an item: `path` ""). */
  menu?: (id: string, path: string) => ReactNode
  /** Opens an item that is not a folder. */
  onSelect: (id: string) => void
  /** Opens a folder item (`path` "") or a file or folder inside it. */
  onOpen: (id: string, path: string) => void
  /** F2 on a row: the item (`path` undefined), or a file or folder inside it. */
  onRename?: (id: string, path?: string) => void
  /** The name field open on a row (an item: `path` ""), in place of its name; null on the others. */
  editingOf?: (id: string, path: string) => NameEditing | null
  /** The hits of a search (`findItems`), shown instead of the tree; `none` is the note when there is none. */
  found?: { hits: FoundItem[]; query: string; none: string } | null
}) {
  const selectedItem = items.find((a) => a.id === selected)
  // The folder items unfolded; the selected one unfolds whenever it becomes selected.
  const [unfolded, setUnfolded] = useState<Set<string>>(() => new Set(selectedItem?.folder ? [selected] : []))
  const [unfoldedFor, setUnfoldedFor] = useState(selected)
  if (unfoldedFor !== selected) {
    setUnfoldedFor(selected)
    if (selectedItem?.folder && !unfolded.has(selected)) setUnfolded(new Set(unfolded).add(selected))
  }
  // Inner folders the user folded (entry keys).
  const [closed, setClosed] = useState<Set<string>>(() => new Set())
  // The search cleared: the tree comes back unfolded on what is open.
  const [searched, setSearched] = useState(!!found)
  if (searched !== !!found) {
    setSearched(!!found)
    const open = !found && selectedItem?.folder ? openOf(selected) : null
    if (open !== null && selectedItem) {
      if (!unfolded.has(selected)) setUnfolded(new Set(unfolded).add(selected))
      const parents = open.split('/').slice(0, -1).map((_, i, parts) => entryKey(selected, parts.slice(0, i + 1).join('/')))
      if (parents.some((k) => closed.has(k))) setClosed(new Set([...closed].filter((k) => !parents.includes(k))))
    }
  }

  const rows: Row[] = []
  const byId = new Map(items.map((a) => [a.id, a]))
  for (const hit of found?.hits ?? []) {
    const item = byId.get(hit.id)
    if (!item) continue
    rows.push({ key: hit.key, level: 1, kind: hit.path === undefined ? 'item' : 'file', item, path: hit.path ?? '', name: hit.name, parent: null, where: hit.where })
  }
  if (found && !rows.length) rows.push({ key: 'found:note', level: 1, kind: 'note', item: items[0], path: '', name: found.none, parent: null })
  for (const a of found ? [] : items) {
    const key = itemKey(a.id)
    const open = a.folder && unfolded.has(a.id)
    rows.push({ key, level: 1, kind: 'item', item: a, path: '', name: a.title, expanded: a.folder ? open : undefined, parent: null })
    if (!open) continue
    const { entries, error } = listingOf(a.id)
    const note = (name: string, failed = false) => rows.push({ key: `${key}:note`, level: 2, kind: 'note', item: a, path: '', name, parent: key, failed })
    if (error) note(error, true)
    else if (!entries) note('')
    else if (!entries.length) note('Empty folder')
    const walk = (nodes: TreeNode[], level: number, parent: string) => {
      for (const { entry, children } of nodes) {
        const k = entryKey(a.id, entry.path)
        const isDir = entry.type === 'dir'
        const expanded = isDir && !closed.has(k)
        rows.push({
          key: k,
          level,
          kind: isDir ? 'dir' : 'file',
          item: a,
          path: entry.path,
          name: baseName(entry.path),
          expanded: isDir ? expanded : undefined,
          parent
        })
        if (expanded) walk(children, level + 1, k)
      }
    }
    if (entries) walk(buildTree(entries), 2, key)
  }

  // The row on screen: what the selected folder shows when its row is there, else the item.
  const openPath = selectedItem?.folder ? openOf(selectedItem.id) : null
  const openRow = openPath ? entryKey(selected, openPath) : null
  const activeKey = openRow && rows.some((r) => r.key === openRow) ? openRow : itemKey(selected)

  const setExpanded = (row: Row, open: boolean) => {
    if (row.kind === 'item') {
      const next = new Set(unfolded)
      if (open) next.add(row.item.id)
      else next.delete(row.item.id)
      setUnfolded(next)
    } else {
      const next = new Set(closed)
      if (open) next.delete(row.key)
      else next.add(row.key)
      setClosed(next)
    }
  }

  const activate = (row: Row) => {
    if (row.kind === 'note') return
    if (row.kind === 'item' && !row.item.folder) return onSelect(row.item.id)
    if (found) return onOpen(row.item.id, row.path)
    if (row.kind === 'file') return onOpen(row.item.id, row.path)
    // A folder on screen folds and unfolds; any other opens, unfolding.
    if (row.key === activeKey) return setExpanded(row, !row.expanded)
    onOpen(row.item.id, row.path)
    if (!row.expanded) setExpanded(row, true)
  }

  const rowOf = (key: string) => rows.find((r) => r.key === key)
  const keys = useTreeKeys({
    rows: rows.filter((r) => r.kind !== 'note'),
    activeKey,
    onFold: (key, open) => {
      const row = rowOf(key)
      if (row) setExpanded(row, open)
    },
    onActivate: (key) => {
      const row = rowOf(key)
      if (row) activate(row)
    },
    onKey: (key, rowKey) => {
      const row = rowOf(rowKey)
      if (key !== 'F2' || !row || row.kind === 'note' || !onRename) return false
      onRename(row.item.id, row.path || undefined)
      return true
    }
  })

  return (
    <ScrollArea className="min-h-0 flex-1">
      <TreeMenu
        menuOf={(key) => {
          const row = rowOf(key)
          return row && row.kind !== 'note' ? menu?.(row.item.id, row.path) : null
        }}
      >
        {(openKey) => (
      // ScrollArea lays its content out as a table; with no intrinsic width the tree takes the rail's, so names truncate.
      <div role="tree" aria-label={label} className="flex flex-col py-1 contain-inline-size" onKeyDown={keys.onKeyDown}>
        {rows.map((row) => {
          const editing = row.kind === 'note' ? null : (editingOf?.(row.item.id, row.path) ?? null)
          return row.kind === 'note' ? (
            <div
              key={row.key}
              role="treeitem"
              aria-level={row.level}
              aria-disabled
              className="flex h-7 shrink-0 items-center gap-1.5 pr-2.5 text-xs text-muted-foreground"
              style={{ paddingLeft: treeIndent(row.level) }}
            >
              <span className="size-3 shrink-0" />
              {row.name ? <span className={cn('min-w-0 truncate', row.failed && 'text-destructive')}>{row.name}</span> : <Spinner className="size-3" />}
            </div>
          ) : (
            <RowTooltip key={row.key} path={row.where ? `${row.where}/${row.name}` : row.path || row.item.title}>
            <TreeRow
              ref={(el) => keys.register(row.key, el)}
              rowKey={row.key}
              level={row.level}
              expanded={row.expanded}
              active={row.key === activeKey}
              tabStop={row.key === keys.tabStop}
              icon={
                row.kind === 'file' ? (
                  <FileTypeIcon file={row.path} className={TREE_ICON} />
                ) : row.kind === 'dir' || row.item.folder ? (
                  <TreeFolderIcon open={row.expanded} className={TREE_ICON} />
                ) : (
                  row.item.icon(TREE_ICON)
                )
              }
              name={
                editing ? (
                  <NameField key={editing.key} editing={editing} />
                ) : found ? (
                  <FoundName path={row.name} query={found.query} where={row.where} />
                ) : (
                  row.name
                )
              }
              editing={!!editing}
              marks={marks?.(row.item.id, row.path)}
              drag={editing ? null : (drag?.(row.item.id, row.path) ?? null)}
              outlined={openKey === row.key}
              onClick={() => {
                keys.setFocusKey(row.key)
                activate(row)
              }}
              onToggle={() => {
                keys.setFocusKey(row.key)
                setExpanded(row, !row.expanded)
              }}
              onFocus={() => keys.setFocusKey(row.key)}
            />
            </RowTooltip>
          )
        })}
      </div>
        )}
      </TreeMenu>
    </ScrollArea>
  )
}
