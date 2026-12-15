import type { ReactNode } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, TextAlignCenterIcon, TextAlignEndIcon, TextAlignStartIcon, Trash2Icon, type LucideIcon } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import {
  canRun,
  columnAlign,
  deleteColumn,
  deleteRow,
  hasHeaderRow,
  insertColumn,
  insertRow,
  moveColumn,
  moveRow,
  setColumnAlign,
  tableCommand,
  toggleHeaderRow,
  type ColumnAlign,
  type TableMode,
  type TableOp
} from './note-table'

/** A row's or a column's grip: which table, which index. */
export interface GripTarget {
  kind: 'row' | 'column'
  table: number
  index: number
}

const ALIGNS: [ColumnAlign, string, LucideIcon][] = [
  ['left', 'Left', TextAlignStartIcon],
  ['center', 'Center', TextAlignCenterIcon],
  ['right', 'Right', TextAlignEndIcon]
]

/** Runs a table action on the editor and gives the editor its focus back. */
export function runTableOp(editor: Editor, op: TableOp) {
  tableCommand(op)(editor.state, editor.view.dispatch)
  editor.view.focus()
}

/**
 * The menu of a row's or a column's grip (the grip is its trigger, `children`): insert, move, align (columns), the
 * header row (the first row, Notes only) and delete. What cannot apply is disabled.
 */
export function NoteTableMenu({
  editor,
  target,
  mode,
  open,
  onOpenChange,
  onClosed,
  children
}: {
  editor: Editor
  target: GripTarget
  mode: TableMode
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The menu finished closing: the owner gives the editor its focus back unless another menu opened meanwhile. */
  onClosed: () => void
  children: ReactNode
}) {
  const { table, index } = target
  const row = target.kind === 'row'
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      align: row ? null : columnAlign(e.state.doc, table, index),
      header: row && index === 0 && hasHeaderRow(e.state.doc, table),
      canBefore: canRun(e.state, row ? moveRow(table, index, index - 1) : moveColumn(table, index, index - 1)),
      canAfter: canRun(e.state, row ? moveRow(table, index, index + 1) : moveColumn(table, index, index + 1))
    })
  })
  const AlignIcon = (ALIGNS.find(([align]) => align === (state?.align ?? 'left')) ?? ALIGNS[0])[2]
  const ref = { table, row: row ? index : 0, col: row ? 0 : index }
  const act = (op: TableOp) => () => runTableOp(editor, op)

  const items: [string, LucideIcon, TableOp, boolean][] = row
    ? [
        ['Insert above', ArrowUpIcon, insertRow(ref, 'above'), true],
        ['Insert below', ArrowDownIcon, insertRow(ref, 'below'), true]
      ]
    : [
        ['Insert left', ArrowLeftIcon, insertColumn(ref, 'left'), true],
        ['Insert right', ArrowRightIcon, insertColumn(ref, 'right'), true]
      ]
  const moves: [string, LucideIcon, TableOp, boolean][] = row
    ? [
        ['Move up', ArrowUpIcon, moveRow(table, index, index - 1), !!state?.canBefore],
        ['Move down', ArrowDownIcon, moveRow(table, index, index + 1), !!state?.canAfter]
      ]
    : [
        ['Move left', ArrowLeftIcon, moveColumn(table, index, index - 1), !!state?.canBefore],
        ['Move right', ArrowRightIcon, moveColumn(table, index, index + 1), !!state?.canAfter]
      ]
  const item = ([label, Icon, op, enabled]: [string, LucideIcon, TableOp, boolean]) => (
    <DropdownMenuItem key={label} disabled={!enabled} onSelect={act(op)}>
      <Icon />
      {label}
    </DropdownMenuItem>
  )

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        side="bottom"
        align="start"
        collisionPadding={8}
        className="min-w-44"
        // The caret stays in the table: the editor takes the focus back, not the grip.
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          onClosed()
        }}
      >
        {items.map(item)}
        <DropdownMenuSeparator />
        {moves.map(item)}
        {row && index === 0 && mode === 'json' && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem checked={!!state?.header} onSelect={act(toggleHeaderRow(table))}>
              Header row
            </DropdownMenuCheckboxItem>
          </>
        )}
        {!row && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <AlignIcon />
                Align
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={state?.align ?? 'left'}>
                  {ALIGNS.map(([align, label, Icon]) => (
                    <DropdownMenuRadioItem
                      key={align}
                      value={align}
                      // Stays open: aligning is tried and seen in place.
                      onSelect={(e) => {
                        e.preventDefault()
                        tableCommand(setColumnAlign(table, index, align === 'left' ? null : align))(editor.state, editor.view.dispatch)
                      }}
                    >
                      <Icon />
                      {label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={act(row ? deleteRow(ref) : deleteColumn(ref))}>
          <Trash2Icon />
          {row ? 'Delete row' : 'Delete column'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
