import { useEffect, useRef, useState } from 'react'
import { EditorContent, Extension, useEditor, type Editor, type Extensions, type JSONContent } from '@tiptap/react'
import { DragHandle } from '@tiptap/extension-drag-handle-react'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import { Markdown } from '@tiptap/markdown'
import type { Node as PmNode } from '@tiptap/pm/model'
import { StarterKit } from '@tiptap/starter-kit'
import { offset } from '@floating-ui/dom'
import { GripVerticalIcon, PlusIcon } from 'lucide-react'
import { FindHighlights } from './find-editor'
import { MarkdownImage, MarkdownParagraph } from './markdown-image'
import { MarkdownLink } from './markdown-link'
import { NoteBubbleMenu } from './NoteBubbleMenu'
import { NoteLinkCard } from './NoteLinkCard'
import { NoteLinks } from './note-links'
import { NoteSlashMenu } from './NoteSlashMenu'
import { SlashCommand, createKeyRelay, type SlashMenuProps } from './note-editor'
import { cn } from '@/lib/utils'
import type { LinkAuthor } from '../../../features/links/renderer'

// Stable: the drag handle re-registers its plugin when this changes.
const HANDLE_POSITION = { placement: 'left-start' as const, strategy: 'absolute' as const, middleware: [offset(6)] }

const placeholder = ({ node, editor }: { node: PmNode; editor: { isEmpty: boolean } }) => {
  if (node.type.name === 'heading') return `Heading ${node.attrs.level as number}`
  return editor.isEmpty ? 'Write anything, or press “/” for blocks…' : 'Press “/” for blocks'
}

/**
 * A Notion-like block editor: markdown shortcuts as you type (#, -, [], >, ```, **bold**…),
 * "/" to pick a block, a toolbar over selected text, and a handle beside each block to drag it
 * or add one under it. The Notes tab feeds it JSON; artifact documents feed it markdown
 * (`contentType: 'markdown'`, read back with `editor.getMarkdown()`) and add their own plugins.
 * Calls `onChange` after every edit the user makes; never for content set from outside.
 */
