import { Extension, type ChainedCommands, type Editor, type Range } from '@tiptap/react'
import type { NodeType } from '@tiptap/pm/model'
import { sinkListItem } from '@tiptap/pm/schema-list'
import { PluginKey, type Command, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Mapping } from '@tiptap/pm/transform'
import { Suggestion, type SuggestionProps } from '@tiptap/suggestion'
import {
  CodeIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  ListChecksIcon,
  ListIcon,
  ListOrderedIcon,
  MinusIcon,
  TableIcon,
  TextIcon,
  TextQuoteIcon,
  type LucideIcon
} from 'lucide-react'
import { isEmailMode, type NoteMode } from './note-schema'
import { cellAt, cellBelow, filterTableActions, tableActions, tableCommand, type TableMode, type TableOp } from './note-table'

/** A kind of block the "/" menu (and the drag handle's +) can insert or turn the current block into. */
export interface NoteBlock {
  id: string
  title: string
  description: string
  icon: LucideIcon
  /** Other words it is found by. */
  keywords: string[]
  /** Markdown-style shortcut typed at the start of a line, shown in the menu. */
  shortcut?: string
  run: (chain: ChainedCommands) => ChainedCommands
}

export const NOTE_BLOCKS: NoteBlock[] = [
  { id: 'text', title: 'Text', description: 'Plain paragraph', icon: TextIcon, keywords: ['paragraph', 'p'], run: (c) => c.setParagraph() },
  {
    id: 'h1',
    title: 'Heading 1',
    description: 'Big section heading',
    icon: Heading1Icon,
    keywords: ['title', 'h1'],
    shortcut: '#',
    run: (c) => c.setHeading({ level: 1 })
  },
  {
    id: 'h2',
    title: 'Heading 2',
    description: 'Medium section heading',
    icon: Heading2Icon,
    keywords: ['subtitle', 'h2'],
    shortcut: '##',
    run: (c) => c.setHeading({ level: 2 })
  },
  {
    id: 'h3',
    title: 'Heading 3',
    description: 'Small section heading',
    icon: Heading3Icon,
    keywords: ['h3'],
    shortcut: '###',
    run: (c) => c.setHeading({ level: 3 })
  },
  {
    id: 'todo',
    title: 'To-do list',
    description: 'Track tasks with checkboxes',
    icon: ListChecksIcon,
    keywords: ['task', 'checkbox', 'check'],
    shortcut: '[]',
    run: (c) => c.toggleTaskList()
  },
  {
    id: 'bullet',
    title: 'Bulleted list',
    description: 'A simple bulleted list',
    icon: ListIcon,
    keywords: ['unordered', 'ul'],
    shortcut: '-',
    run: (c) => c.toggleBulletList()
  },
  {
    id: 'numbered',
    title: 'Numbered list',
    description: 'A list with numbering',
    icon: ListOrderedIcon,
    keywords: ['ordered', 'ol'],
    shortcut: '1.',
    run: (c) => c.toggleOrderedList()
  },
  { id: 'quote', title: 'Quote', description: 'Capture a quote', icon: TextQuoteIcon, keywords: ['blockquote', 'citation'], shortcut: '>', run: (c) => c.toggleBlockquote() },
  { id: 'code', title: 'Code', description: 'A block of code', icon: CodeIcon, keywords: ['snippet', 'pre'], shortcut: '```', run: (c) => c.toggleCodeBlock() },
  {
    id: 'table',
    title: 'Table',
    description: 'Rows and columns',
    icon: TableIcon,
    keywords: ['grid', 'rows', 'columns'],
    run: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })
  },
  { id: 'divider', title: 'Divider', description: 'Separate blocks visually', icon: MinusIcon, keywords: ['separator', 'hr', 'line'], shortcut: '---', run: (c) => c.setHorizontalRule() }
]

/** What an email cannot hold (`mode: 'mail'`): its "/" menu leaves them out, as its schema does. */
const NOT_IN_MAIL = new Set(['todo', 'code', 'table'])

