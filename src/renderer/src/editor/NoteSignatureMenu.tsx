import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { NodeSelection } from '@tiptap/pm/state'
import { useEditorState, type Editor } from '@tiptap/react'
import { ChevronDownIcon } from 'lucide-react'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { currentSignature, setSignature, SIGNATURE_SLOT, type NoteSignatureChoice, type NoteSignatures } from './signature-block'

/** The value the menu's radio group gives "No signature". */
const NONE = '\u0000none'

/** Picks `id` (null: none), the owner told in words when it cannot be. */
export function pickSignature(editor: Editor, signatures: NoteSignatures | undefined, id: string | null) {
  setSignature(editor, signatures, id).catch((err: unknown) => signatures?.onError?.(err instanceof Error ? err.message : String(err)))
}

/**
 * A signature's menu: the owner's signatures (asked as it opens; "Default" marked when there are several), No
 * signature, then Edit signatures… when the owner edits them. The text's own is checked.
 */
export function SignatureMenu({
  editor,
  signatures,
  align = 'end',
  side,
  children
}: {
  editor: Editor
  signatures: NoteSignatures | undefined
  align?: 'start' | 'end'
  side?: 'top' | 'bottom'
  children: ReactNode
}) {
  const [choices, setChoices] = useState<NoteSignatureChoice[]>([])
  const current = useEditorState({ editor, selector: ({ editor: e }) => (e.isDestroyed ? null : (currentSignature(e.state)?.id ?? null)) })
  const several = choices.length > 1
  return (
    <DropdownMenu onOpenChange={(open) => open && setChoices(signatures?.choices() ?? [])}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align={align} side={side} className="w-56" onCloseAutoFocus={(e) => e.preventDefault()}>
        <DropdownMenuRadioGroup value={current ?? NONE} onValueChange={(value) => pickSignature(editor, signatures, value === NONE ? null : value)}>
          {choices.map((choice) => (
            <DropdownMenuRadioItem key={choice.id} value={choice.id}>
              <span className="min-w-0 flex-1 truncate">{choice.name || 'Untitled'}</span>
              {several && choice.default && <Badge variant="secondary">Default</Badge>}
            </DropdownMenuRadioItem>
          ))}
          {!!choices.length && <DropdownMenuSeparator />}
          <DropdownMenuRadioItem value={NONE}>No signature</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        {signatures?.edit && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => signatures.edit?.()}>Edit signatures…</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The selected signature block's name, as a small button at its top corner (in its view's slot) opening the signature's
 * menu. Nothing while the block is not selected.
 */
export function NoteSignatureButton({ editor, signatures }: { editor: Editor; signatures: NoteSignatures | undefined }) {
  const selected = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (e.isDestroyed) return null
      const { selection } = e.state
      if (!(selection instanceof NodeSelection) || selection.node.type.name !== 'signatureBlock') return null
      return { pos: selection.from, name: (selection.node.attrs.name as string) || 'Signature' }
    }
  })
  // The block's node view is drawn by the time its selection is read: its slot is there.
  const dom = selected && !editor.isDestroyed ? editor.view.nodeDOM(selected.pos) : null
  const slot = dom instanceof HTMLElement ? dom.querySelector<HTMLElement>(`.${SIGNATURE_SLOT}`) : null
  if (!selected || !slot) return null
  return createPortal(
    <SignatureMenu editor={editor} signatures={signatures}>
      <Button variant="secondary" size="xs" aria-label={`Signature: ${selected.name}`} onMouseDown={(e) => e.preventDefault()}>
        <span className="max-w-40 truncate">{selected.name}</span>
        <ChevronDownIcon data-icon="inline-end" />
      </Button>
    </SignatureMenu>,
    slot
  )
}
