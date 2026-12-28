import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FocusEvent } from 'react'
import { EditorContent, Extension, getHTMLFromFragment, posToDOMRect, useEditor, type Editor, type Extensions, type JSONContent } from '@tiptap/react'
import { DragHandle } from '@tiptap/extension-drag-handle-react'
import { Placeholder } from '@tiptap/extensions'
import type { Node as PmNode } from '@tiptap/pm/model'
import { PluginKey } from '@tiptap/pm/state'
import { offset } from '@floating-ui/dom'
import { GripVerticalIcon, PlusIcon } from 'lucide-react'
import { FindHighlights } from './find-editor'
import { createLatest, MentionCommand, MentionNode, type MentionMenuProps, type NoteMentions } from './mentions'
import { NoteBubbleMenu, type BubbleSlots } from './NoteBubbleMenu'
import { NoteMentionMenu } from './NoteMentionMenu'
import { NoteLinkCard } from './NoteLinkCard'
import { NoteLinks } from './note-links'
import { MediaPaste, pastingGate, settleMedia, type NoteMedia } from './media-paste'
import { NoteSlashMenu } from './NoteSlashMenu'
import { NoteTableControls } from './NoteTableControls'
import { isEmailMode, noteBlocks, type NoteMode } from './note-schema'
import { NoteSignatureButton } from './NoteSignatureMenu'
import type { NoteSignatures } from './signature-block'
import { PlainPaste } from './plain-paste'
import { answerFragment } from './ask/answer-html'
import { AskController, type AskDom, type NoteAsk } from './ask/ask-controller'
import { AskAgentButton, NoteAskLine, NoteAskPanel, NoteProposalBar } from './ask/NoteAskPanel'
import { isUserEdit, NoteProposals } from './ask/proposal'
import { ListTabKeys, MarkdownTableKeys, SlashCommand, createKeyRelay, type SlashMenuProps } from './note-editor'
import { collapseCellSelection, resetColumnWidthAtHandle } from './note-table'
import { cn } from '@/lib/utils'
import type { LinkAuthor } from '../../../features/links/renderer'

/**
 * Where the block handle sits: stable (the drag handle re-registers its plugin when it changes), further from a table
 * than from a line, clear of the table's row grips.
 */
function handlePosition() {
  let table = false
  return {
    position: { placement: 'left-start' as const, strategy: 'absolute' as const, middleware: [offset(() => (table ? 12 : 6))] },
    overTable: (yes: boolean) => {
      table = yes
    }
  }
}

/** What Ask agent needs of the page: the selection as HTML, an answer read by the schema. */
const ASK_DOM: AskDom = {
  html: (state, from, to) => getHTMLFromFragment(state.doc.slice(from, to).content, state.schema),
  parse: answerFragment
}

/** Each editor's Ask agent, for its owner (an app's `RichTextEditorHandle`: `propose`, `openAsk`). */
const askers = new WeakMap<Editor, AskController>()
export const askControls = (editor: Editor): AskController | undefined => askers.get(editor)

/** A focus leaving the bar for a menu it opened (Translate ▸) is still the bar's. */
const stillInBar = (e: FocusEvent) => {
  const next = e.relatedTarget as Element | null
  return !!next && (e.currentTarget.contains(next) || !!next.closest('[data-radix-popper-content-wrapper], [role="menu"]'))
}

/** What an empty block says: `empty`, when given, in an empty editor. */
const placeholderOf =
  (empty?: string) =>
  ({ node, editor }: { node: PmNode; editor: { isEmpty: boolean } }) => {
    if (node.type.name === 'heading') return `Heading ${node.attrs.level as number}`
    return editor.isEmpty ? (empty ?? 'Write anything, or press “/” for blocks…') : 'Press “/” for blocks'
  }

/**
 * A Notion-like block editor: markdown shortcuts as you type (#, -, [], >, ```, **bold**…),
 * "/" to pick a block, a toolbar over selected text, and a handle beside each block to drag it
 * or add one under it. The Notes tab feeds it JSON; artifact documents feed it markdown
 * (`contentType: 'markdown'`, read back with `openedMarkdown`, never `editor.getMarkdown()`, which rewrites the whole
 * file) and add their own plugins; an app's `RichTextEditor` (features/apps) feeds it HTML or markdown, `compact` (as
 * tall as its text).
 * Calls `onChange` after every edit the user makes; never for content set from outside.
 */