/** The blocks matching what was typed after "/": titles first, then other words. */
export function filterNoteBlocks(query: string, mode: NoteMode = 'notes'): NoteBlock[] {
  const blocks = isEmailMode(mode) ? NOTE_BLOCKS.filter((b) => !NOT_IN_MAIL.has(b.id)) : NOTE_BLOCKS
  const q = query.trim().toLowerCase()
  if (!q) return blocks
  const byTitle = blocks.filter((b) => b.title.toLowerCase().split(' ').some((word) => word.startsWith(q)) || b.title.toLowerCase().startsWith(q))
  const byKeyword = blocks.filter((b) => !byTitle.includes(b) && b.keywords.some((k) => k.startsWith(q)))
  return [...byTitle, ...byKeyword]
}

/** A line of the "/" menu: a block, or in a table cell one of the table's actions. */
export interface SlashItem {
  id: string
  title: string
  description?: string
  icon: LucideIcon
  shortcut?: string
  destructive?: boolean
  /** Replaces the typed "/query" (`range`) with the item's change, in one step of undo. */
  run: (editor: Editor, range: Range) => void
}

/**
 * The typed "/query" (`range`) removed and a table action applied, in one transaction (one step of undo); null when
 * the action no longer applies.
 */
export function slashTableTr(state: EditorState, range: Range, op: TableOp): Transaction | null {
  const tr = state.tr.delete(range.from, range.to)
  return op(tr) ? tr.scrollIntoView() : null
}

/** What "/" offers where the caret is: the table's actions in a cell, the blocks elsewhere. */
export function slashItems(state: EditorState, query: string, mode: TableMode, noteMode: NoteMode = 'notes'): SlashItem[] {
  if (cellAt(state)) {
    return filterTableActions(tableActions(state, mode), query).map((a) => ({
      id: a.id,
      title: a.title,
      icon: a.icon,
      destructive: a.destructive,
      run: (e, range) => {
        const tr = slashTableTr(e.state, range, a.op)
        if (tr) e.view.dispatch(tr)
        e.view.focus()
      }
    }))
  }
  return filterNoteBlocks(query, noteMode).map((b) => ({ ...b, run: (e, range) => b.run(e.chain().focus().deleteRange(range)).run() }))
}

export type SlashMenuProps = SuggestionProps<SlashItem, SlashItem>

/** Hands the editor's key presses to whichever menu is open (the "/" menu sets its handler while shown). */
export interface KeyRelay {
  set: (handler: ((event: KeyboardEvent) => boolean) | null) => void
  handle: (event: KeyboardEvent) => boolean
}

export function createKeyRelay(): KeyRelay {
  let current: ((event: KeyboardEvent) => boolean) | null = null
  return {
    set: (handler) => {
      current = handler
    },
    handle: (event) => current?.(event) ?? false
  }
}

export interface SlashCommandOptions {
  /** The menu opened, its query changed (props) or it closed (null). */
  onChange: (props: SlashMenuProps | null) => void
  /** Arrow keys and Enter while the menu is open; true when handled. */
  onKeyDown: (event: KeyboardEvent) => boolean
  /** The editor's content type: a markdown table offers only what the file can keep. */
  mode: TableMode
  /** A mail editor's menu has no code, table or to-do. */
  noteMode: NoteMode
}

export const slashCommandKey = new PluginKey('slashCommand')

