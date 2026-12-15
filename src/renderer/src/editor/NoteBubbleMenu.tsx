import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import { NodeSelection } from '@tiptap/pm/state'
import { BoldIcon, CodeIcon, ItalicIcon, LinkIcon, StrikethroughIcon, UnderlineIcon, type LucideIcon } from 'lucide-react'
import { Kbd } from '@renshi/design/components/kbd'
import { Separator } from '@renshi/design/components/separator'
import { Toggle } from '@renshi/design/components/toggle'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { SelectionActions } from '@/components/SelectionActions'
import { shortcutLabel } from '@/lib/shortcuts'

// ⌘B toggles the sidebar (a menu accelerator wins over the editor): bold is **text** or this button.
const MARKS: { mark: string; label: string; keys?: string; icon: LucideIcon; toggle: (editor: Editor) => void }[] = [
  { mark: 'bold', label: 'Bold', icon: BoldIcon, toggle: (e) => e.chain().focus().toggleBold().run() },
  { mark: 'italic', label: 'Italic', keys: 'mod+i', icon: ItalicIcon, toggle: (e) => e.chain().focus().toggleItalic().run() },
  { mark: 'underline', label: 'Underline', keys: 'mod+u', icon: UnderlineIcon, toggle: (e) => e.chain().focus().toggleUnderline().run() },
  { mark: 'strike', label: 'Strikethrough', keys: 'mod+shift+s', icon: StrikethroughIcon, toggle: (e) => e.chain().focus().toggleStrike().run() },
  { mark: 'code', label: 'Inline code', keys: 'mod+e', icon: CodeIcon, toggle: (e) => e.chain().focus().toggleCode().run() }
]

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

/** Adds https:// to bare domains; leaves other schemes (mailto:, file:…) alone. */
const withScheme = (url: string) => (/^[a-z][a-z\d+.-]*:/i.test(url) ? url : `https://${url}`)

/**
 * The formatting toolbar over a text selection in the notepad: marks and a link field. With
 * `onComment` and `onAddToChat` (a file's page) those come first (`SelectionActions`); they are the only ones while the
 * document is read-only. Not while `hidden` says so (a table grip's menu or drag is on).
 */
export function NoteBubbleMenu({ editor, hidden, onComment, onAddToChat }: { editor: Editor; hidden?: () => boolean; onComment?: () => void; onAddToChat?: () => void }) {
  const actions = !!(onComment || onAddToChat)
  const [linkDraft, setLinkDraft] = useState<string | null>(null)
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      marks: Object.fromEntries(MARKS.map((m) => [m.mark, e.isActive(m.mark)])),
      link: (e.getAttributes('link').href as string | undefined) ?? null,
      editable: e.isEditable
    })
  })

  const applyLink = () => {
    const href = linkDraft?.trim()
    const chain = editor.chain().focus().extendMarkRange('link')
    if (href) chain.setLink({ href: withScheme(href) }).run()
    else chain.unsetLink().run()
    setLinkDraft(null)
  }
  const onLinkKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      applyLink()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setLinkDraft(null)
      editor.commands.focus()
    }
  }

  return (
    <BubbleMenu
      editor={editor}
      // In the body: a transformed ancestor (the main area's entrance animation) would capture `fixed`.
      appendTo={() => document.body}
      options={{ placement: actions ? 'top-start' : 'top', offset: 8, strategy: 'fixed' }}
      shouldShow={({ editor: e, view, state, from, to, element }) => {
        if (hidden?.()) return false
        if (element.contains(document.activeElement)) return true
        if (!view.hasFocus() || state.selection.empty || state.selection instanceof NodeSelection) return false
        // Read-only (the agent is writing): only commenting and quoting are offered.
        if (!e.isEditable && !actions) return false
        return !!state.doc.textBetween(from, to).trim() && (!e.isEditable || !e.isActive('codeBlock'))
      }}
      className="z-50 flex items-center gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
      // TipTap keeps this element in <body> even while hidden; it sits over the notes, never over the browser.
      data-overlay-ignore=""
    >
      {actions && linkDraft === null && (
        <>
          <SelectionActions onComment={onComment} onAddToChat={onAddToChat} />
          {active?.editable && <Separator orientation="vertical" className="mx-0.5 h-4 data-vertical:self-center" />}
        </>
      )}
      {!active?.editable && actions ? null : linkDraft !== null ? (
        <input
          autoFocus
          value={linkDraft}
          onChange={(e) => setLinkDraft(e.target.value)}
          onKeyDown={onLinkKey}
          onBlur={() => setLinkDraft(null)}
          placeholder={`Paste a link, ${shortcutLabel('enter')} to apply`}
          aria-label="Link address"
          className="h-7 w-64 bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground"
        />
      ) : (
        <>
          {MARKS.map((m) => (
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
        </>
      )}
    </BubbleMenu>
  )
}
