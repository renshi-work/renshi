import { useEffect, useState, type ReactNode } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import { NodeSelection, type PluginKey } from '@tiptap/pm/state'
import { BoldIcon, CodeIcon, ItalicIcon, LinkIcon, StrikethroughIcon, UnderlineIcon, type LucideIcon } from 'lucide-react'
import { Kbd } from '@renshi/design/components/kbd'
import { Separator } from '@renshi/design/components/separator'
import { Toggle } from '@renshi/design/components/toggle'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { SelectionActions } from '@/components/SelectionActions'
import { shortcutLabel } from '@/lib/shortcuts'
import { linkAddress } from './link-address'
import { LinkField } from './LinkField'
import { isEmailMode, type NoteMode } from './note-schema'

// ⌘B toggles the sidebar (a menu accelerator wins over the editor): bold is **text** or this button. A mail editor in an
// app's page claims ⌘B while focused (`editorKeys`), so there it is bold's.
const MARKS: { mark: string; label: string; keys?: string; icon: LucideIcon; toggle: (editor: Editor) => void }[] = [
  { mark: 'bold', label: 'Bold', icon: BoldIcon, toggle: (e) => e.chain().focus().toggleBold().run() },
  { mark: 'italic', label: 'Italic', keys: 'mod+i', icon: ItalicIcon, toggle: (e) => e.chain().focus().toggleItalic().run() },
  { mark: 'underline', label: 'Underline', keys: 'mod+u', icon: UnderlineIcon, toggle: (e) => e.chain().focus().toggleUnderline().run() },
  { mark: 'strike', label: 'Strikethrough', keys: 'mod+shift+s', icon: StrikethroughIcon, toggle: (e) => e.chain().focus().toggleStrike().run() },
  { mark: 'code', label: 'Inline code', keys: 'mod+e', icon: CodeIcon, toggle: (e) => e.chain().focus().toggleCode().run() }
]

/** A mail editor's marks: no inline code in an email; ⌘B is bold's there (claimed from the menu). */
const MAIL_MARKS = MARKS.filter((m) => m.mark !== 'code').map((m) => (m.mark === 'bold' ? { ...m, keys: 'mod+b' } : m))

/** A button of the toolbar with its name, then its key, in the app's tooltip. */
const Named = ({ name, keys, children }: { name: string; keys?: string; children: ReactNode }) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent side="top">
      {name}
      {keys && <Kbd>{shortcutLabel(keys)}</Kbd>}
    </TooltipContent>
  </Tooltip>
)

/** The width of the page from which the whole toolbar fits with its words, in px. */
const WORDS_FROM = 490

/** What scrolls an element. */
function scrollParent(element: Element): Element | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
  return null
}

/** What the bar shows besides its marks, and when it stays though the selection is gone (Ask agent, `editor/ask/`). */
export interface BubbleSlots {
  /** After the marks and Link, past a separator: Ask agent ✦. */
  after?: ReactNode
  /** Under the bar's row (Ask agent's panel). */
  below?: ReactNode
  /** In place of the whole row (the caret's line, a proposal's Accept / Retry / Discard). */
  takeover?: ReactNode
  /** The bar shows whatever the selection: it holds the user's work. */
  pinned?: () => boolean
  /** Where it then sits (the text asked about), else over the selection. */
  anchor?: () => { getBoundingClientRect(): DOMRect; getClientRects(): DOMRect[] } | null
  /** The plugin's key, for the owner to show or hide it (`tr.setMeta(key, 'show')`). */
  pluginKey?: PluginKey
}

/**
 * The formatting toolbar over a text selection in the notepad: marks and a link field. With
 * `onComment` and `onAddToChat` (a file's page) those come first (`SelectionActions`); they are the only ones while the
 * document is read-only. It stays over its page (the pane that scrolls it), never over what is beside. Not while `hidden` says so (a table grip's menu or drag is on).
 * A mail editor's (`mode: 'mail'`) sits under the selection, so it never covers it, with B I U S and Link, then `slots`.
 */
