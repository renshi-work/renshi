import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import {
  BoldIcon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ChevronDownIcon,
  EllipsisIcon,
  ListOrderedIcon,
  RemoveFormattingIcon,
  SignatureIcon,
  TextQuoteIcon,
  UnderlineIcon,
  type LucideIcon
} from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Kbd } from '@renshi/design/components/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { Separator } from '@renshi/design/components/separator'
import { Toggle } from '@renshi/design/components/toggle'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { cn } from '@/lib/utils'
import { shortcutLabel } from '@/lib/shortcuts'
import { applyFormat, FOLDS, foldStep, sizeLabel, TEXT_COLOURS, TEXT_SIZES, textStyleOf, type FormatGroupName, type NoteFormat } from './format'
import { LinkField } from './LinkField'
import { SignatureMenu } from './NoteSignatureMenu'
import type { NoteSignatures } from './signature-block'

/** A press on the bar leaves the selection, and the focus, in the text. */
const keep = (e: MouseEvent) => e.preventDefault()

const BUTTONS: { format: NoteFormat; label: string; keys?: string; icon: LucideIcon; group: number }[] = [
  { format: 'bold', label: 'Bold', keys: 'mod+b', icon: BoldIcon, group: 0 },
  { format: 'italic', label: 'Italic', keys: 'mod+i', icon: ItalicIcon, group: 0 },
  { format: 'underline', label: 'Underline', keys: 'mod+u', icon: UnderlineIcon, group: 0 },
  { format: 'bulletList', label: 'Bulleted list', keys: 'mod+shift+8', icon: ListIcon, group: 1 },
  { format: 'orderedList', label: 'Numbered list', keys: 'mod+shift+7', icon: ListOrderedIcon, group: 1 },
  { format: 'blockquote', label: 'Quote', icon: TextQuoteIcon, group: 1 }
]

/** A button with its name, then its key, in the app's tooltip. */
const Named = ({ name, keys, children }: { name: string; keys?: string; children: ReactNode }) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent side="top">
      {name}
      {keys && <Kbd>{shortcutLabel(keys)}</Kbd>}
    </TooltipContent>
  </Tooltip>
)

/** Link: the address of the link at the caret, in a field under the button (↵ applies, an empty one takes it off). */
function LinkButton({ editor, href }: { editor: Editor | null; href: string | null }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Named name="Link">
        <PopoverTrigger asChild>
          <Toggle size="icon-sm" pressed={!!href} disabled={!editor} aria-label="Link" onMouseDown={keep}>
            <LinkIcon />
          </Toggle>
        </PopoverTrigger>
      </Named>
      <PopoverContent side="top" align="start" padding="sm" className="w-auto">
        <LinkField
          address={href ?? ''}
          onApply={(typed) => {
            if (editor) applyFormat(editor, 'link', typed)
            setOpen(false)
          }}
          onRemove={href && editor ? () => (applyFormat(editor, 'link', ''), setOpen(false)) : undefined}
          onCancel={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  )
}