export function NoteEditor({
  content,
  contentType = 'json',
  extensions,
  imageSrc,
  editable = true,
  autofocus = 'end',
  placeholder,
  compact,
  className,
  onChange,
  mentions,
  blockHandle = true,
  onComment,
  onAddToChat,
  linkAuthor,
  claimsClick,
  onOpenFile,
  media,
  mode = 'notes',
  ask,
  proposals = !!ask,
  signatures,
  onReady
}: {
  content: JSONContent | string | undefined
  contentType?: 'json' | 'markdown' | 'html'
  /** Extra TipTap extensions (decoration plugins…), read once when the editor is created. */
  extensions?: Extensions
  /** Where a markdown image, video or sound loads from, by its `src` as written (relative paths need a base); "" refuses it. */
  imageSrc?: (src: string) => string
  /** False while someone else writes the file: the text can still be selected and commented. */
  editable?: boolean
  autofocus?: boolean | 'start' | 'end'
  /** What an empty editor says. */
  placeholder?: string
  /** As tall as its text, for a field among others (the Notes tab's leaves room below the last line). */
  compact?: boolean
  className?: string
  /** "@" opens a menu of who `search` finds; outside markdown a mention is one piece (`selector`). Read once: given or not. */
  mentions?: NoteMentions
  /** The handle beside the hovered block (drag it, + adds one below); false for a box too small for it. */
  blockHandle?: boolean
  onChange: (editor: Editor) => void
  /** Adds a Comment action to the selection toolbar (and ⌘⌥C inside the editor). */
  onComment?: (editor: Editor) => void
  /** Adds "Add to chat" to the selection toolbar. */
  onAddToChat?: (editor: Editor) => void
  /**
   * Who writes the links here: web links then look and open as the chat's (the agent's links never have their site
   * contacted for an icon). Absent: plain links, opened with Ctrl/⌘-click.
   */
  linkAuthor?: LinkAuthor
  /** With `linkAuthor`: a plain click on a link the owner keeps for itself. */
  claimsClick?: (target: Element) => boolean
  /** With `linkAuthor`: opens a link to a file, which then looks like one (read once when the editor is created). */
  onOpenFile?: (href: string) => void
  /** With `imageSrc`: takes the pictures, videos and sounds pasted and dropped, and saves those of the web. */
  media?: NoteMedia
  /**
   * `mail`: what an email holds (no code, code block, table or to-do; text size and colour; ⇧⌘V pastes plain text), its
   * selection's bar under the text, its signature one block (`signatures`). `signature`: an email signature, with the
   * tables and styles one carries (signature-schema.ts). Read once.
   */
  mode?: NoteMode
  /** `mail`: the signatures the selected signature block's menu offers (signature-block.ts). */
  signatures?: NoteSignatures
  /** The agent writes in the editor: Ask agent ✦ on a selection, ⌘J at the caret (`askControls(editor).open()`). Read once: given or not. */
  ask?: NoteAsk
  /** Changes can be proposed (`askControls(editor).propose`), shown as a diff to accept or discard. With `ask`, always. */
  proposals?: boolean
  /** The editor instance, for the owner to set content and decorations on it. */
  onReady?: (editor: Editor) => void
}) {
  const mail = isEmailMode(mode)
  // An app's HTML keeps what a note's JSON does (a table's header row, its widths).
  const tableMode = contentType === 'markdown' ? 'markdown' : 'json'
  const [slash, setSlash] = useState<SlashMenuProps | null>(null)
  const [slashKeys] = useState(createKeyRelay)
  const [mention, setMention] = useState<MentionMenuProps | null>(null)
  const [mentionKeys] = useState(createKeyRelay)
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const hovered = useRef<{ node: PmNode | null; pos: number }>({ node: null, pos: -1 })
  const [handle] = useState(handlePosition)
  // A table grip's menu or drag is on: the selection toolbar stays hidden.
  const tableBusy = useRef(false)
  // The callbacks the editor's extensions see; kept current without re-creating the editor.
  const callbacks = useRef({ onChange, onComment, onReady })
  // The mentions' search and insert as last given, read by the "@" extension at each use.
  const [latestMentions] = useState(() => createLatest(mentions))
  const [latestMedia] = useState(() => createLatest(media))
  const [latestAsk] = useState(() => createLatest(ask))
  const [asker] = useState(() => createLatest<AskController | null>(null))
  const [bubbleKey] = useState(() => new PluginKey('noteBubbleMenu'))
  // The pictures of a paste being copied show "Adding…" (`pastingGate`), read once as `imageSrc` is.
  const [pasting] = useState(() => new Set<string>())
  const [gate] = useState(() => imageSrc && pastingGate(pasting, imageSrc))
  useEffect(() => {
    callbacks.current = { onChange, onComment, onReady }
    latestMentions.set(mentions)
    latestMedia.set(media)
    latestAsk.set(ask)
  })

  const made = useEditor(
    {
      extensions: [
        ...noteBlocks(contentType, gate, mode),
        Placeholder.configure({ placeholder: placeholderOf(placeholder), includeChildren: true }),
        SlashCommand.configure({ onChange: setSlash, onKeyDown: slashKeys.handle, mode: tableMode, noteMode: mode }),
        FindHighlights,
        ListTabKeys,
        ...(gate ? [MediaPaste.configure({ media: latestMedia.get, resolveSrc: gate, pasting })] : []),
        ...(linkAuthor ? [NoteLinks.configure({ author: linkAuthor, files: !!onOpenFile })] : []),
        ...(contentType === 'markdown' ? [MarkdownTableKeys] : []),
        ...(mail ? [PlainPaste] : []),
        ...(proposals ? [NoteProposals.configure({ onKey: (key) => (asker.get()?.answer(key === 'accept' ? 'accepted' : 'discarded'), !!asker.get()) })] : []),
        ...(mentions
          ? [
              MentionCommand.configure({ mentions: latestMentions.get, onChange: setMention, onKeyDown: mentionKeys.handle }),
              // Markdown has no element to keep: there a mention is the HTML `insert` gives, read as the editor reads it.
              ...(contentType !== 'markdown' && mentions.selector ? [MentionNode.configure({ selector: mentions.selector })] : [])
            ]
          : []),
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
        // A gutter left of the text as wide as the block handle (pulled back so the text stays put): the handle lies
        // over the editor, which hides it once the pointer leaves the editor on its way to it.
        attributes: {
          class: cn('note-prose outline-none', mode === 'signature' && 'note-signature', blockHandle && '-ml-14 pl-14', compact ? 'note-compact' : 'min-h-full pb-40'),
          spellcheck: 'true'
        },
        // A double-click on a column's border forgets its width.
        handleDOMEvents: {
          mousedown: (view, event) => collapseCellSelection(view, event),
          dblclick: (view) => resetColumnWidthAtHandle(view)
        },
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
      // An edit is a transaction that changed the document. TipTap also says "update" when only a plugin's appended
      // transaction did (a trailing paragraph after a list, a table made whole), on a transaction that changed nothing:
      // the text as loaded, tidied, which an owner saving on change would write back unasked.
      // A proposal's own steps (shown, discarded) are not the user's either: Accept is.
      onUpdate: ({ editor: e, transaction }) => {
        if (isUserEdit(transaction)) callbacks.current.onChange(e)
      }
    },
    // Created once: later prop changes reach it through the refs and the effects below.
    []
  )
  // Hidden by an <Activity>, TipTap destroys its editor and then says it has none (null). Shown again, one render sees
  // that null before its effect makes the next editor: that render keeps the destroyed one, which every effect and menu
  // here skips (`isDestroyed`), rather than handing null to what keys on the editor (`askers`, a WeakMap).
  const [kept, keep] = useState(made)
  if (made && made !== kept) keep(made)
  const editor = (made ?? kept)!

  // Hidden by an <Activity> (an app's page kept while another shows), the effects stop and TipTap destroys the editor;
  // shown again, they run once more with that one before the next render brings a new one. Every effect on `editor`
  // here and in the menus skips a destroyed one.
  useEffect(() => {
    if (editor.isDestroyed) return
    if (editor.isEditable !== editable) editor.setEditable(editable, false)
    if (editable) settleMedia(editor.view)
  }, [editor, editable])

  // Ask agent: one per editor instance (an <Activity> shown again brings a new one).
  const askController = useMemo(() => {
    if (!proposals) return null
    const made = new AskController(
      {
        get state() {
          return editor.state
        },
        get schema() {
          return editor.schema
        },
        get isEditable() {
          return editor.isEditable
        },
        get isDestroyed() {
          return editor.isDestroyed
        },
        dispatch: (tr) => editor.view.dispatch(tr),
        focus: () => void (!editor.isDestroyed && editor.commands.focus())
      },
      latestAsk.get,
      ASK_DOM
    )
    askers.set(editor, made)
    return made
  }, [editor, proposals, latestAsk])
  useEffect(() => {
    asker.set(askController)
    if (!askController || editor.isDestroyed) return
    const map = ({ transaction }: { transaction: Parameters<AskController['mapThrough']>[0] }) => askController.mapThrough(transaction)
    // Back in the text: the field or the caret's line closes (what is written or proposed stays).
    const back = () => {
      const kind = askController.phase().kind
      if (kind === 'open' || kind === 'line') askController.close()
    }
    editor.on('transaction', map)
    editor.on('focus', back)
    return () => {
      editor.off('transaction', map)
      editor.off('focus', back)
      askController.dispose()
      if (asker.get() === askController) asker.set(null)
    }
  }, [editor, askController, asker])
  const idle = useCallback(() => () => {}, [])
  const phase = useSyncExternalStore(askController?.subscribe ?? idle, askController?.phase ?? (() => IDLE))
  // The bar follows Ask agent: shown where the text asked about is, hidden once it is done.
  useEffect(() => {
    if (editor.isDestroyed || !bubbleKey.get(editor.state)) return
    editor.view.dispatch(editor.state.tr.setMeta(bubbleKey, phase.kind === 'idle' ? 'hide' : 'show').setMeta('addToHistory', false))
  }, [editor, bubbleKey, phase])

  useEffect(() => {
    if (!editor.isDestroyed) callbacks.current.onReady?.(editor)
  }, [editor])

  const onTableBusy = useCallback(
    (busy: boolean) => {
      if (tableBusy.current === busy || editor.isDestroyed) return
      tableBusy.current = busy
      // An empty step, so the selection toolbar asks again whether to show.
      editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false))
    },
    [editor]
  )
  const isTableBusy = useCallback(() => tableBusy.current, [])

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
      {editable && blockHandle && (
        <DragHandle
          editor={editor}
          computePositionConfig={handle.position}
          onNodeChange={({ node, pos }) => {
            hovered.current = { node, pos }
            handle.overTable(node?.type.name === 'table')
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
      {/* The table controls draw over the text, beside TipTap's own element (which it empties when it unmounts). */}
      <div ref={setFrame} className={cn('relative', !compact && 'min-h-full', className)}>
        <EditorContent editor={editor} className={cn(!compact && 'min-h-full')} />
        {/* A signature's tables are its layout, edited in their cells: no grips. */}
        {editable && frame && mode !== 'signature' && <NoteTableControls editor={editor} container={frame} mode={tableMode} onBusy={onTableBusy} />}
      </div>
      {mode === 'mail' && editable && <NoteSignatureButton editor={editor} signatures={signatures} />}
      <NoteBubbleMenu
        editor={editor}
        files={!!onOpenFile}
        hidden={isTableBusy}
        onComment={onComment ? () => callbacks.current.onComment?.(editor) : undefined}
        onAddToChat={onAddToChat && (() => onAddToChat(editor))}
        mode={mode}
        slots={askSlots(askController, phase, ask, editor, bubbleKey)}
      />
      {linkAuthor && <NoteLinkCard editor={editor} editable={editable} claimsClick={claimsClick} onOpenFile={onOpenFile} imageSrc={imageSrc} onSaveMedia={media?.onSave} />}
      {slash && editable && <NoteSlashMenu menu={slash} keys={slashKeys} />}
      {mention && editable && <NoteMentionMenu menu={mention} keys={mentionKeys} />}
    </>
  )
}

const IDLE = { kind: 'idle' } as const

/** Ask agent in the selection's bar: its button, its panel, the caret's line and the proposal's bar. */
function askSlots(asker: AskController | null, phase: ReturnType<AskController['phase']>, ask: NoteAsk | undefined, editor: Editor, pluginKey: PluginKey): BubbleSlots {
  if (!asker) return { pluginKey }
  const leave = (e: FocusEvent) => {
    if (stillInBar(e) || e.relatedTarget === editor.view.dom) return
    if (phase.kind === 'open' || phase.kind === 'line') asker.close()
  }
  const target = 'target' in phase ? phase.target : null
  const caret = !!target && target.from === target.to
  return {
    pluginKey,
    pinned: () => asker.active,
    anchor: () => {
      const now = asker.phase()
      if (!('target' in now) || editor.isDestroyed) return null
      const size = editor.state.doc.content.size
      const rect = posToDOMRect(editor.view, Math.min(now.target.from, size), Math.min(now.target.to, size))
      return { getBoundingClientRect: () => rect, getClientRects: () => [rect] }
    },
    after: ask && <AskAgentButton ask={asker} pressed={phase.kind !== 'idle'} />,
    below:
      ask && !caret && (phase.kind === 'open' || phase.kind === 'writing' || phase.kind === 'failed') ? (
        <div onBlur={leave}>
          <NoteAskPanel ask={asker} phase={phase} presets={ask.presets} />
        </div>
      ) : undefined,
    takeover:
      phase.kind === 'proposed' ? (
        <NoteProposalBar ask={asker} phase={phase} />
      ) : caret && (phase.kind === 'line' || phase.kind === 'writing' || phase.kind === 'failed') ? (
        <div onBlur={leave}>
          <NoteAskLine ask={asker} phase={phase} />
        </div>
      ) : undefined
  }
}
