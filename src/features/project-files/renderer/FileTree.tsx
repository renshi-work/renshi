import type { ReactNode } from 'react'
import type { ChatId } from '../../../shared/core/ids'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { RowTooltip, TREE_ICON, TreeFolderIcon, TreeMenu, TreeRow, useTreeKeys } from '@/workspace/list-tab'
import { PROJECT_FILE_DRAG_TYPE } from './drag'
import { FileMarkView } from './FileMark'
import { fileFacts, fileMark, folderMarks, type FileStates } from './file-marks'
import { FileMenu } from './FileMenu'
import type { FileRow } from './file-rows'

/**
 * The rows of the Files list, its tree or what its search found: a file's one mark (`fileMark`), the rest in the row's
 * tooltip, and the right-click menu. A folder folds when pressed (it has no page); a deleted file keeps its row and
 * opens nothing. Every row drags to the composer, as a reference. The keys are every tree's (`useTreeKeys`).
 */
export function FileTree({
  label,
  rows,
  states,
  selected,
  nameOf,
  note,
  onSelect,
  onFold,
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
  onSelect: (path: string) => void
  onFold: (path: string, open: boolean) => void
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
  const keys = useTreeKeys({ rows, activeKey: selected, onFold, onActivate: activate })

  return (
    <ScrollArea className="min-h-0 flex-1">
      <TreeMenu
        menuOf={(key) => {
          const row = rows.find((r) => r.key === key)
          return row && <FileMenu row={row} changed={!row.entry.dir && states.changes.has(row.entry.path)} {...menu} />
        }}
      >
        {(openKey) => (
          // ScrollArea lays its content out as a table; with no intrinsic width the tree takes the rail's, so names truncate.
          <div role="tree" aria-label={label} className="flex flex-col py-1 contain-inline-size" onKeyDown={keys.onKeyDown}>
            {rows.map((row) => {
              const { path, dir, ignored } = row.entry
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
                    name={nameOf?.(row) ?? row.name}
                    marks={dir ? !row.expanded && <FileMarkView mark={folders.get(path)} /> : <FileMarkView mark={fileMark(path, states)} />}
                    drag={row.deleted ? null : { type: PROJECT_FILE_DRAG_TYPE, data: path }}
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
        )}
      </TreeMenu>
      {note && <p className="px-4 py-2 text-xs text-muted-foreground">{note}</p>}
    </ScrollArea>
  )
}