/** "/" opens the block menu (the table's actions in a cell), which the editor's React side renders from `onChange`. */
export const SlashCommand = Extension.create<SlashCommandOptions>({
  name: 'slashCommand',

  addOptions() {
    return { onChange: () => {}, onKeyDown: () => false, mode: 'json', noteMode: 'notes' }
  },

  addProseMirrorPlugins() {
    return [
      Suggestion<SlashItem, SlashItem>({
        editor: this.editor,
        pluginKey: slashCommandKey,
        char: '/',
        // Not in code, where "/" is just text. In a table cell it lists the table's actions, never blocks: a markdown
        // cell holds one line of text, so a heading, list or table put there could not be saved in an artifact.
        allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
        items: ({ editor, query }) => slashItems(editor.state, query, this.options.mode, this.options.noteMode),
        command: ({ editor, range, props }) => props.run(editor, range),
        floatingUi: { strategy: 'fixed' },
        render: () => ({
          onStart: (props) => this.options.onChange(props),
          onUpdate: (props) => this.options.onChange(props),
          onExit: () => this.options.onChange(null),
          onKeyDown: ({ event }) => this.options.onKeyDown(event)
        })
      })
    ]
  }
})

/**
 * Enter in a markdown cell: the cell below (a new row from the last one), unless the "/" menu is open with something
 * to pick. With nothing matching, the menu does not take the key, and splitting the cell would make a line a markdown
 * cell cannot hold.
 */
export const enterInMarkdownCell: Command = (state, dispatch) => {
  const slash = slashCommandKey.getState(state) as { active?: boolean; query?: string | null } | undefined
  if (slash?.active && slashItems(state, slash.query ?? '', 'markdown').length) return false
  const ref = cellAt(state)
  return !!ref && tableCommand(cellBelow(ref))(state, dispatch)
}

/**
 * Markdown mode: a cell holds one line, so Enter (and Shift+Enter) goes to the cell below, adding a row from the last
 * one, as Tab does at the end of the table. Not while the "/" menu is open, which takes Enter.
 */
export const MarkdownTableKeys = Extension.create({
  name: 'markdownTableKeys',
  priority: 1000,

  addKeyboardShortcuts() {
    const below = () => enterInMarkdownCell(this.editor.state, this.editor.view.dispatch)
    return { Enter: below, 'Shift-Enter': below }
  }
})

/** The kind of list item (bullet or numbered, to-do) the caret is in, the nearest one; null outside a list. */
function listItemAt(state: EditorState): NodeType | null {
  const { $from } = state.selection
  for (let depth = $from.depth; depth > 0; depth--) {
    const type = $from.node(depth).type
    if (type.name === 'listItem' || type.name === 'taskItem') return type
  }
  return null
}

/**
 * Tab in a list item the list's own Tab could not nest: the first item of a list or sub-list, which has no item above
 * to go under. It goes under a new empty item put in its place, in one step of undo. True in any list item, changed or
 * not, so that Tab never takes the caret out of the document; false elsewhere (a paragraph, a table cell).
 */
export const indentListItem: Command = (state, dispatch) => {
  const type = listItemAt(state)
  if (!type) return false
  const { $from, $to } = state.selection
  const range = $from.blockRange($to, (node) => node.firstChild?.type === type)
  if (range?.startIndex !== 0) return true
  const parent = type.createAndFill()
  if (!parent) return true
  const tr = state.tr.insert(range.start, parent)
  let sunk: Transaction | null = null
  if (!sinkListItem(type)(state.apply(tr), (t) => (sunk = t)) || !sunk) return true
  const { steps, selection } = sunk as Transaction
  for (const step of steps) tr.step(step)
  dispatch?.(tr.setSelection(selection.map(tr.doc, new Mapping())).scrollIntoView())
  return true
}

/** Shift+Tab in a list item the list's own could not lift: nothing changes and the caret stays in the document. */
export const keepInListItem: Command = (state) => !!listItemAt(state)

/**
 * Tab and Shift+Tab in a list, after the lists' own (priority 100, as the "/" and "@" menus, which take Tab first):
 * Tab nests a list's first item too, and neither key ever moves the focus out of the document from a list item.
 */
export const ListTabKeys = Extension.create({
  name: 'listTabKeys',
  priority: 99,

  addKeyboardShortcuts() {
    return {
      Tab: () => indentListItem(this.editor.state, this.editor.view.dispatch),
      'Shift-Tab': () => keepInListItem(this.editor.state)
    }
  }
})