/** Text size: Small, Normal, Large (a text already written Huge, or in another size, says so). */
function SizeButton({ editor, size }: { editor: Editor | null; size: string }) {
  const label = sizeLabel(size)
  const own = TEXT_SIZES.some((s) => s.value === size)
  return (
    <DropdownMenu>
      <Named name="Text size">
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" disabled={!editor} aria-label={`Text size: ${label}`} onMouseDown={keep}>
            {label}
            <ChevronDownIcon data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
      </Named>
      <DropdownMenuContent side="top" align="start" className="w-36" onCloseAutoFocus={(e) => e.preventDefault()}>
        <DropdownMenuRadioGroup value={size || 'normal'} onValueChange={(value) => editor && applyFormat(editor, 'size', value === 'normal' ? '' : value)}>
          {!own && <DropdownMenuRadioItem value={size}>{label}</DropdownMenuRadioItem>}
          {TEXT_SIZES.map((s) => (
            <DropdownMenuRadioItem key={s.label} value={s.value || 'normal'}>
              {s.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Text colour: the swatches, the selection's own marked; the button shows it under its "A". */
function ColourButton({ editor, color }: { editor: Editor | null; color: string }) {
  const [open, setOpen] = useState(false)
  const name = TEXT_COLOURS.find((c) => c.value === color)?.label ?? color
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Named name="Text colour">
        <PopoverTrigger asChild>
          <Toggle size="icon-sm" pressed={open} disabled={!editor} aria-label={`Text colour: ${name}`} onMouseDown={keep}>
            <span className="flex flex-col items-center leading-none">
              <span className="text-sm font-semibold">A</span>
              {/* The colour the email will carry, not a theme token: shown as it will read. */}
              <span className={cn('h-0.5 w-3.5 rounded-full', color ? 'bg-(--swatch)' : 'bg-foreground')} style={color ? ({ '--swatch': color } as CSSProperties) : undefined} />
            </span>
          </Toggle>
        </PopoverTrigger>
      </Named>
      <PopoverContent side="top" align="start" padding="sm" className="w-auto" onCloseAutoFocus={(e) => e.preventDefault()}>
        <div role="radiogroup" aria-label="Colour" className="flex flex-wrap gap-0.5">
          {TEXT_COLOURS.map((c) => (
            <Named key={c.label} name={c.label}>
              <button
                type="button"
                role="radio"
                aria-checked={color === c.value}
                aria-label={c.label}
                onMouseDown={keep}
                onClick={() => {
                  if (editor) applyFormat(editor, 'color', c.value)
                  setOpen(false)
                }}
                className={cn(
                  'flex size-6.5 items-center justify-center rounded-md border border-transparent text-sm font-semibold hover:bg-accent',
                  c.value && 'text-(--swatch)',
                  color === c.value && 'border-foreground'
                )}
                style={c.value ? ({ '--swatch': c.value } as CSSProperties) : undefined}
              >
                A
              </button>
            </Named>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** What the bar's Signature button changes: an editor's signature block (`SignatureMenu`). */
export interface NoteFormatSignature {
  signatures: NoteSignatures | undefined
}

/** What the bar's picture button adds: the files picked, of these types. */
export interface NoteFormatPicture {
  /** MIME types offered by the file picker. */
  accept: readonly string[]
  /** The button was pressed, before the picker opens: the user's act, while it is fresh (an app's page in a chat). */
  pressed?: () => void
  add: (files: File[]) => void
}

/** What the buttons show of the selection. */
type FormatState = { active: Record<string, boolean>; href: string | null; size: string; color: string } | null

function useFormatState(editor: Editor | null): FormatState {
  return useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e || e.isDestroyed) return null
      return {
        active: Object.fromEntries(BUTTONS.map((b) => [b.format, e.isActive(b.format)])) as Record<string, boolean>,
        href: (e.getAttributes('link').href as string | undefined) ?? null,
        ...textStyleOf(e)
      }
    }
  })
}

const Bar = () => <Separator orientation="vertical" className="mx-0.5 h-4 data-vertical:self-center" />

/**
 * The bar's groups, each folded on its own as the room shrinks (`FOLDS`): the marks (B, I, U, Link, with `choose` Add
 * picture: it opens the file picker), the blocks (lists, quote, clear), the style (size, colour).
 */
function FormatGroup({ group, editor, state, choose }: { group: FormatGroupName; editor: Editor | null; state: FormatState; choose?: () => void }) {
  const button = (b: (typeof BUTTONS)[number]) => (
    <Named key={b.format} name={b.label} keys={b.keys}>
      <Toggle size="icon-sm" pressed={!!state?.active[b.format]} disabled={!editor} aria-label={b.label} onMouseDown={keep} onPressedChange={() => editor && applyFormat(editor, b.format)}>
        <b.icon />
      </Toggle>
    </Named>
  )
  if (group === 'style')
    return (
      <>
        <SizeButton editor={editor} size={state?.size ?? ''} />
        <ColourButton editor={editor} color={state?.color ?? ''} />
      </>
    )
  if (group === 'blocks')
    return (
      <>
        {BUTTONS.filter((b) => b.group === 1).map(button)}
        <Bar />
        <Named name="Clear formatting">
          <Toggle size="icon-sm" pressed={false} disabled={!editor} aria-label="Clear formatting" onMouseDown={keep} onPressedChange={() => editor && applyFormat(editor, 'clear')}>
            <RemoveFormattingIcon />
          </Toggle>
        </Named>
      </>
    )
  return (
    <>
      {BUTTONS.filter((b) => b.group === 0).map(button)}
      <LinkButton editor={editor} href={state?.href ?? null} />
      {choose && (
        <Named name="Add picture">
          <Toggle size="icon-sm" pressed={false} disabled={!editor} aria-label="Add picture" onMouseDown={keep} onPressedChange={choose}>
            <ImageIcon />
          </Toggle>
        </Named>
      )}
    </>
  )
}

/** The Signature button: its word while there is room, else its icon alone (named in its tooltip). */
function SignatureButton({ editor, signature, word }: { editor: Editor; signature: NoteFormatSignature; word: boolean }) {
  const trigger = (
    <SignatureMenu editor={editor} signatures={signature.signatures} side="top">
      <Button variant="ghost" size={word ? 'sm' : 'icon-sm'} aria-label="Signature" onMouseDown={keep}>
        <SignatureIcon data-icon={word ? 'inline-start' : undefined} />
        {word && 'Signature'}
      </Button>
    </SignatureMenu>
  )
  return word ? trigger : <Named name="Signature">{trigger}</Named>
}

/** The picture button's file picker, outside the buttons: folded, they unmount when the picker takes the focus. */
function PictureInput({ picture, input }: { picture: NoteFormatPicture; input: RefObject<HTMLInputElement | null> }) {
  return (
    <input
      ref={input}
      type="file"
      accept={picture.accept.join(',')}
      multiple
      hidden
      onChange={(e) => {
        const files = [...(e.target.files ?? [])]
        e.target.value = ''
        if (files.length) picture.add(files)
      }}
    />
  )
}

/**
 * A mail editor's formatting buttons, for its footer beside Send: B, I, U, Link, (with `picture`) Add picture,
 * bulleted, numbered, quote, clear, text size (Small, Normal, Large) and colour, then (with `signature`) Signature.
 * Paste as plain text is ⇧⌘V. It takes the room its place gives it (a flex row's `min-w-0 flex-1`) and folds into it
 * (`FOLDS`, `foldStep`), never wider than the room: what is folded opens as a line above. Narrower than `foldBelow`
 * (none by default), only "Aa" and Signature. Without an editor (not shown yet) they wait, disabled.
 */
export function NoteFormatBar({
  editor,
  foldBelow = 0,
  picture,
  signature,
  className
}: {
  editor: Editor | null
  foldBelow?: number
  picture?: NoteFormatPicture
  signature?: NoteFormatSignature
  className?: string
}) {
  const state = useFormatState(editor)
  const input = useRef<HTMLInputElement>(null)
  const room = useRef<HTMLSpanElement>(null)
  const row = useRef<HTMLSpanElement>(null)
  const [step, setStep] = useState(0)
  /** The width each step's row took when last shown. */
  const needs = useRef<(number | undefined)[]>([])
  const stepNow = useRef(step)
  const fit = useCallback(() => {
    if (!room.current || !row.current) return
    needs.current[stepNow.current] = row.current.getBoundingClientRect().width
    const next = foldStep(stepNow.current, room.current.getBoundingClientRect().width, needs.current, foldBelow)
    if (next !== stepNow.current) setStep(next)
  }, [foldBelow])
  // What the bar holds changes the steps' widths: measured again.
  const holds = `${!!picture}:${!!signature && !!editor}`
  useLayoutEffect(() => {
    needs.current = []
  }, [holds])
  // Each render (a new step, the size's word): the row measured, stepped before it paints.
  useLayoutEffect(() => {
    stepNow.current = step
    fit()
  })
  useEffect(() => {
    const observer = new ResizeObserver(() => fit())
    if (room.current) observer.observe(room.current)
    return () => observer.disconnect()
  }, [fit])
  const choose =
    picture &&
    (() => {
      picture.pressed?.()
      input.current?.click()
    })
  const { folded, word } = FOLDS[step]
  const inRow = (group: FormatGroupName) => !(folded as readonly string[]).includes(group)
  const groups = (['marks', 'blocks', 'style'] as const).filter((g) => !inRow(g))
  const all = folded.length === 3
  return (
    <span ref={room} className={cn('flex min-w-0 items-center overflow-hidden', className)}>
      {picture && <PictureInput picture={picture} input={input} />}
      <span ref={row} role="toolbar" aria-label="Formatting" className="flex w-max flex-none items-center gap-px">
        {inRow('marks') && (
          <>
            <FormatGroup group="marks" editor={editor} state={state} choose={choose} />
            <Bar />
          </>
        )}
        {!!groups.length && (
          <Popover>
            <Named name={all ? 'Formatting' : 'More formatting'}>
              <PopoverTrigger asChild>
                {!inRow('marks') ? (
                  <Toggle size="sm" aria-label={all ? 'Formatting' : 'More formatting'} disabled={!editor} onMouseDown={keep}>
                    Aa
                  </Toggle>
                ) : (
                  <Toggle size="icon-sm" aria-label="More formatting" disabled={!editor} onMouseDown={keep}>
                    <EllipsisIcon />
                  </Toggle>
                )}
              </PopoverTrigger>
            </Named>
            <PopoverContent side="top" align="start" padding="sm" className="w-auto" onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}>
              <span role="toolbar" aria-label="More formatting" className="flex items-center gap-px">
                {groups.map((g, i) => (
                  <Fragment key={g}>
                    {i > 0 && <Bar />}
                    <FormatGroup group={g} editor={editor} state={state} choose={choose} />
                  </Fragment>
                ))}
              </span>
            </PopoverContent>
          </Popover>
        )}
        {inRow('blocks') && <FormatGroup group="blocks" editor={editor} state={state} />}
        {inRow('style') && (
          <>
            <Bar />
            <FormatGroup group="style" editor={editor} state={state} />
          </>
        )}
        {signature && editor && (
          <>
            <Bar />
            <SignatureButton editor={editor} signature={signature} word={word} />
          </>
        )}
      </span>
    </span>
  )
}
