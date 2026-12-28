import { useEffect, useState, type ReactNode } from 'react'
import type { ChatId } from '../../../shared/core/ids'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { NameField, RowTooltip, TREE_ICON, TreeFolderIcon, treeIndent, TreeMenu, TreeRow, useTreeKeys, type NameEditing } from '@/workspace/list-tab'
import { PROJECT_FILE_DRAG_TYPE } from './drag'
import { FileMarkView } from './FileMark'
import { fileFacts, fileMark, folderMarks, type FileStates } from './file-marks'
import { FileMenu } from './FileMenu'
import { DRAFT_KEY, type FileRow } from './file-rows'
import type { DraftEditing } from './use-entry-actions'

/**
 * The rows of the Files list, its tree or what its search found: a file's one mark (`fileMark`), the rest in the row's
 * tooltip, and the right-click menu. A folder folds when pressed (it has no page); a deleted file keeps its row and
 * opens nothing. Every row drags to the composer, as a reference. The keys are every tree's (`useTreeKeys`), and on a row
 * still on disk F2 renames, Delete or Mod+Backspace deletes.
 */
export function FileTree({
  label,
  rows,
  states,
  selected,
  nameOf,
  note,
  editing,
  draft,
  blankMenu,
  onSelect,
  onFold,
  onFocusKey,
  ...menu
}: {
  /** The tree's accessible name. */
  label: string
  rows: FileRow[]
  states: FileStates
  /** The file on screen. */
  selected: string | null
  /** A row's name when it is more than the name (a search result with its folder). */
  nameOf?: (row: FileRow) => ReactNode
  /** A quiet line after the rows. */
  note?: string
  /** The name field open on a row, in place of its name. */
  editing: { path: string; field: NameEditing } | null
  /** The file or folder being made: its row (`withDraft`, in `rows`) holds the field. */
  draft: DraftEditing | null
  /** The right-click menu of the room under the rows. */
  blankMenu?: ReactNode
  onSelect: (path: string) => void
  onFold: (path: string, open: boolean) => void
  /** The row with the keyboard changed (null: none shown). */
  onFocusKey?: (key: string | null) => void
  /** Left out with Delete, New and Paste: a read-only tree (F2 and Delete do nothing). */
  onRename?: (path: string, folder: boolean) => void
  onDelete?: (path: string, folder: boolean) => void
  onCreate?: (parent: string, kind: 'file' | 'folder') => void
  onCopy: (path: string) => void
  onPaste?: (folder: string, sources: string[]) => void
  sessionId: string
  chatId: ChatId
  cwd: string
  onShowDiff: (path: string) => void
}) {
  const folders = folderMarks(states)
  const activate = (key: string) => {
    const row = rows.find((r) => r.key === key)
    if (row?.entry.dir) onFold(key, !row.expanded)
    else if (row && !row.deleted) onSelect(key)
  }
  const keyRows = rows.filter((r) => !r.draft)
  const keys = useTreeKeys({
    rows: keyRows,
    activeKey: selected,
    onFold,
    onActivate: activate,
    onKey: (key, rowKey, e) => {
      const row = rows.find((r) => r.key === rowKey)
      if (!row || row.deleted || editing || draft) return false
      if (key === 'F2' && menu.onRename) menu.onRename(row.key, !!row.entry.dir)
      else if ((key === 'Delete' || (key === 'Backspace' && (e.metaKey || e.ctrlKey))) && menu.onDelete) menu.onDelete(row.key, !!row.entry.dir)
      else return false
      return true
    }
  })
  const { focusKey } = keys
  useEffect(() => onFocusKey?.(focusKey), [focusKey, onFocusKey])

  return (
    <TreeMenu
      menuOf={(key) => {
        const row = keyRows.find((r) => r.key === key)
        return row && !editing && <FileMenu row={row} changed={!row.entry.dir && states.changes.has(row.entry.path)} {...menu} />
      }}
      blankMenu={editing || draft ? undefined : blankMenu}
    >
      {(openKey) => (
        <ScrollArea className="min-h-0 flex-1">
          {/* ScrollArea lays its content out as a table; with no intrinsic width the tree takes the rail's, so names truncate. */}
          <div role="tree" aria-label={label} className="flex flex-col py-1 contain-inline-size" onKeyDown={keys.onKeyDown}>
            {rows.map((row) => {
              if (row.draft && draft) return <DraftRow key={row.key} level={row.level} draft={draft} />
              const { path, dir, ignored } = row.entry
              const field = editing?.path === row.key ? editing.field : null
              return (
                <RowTooltip key={row.key} path={path} facts={dir ? undefined : fileFacts(path, states)}>
                  <TreeRow
                    ref={(el) => keys.register(row.key, el)}
                    rowKey={row.key}
                    level={row.level}
                    expanded={row.expanded}
                    active={path === selected}
                    tabStop={row.key === keys.tabStop}
                    icon={dir ? <TreeFolderIcon open={row.expanded} className={TREE_ICON} /> : <FileTypeIcon file={path} className={TREE_ICON} />}
                    name={field ? <NameField key={field.key} editing={field} /> : (nameOf?.(row) ?? row.name)}
                    editing={!!field}
                    marks={dir ? !row.expanded && <FileMarkView mark={folders.get(path)} /> : <FileMarkView mark={fileMark(path, states)} />}
                    drag={row.deleted || field ? null : { type: PROJECT_FILE_DRAG_TYPE, data: path }}
                    quiet={ignored}
                    struck={row.deleted && !dir}
                    outlined={openKey === row.key}
                    onClick={() => {
                      keys.setFocusKey(row.key)
                      activate(row.key)
                    }}
                    onToggle={() => {
                      keys.setFocusKey(row.key)
                      onFold(path, !row.expanded)
                    }}
                    onFocus={() => keys.setFocusKey(row.key)}
                  />
                </RowTooltip>
              )
            })}
          </div>
          {note && <p className="px-4 py-2 text-xs text-muted-foreground">{note}</p>}
        </ScrollArea>
      )}
    </TreeMenu>
  )
}

/** The row of a file or folder being made: its icon (a file's follows the extension typed) and the name field. Not a keyboard row. */
function DraftRow({ level, draft }: { level: number; draft: DraftEditing }) {
  const [typed, setTyped] = useState('')
  return (
    <div
      role="treeitem"
      aria-level={level}
      aria-disabled
      data-key={DRAFT_KEY}
      className="flex min-h-7 shrink-0 items-start gap-1.5 py-1 pr-2.5 text-2sm"
      style={{ paddingLeft: treeIndent(level) }}
    >
      <span className="flex h-5 shrink-0 items-center gap-1.5">
        <span className="size-3 shrink-0" />
        {draft.kind === 'folder' ? <TreeFolderIcon className={TREE_ICON} /> : <FileTypeIcon file={typed.split('/').at(-1) ?? ''} className={TREE_ICON} />}
      </span>
      <NameField key={draft.field.key} editing={draft.field} onChange={setTyped} />
    </div>
  )
}