export function NoteEditor({
  content,
  contentType = 'json',
  extensions,
  imageSrc,
  editable = true,
  autofocus = 'end',
  className,
  onChange,
  onComment,
  linkAuthor,
  claimsClick,
  onOpenInApp,
  onReady
}: {
  content: JSONContent | string | undefined
  contentType?: 'json' | 'markdown'
  /** Extra TipTap extensions (decoration plugins…), read once when the editor is created. */
  extensions?: Extensions
  /** Where a markdown image, video or sound loads from, by its `src` as written (relative paths need a base); "" refuses it. */
  imageSrc?: (src: string) => string
  /** False while someone else writes the file: the text can still be selected and commented. */
  editable?: boolean
  autofocus?: boolean | 'start' | 'end'
  className?: string
  onChange: (editor: Editor) => void
  /** Adds a Comment action to the selection toolbar (and ⌘⌥C inside the editor). */
  onComment?: (editor: Editor) => void
  /**
   * Who writes the links here: web links then look and open as the chat's (the agent's links never have their site
   * contacted for an icon). Absent: plain links, opened with Ctrl/⌘-click.
   */
  linkAuthor?: LinkAuthor
  /** With `linkAuthor`: a plain click on a link the owner keeps for itself. */
  claimsClick?: (target: Element) => boolean
  /** With `linkAuthor`: opens a link in Renshi's browser. */
  onOpenInApp?: (href: string) => void
  /** The editor instance, for the owner to set content and decorations on it. */
  onReady?: (editor: Editor) => void
}) {
  const [slash, setSlash] = useState<SlashMenuProps | null>(null)
  const [slashKeys] = useState(createKeyRelay)
  const hovered = useRef<{ node: PmNode | null; pos: number }>({ node: null, pos: -1 })
  // The callbacks the editor's extensions see; kept current without re-creating the editor.
  const callbacks = useRef({ onChange, onComment, onReady })
  useEffect(() => {
    callbacks.current = { onChange, onComment, onReady }
  })

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          paragraph: false,
          heading: { levels: [1, 2, 3] },
          link: false,
          dropcursor: { width: 2, class: 'note-dropcursor' }
        }),
        MarkdownLink.configure({ openOnClick: false, autolink: true, defaultProtocol: 'https' }),
        MarkdownParagraph,
        TaskList,
        TaskItem.configure({ nested: true }),
        Table,
        TableRow,
        TableHeader,
        TableCell,
        Placeholder.configure({ placeholder, includeChildren: true }),
        SlashCommand.configure({ onChange: setSlash, onKeyDown: slashKeys.handle }),
        FindHighlights,
        ...(linkAuthor ? [NoteLinks.configure({ author: linkAuthor })] : []),
        ...(contentType === 'markdown' ? [Markdown.configure({ markedOptions: { gfm: true } }), MarkdownImage.configure({ resolveSrc: imageSrc })] : []),
        ...(onComment
          ? [
              Extension.create({
                name: 'commentSelection',
                addKeyboardShortcuts() {
                  return {
                    'Mod-Alt-c': () => {
                      if (this.editor.state.selection.empty) return false
                      callbacks.current.onComment?.(this.editor)
                      return true
                    }
                  }
                }
              })
            ]
          : []),
        ...(extensions ?? [])
      ],
      content,
      contentType,
      editable,
      autofocus,
      editorProps: {
        attributes: { class: 'note-prose min-h-full pb-40 outline-none', spellcheck: 'true' },
        // Without `linkAuthor`, links open with ⌘-click (the app window sends http(s) to the default browser); a plain click edits.
        handleClick: (_view, _pos, event) => {
          const link = (event.target as HTMLElement).closest('a')
          // An image inside a web link opens it (NoteLinkCard) rather than being selected.
          if (linkAuthor && link?.querySelector('.note-link') && (event.target as HTMLElement).closest('.note-media')) return true
          if (!link?.href || !(event.metaKey || event.ctrlKey)) return false
          // NoteLinkCard opens it; ProseMirror would select the block on a ⌘-click.
          if (linkAuthor) return true
          window.open(link.href, '_blank')
          return true
        }
      },
      onUpdate: ({ editor: e }) => callbacks.current.onChange(e)
    },
    // Created once: later prop changes reach it through the refs and the effects below.
    []
  )

  useEffect(() => {
    if (editor.isEditable !== editable) editor.setEditable(editable, false)
  }, [editor, editable])

  useEffect(() => {
    callbacks.current.onReady?.(editor)
  }, [editor])

  /** Under the hovered block (or in it, when it is an empty line): a new line with the "/" menu open. */
  const addBlock = () => {
    const { node, pos } = hovered.current
    if (!node || pos < 0) return
    if (node.type.name === 'paragraph' && node.content.size === 0) {
      editor.chain().focus(pos + 1).insertContent('/').run()
      return
    }
    const after = pos + node.nodeSize
    editor
      .chain()
      .insertContentAt(after, { type: 'paragraph' })
      .focus(after + 1)
      .insertContent('/')
      .run()
  }

  return (
    <>
      {editable && (
        <DragHandle
          editor={editor}
          computePositionConfig={HANDLE_POSITION}
          onNodeChange={({ node, pos }) => {
            hovered.current = { node, pos }
          }}
          className="note-drag-handle"
        >
          <div className="flex items-center text-muted-foreground">
            <button
              type="button"
              onClick={addBlock}
              aria-label="Add a block below"
              title="Add a block below"
              className="flex size-6 items-center justify-center rounded-md hover:bg-accent hover:text-accent-foreground"
            >
              <PlusIcon className="size-4" />
            </button>
            <div
              role="button"
              tabIndex={-1}
              aria-label="Drag to move, click to select"
              title="Drag to move, click to select"
              onClick={() => {
                const { pos } = hovered.current
                if (pos >= 0) editor.chain().setNodeSelection(pos).focus().run()
              }}
              className="flex h-6 w-5 cursor-grab items-center justify-center rounded-md hover:bg-accent hover:text-accent-foreground active:cursor-grabbing"
            >
              <GripVerticalIcon className="size-4" />
            </div>
          </div>
        </DragHandle>
      )}
      <EditorContent editor={editor} className={cn('relative min-h-full', className)} />
      <NoteBubbleMenu editor={editor} onComment={onComment ? () => callbacks.current.onComment?.(editor) : undefined} />
      {linkAuthor && onOpenInApp && <NoteLinkCard editor={editor} editable={editable} claimsClick={claimsClick} onOpenInApp={onOpenInApp} />}
      {slash && editable && <NoteSlashMenu menu={slash} keys={slashKeys} />}
    </>
  )
}