export function NoteBubbleMenu({
  editor,
  files = false,
  hidden,
  onComment,
  onAddToChat,
  mode = 'notes',
  slots = {}
}: {
  editor: Editor
  /** A link may name a file. */
  files?: boolean
  hidden?: () => boolean
  onComment?: () => void
  onAddToChat?: () => void
  mode?: NoteMode
  slots?: BubbleSlots
}) {
  const mail = isEmailMode(mode)
  const marks = mail ? MAIL_MARKS : MARKS
  const actions = !!(onComment || onAddToChat)
  const [linkDraft, setLinkDraft] = useState<string | null>(null)
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      marks: Object.fromEntries(marks.map((m) => [m.mark, e.isActive(m.mark)])),
      link: (e.getAttributes('link').href as string | undefined) ?? null,
      editable: e.isEditable
    })
  })

  // The pane it stays over, and whether its words fit there.
  const [pane, setPane] = useState<{ element: Element; compact: boolean } | null>(null)
  useEffect(() => {
    // Shown again after an <Activity> hid it: TipTap destroyed the editor meanwhile, and makes another next render.
    if (editor.isDestroyed) return
    const element = scrollParent(editor.view.dom)
    if (!element) return
    const observer = new ResizeObserver(() => setPane({ element, compact: element.getBoundingClientRect().width < WORDS_FROM }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [editor])

  const applyLink = (typed: string) => {
    const href = linkAddress(typed, { files })
    const chain = editor.chain().focus().extendMarkRange('link')
    if (href) chain.setLink({ href }).run()
    else chain.unsetLink().run()
    setLinkDraft(null)
  }
  return (
    <BubbleMenu
      editor={editor}
      // In the body: a transformed ancestor (the main area's entrance animation) would capture `fixed`.
      appendTo={() => document.body}
      pluginKey={slots.pluginKey}
      getReferencedVirtualElement={() => (slots.pinned?.() ? (slots.anchor?.() ?? null) : null)}
      options={{
        placement: mail ? 'bottom-start' : actions ? 'top-start' : 'top',
        offset: 8,
        strategy: 'fixed',
        shift: pane ? { boundary: pane.element, padding: 8 } : true,
        flip: pane ? { boundary: pane.element } : true
      }}
      shouldShow={({ editor: e, view, state, from, to, element }) => {
        if (hidden?.()) return false
        if (slots.pinned?.()) return true
        if (element.contains(document.activeElement)) return true
        if (!view.hasFocus() || state.selection.empty || state.selection instanceof NodeSelection) return false
        // Read-only (the agent is writing): only commenting and quoting are offered.
        if (!e.isEditable && !actions) return false
        return !!state.doc.textBetween(from, to).trim() && (!e.isEditable || !e.isActive('codeBlock'))
      }}
      className="z-50 flex flex-col rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
      // TipTap keeps this element in <body> even while hidden; it sits over the notes, never over the browser.
      data-overlay-ignore=""
    >
      {slots.takeover ?? (
        <>
      <div className="flex items-center gap-0.5">
      {actions && linkDraft === null && (
        <>
          <SelectionActions onComment={onComment} onAddToChat={onAddToChat} compact={pane?.compact} />
          {active?.editable && <Separator orientation="vertical" className="mx-0.5 h-4 data-vertical:self-center" />}
        </>
      )}
      {!active?.editable && actions ? null : linkDraft !== null ? (
        <LinkField
          address={linkDraft}
          onApply={applyLink}
          onRemove={active?.link ? () => applyLink('') : undefined}
          onCancel={() => {
            setLinkDraft(null)
            editor.commands.focus()
          }}
          onLeft={() => setLinkDraft(null)}
        />
      ) : (
        <>
          {marks.map((m) => (
            <Named key={m.mark} name={m.label} keys={m.keys}>
              <Toggle size="sm" pressed={!!active?.marks[m.mark]} onPressedChange={() => m.toggle(editor)} aria-label={m.label} onMouseDown={(e) => e.preventDefault()}>
                <m.icon />
              </Toggle>
            </Named>
          ))}
          <Separator orientation="vertical" className="mx-0.5 h-4 data-vertical:self-center" />
          <Named name="Link">
            <Toggle size="sm" pressed={!!active?.link} onPressedChange={() => setLinkDraft(active?.link ?? '')} aria-label="Link" onMouseDown={(e) => e.preventDefault()}>
              <LinkIcon />
            </Toggle>
          </Named>
          {slots.after && (
            <>
              <Separator orientation="vertical" className="mx-0.5 h-4 data-vertical:self-center" />
              {slots.after}
            </>
          )}
        </>
      )}
      </div>
      {linkDraft === null && slots.below}
        </>
      )}
    </BubbleMenu>
  )
}
