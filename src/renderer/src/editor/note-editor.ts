import { Extension, type ChainedCommands } from '@tiptap/react'
import { PluginKey } from '@tiptap/pm/state'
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
  TextIcon,
  TextQuoteIcon,
  type LucideIcon
} from 'lucide-react'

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
  { id: 'divider', title: 'Divider', description: 'Separate blocks visually', icon: MinusIcon, keywords: ['separator', 'hr', 'line'], shortcut: '---', run: (c) => c.setHorizontalRule() }
]

/** The blocks matching what was typed after "/": titles first, then other words. */
export function filterNoteBlocks(query: string): NoteBlock[] {
  const q = query.trim().toLowerCase()
  if (!q) return NOTE_BLOCKS
  const byTitle = NOTE_BLOCKS.filter((b) => b.title.toLowerCase().split(' ').some((word) => word.startsWith(q)) || b.title.toLowerCase().startsWith(q))
  const byKeyword = NOTE_BLOCKS.filter((b) => !byTitle.includes(b) && b.keywords.some((k) => k.startsWith(q)))
  return [...byTitle, ...byKeyword]
}

export type SlashMenuProps = SuggestionProps<NoteBlock, NoteBlock>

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
}

/** "/" opens the block menu, which the editor's React side renders from `onChange`. */
export const SlashCommand = Extension.create<SlashCommandOptions>({
  name: 'slashCommand',

  addOptions() {
    return { onChange: () => {}, onKeyDown: () => false }
  },

  addProseMirrorPlugins() {
    return [
      Suggestion<NoteBlock, NoteBlock>({
        editor: this.editor,
        pluginKey: new PluginKey('slashCommand'),
        char: '/',
        // Not in code, where "/" is just text, nor in a table cell: a markdown cell holds one
        // line of text, so a heading, list or table put there could not be saved in an artifact.
        allow: ({ state, range }) => {
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.spec.code) return false
          for (let depth = $from.depth; depth > 0; depth--) {
            const role = $from.node(depth).type.spec.tableRole
            if (role === 'cell' || role === 'header_cell') return false
          }
          return true
        },
        items: ({ query }) => filterNoteBlocks(query),
        command: ({ editor, range, props }) => props.run(editor.chain().focus().deleteRange(range)).run(),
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
