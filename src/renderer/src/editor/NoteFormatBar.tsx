import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import {
  BoldIcon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  MoreHorizontalIcon,
  RemoveFormattingIcon,
  TextQuoteIcon,
  UnderlineIcon,
  type LucideIcon
} from 'lucide-react'
import { Kbd } from '@renshi/design/components/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { Separator } from '@renshi/design/components/separator'
import { Toggle } from '@renshi/design/components/toggle'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { cn } from '@/lib/utils'
import { shortcutLabel } from '@/lib/shortcuts'
import { applyFormat, TEXT_COLOURS, TEXT_SIZES, textStyleOf, type NoteFormat } from './format'
import { LinkField } from './LinkField'
import { pastePlain } from './plain-paste'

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

/** The width the bar's place has (its parent's), followed. */
function usePlaceWidth(element: HTMLElement | null): number | undefined {
  const [width, setWidth] = useState<number>()
  useEffect(() => {
    const place = element?.parentElement
    if (!place) return
    const observer = new ResizeObserver(() => setWidth(place.getBoundingClientRect().width))
    observer.observe(place)
    return () => observer.disconnect()
  }, [element])
  return width
}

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

/** ⋯: text size, colour, paste as plain text. */
function MoreButton({ editor, size, color }: { editor: Editor | null; size: string; color: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Named name="More formatting">
        <PopoverTrigger asChild>
          <Toggle size="icon-sm" pressed={open} disabled={!editor} aria-label="More formatting" onMouseDown={keep}>
            <MoreHorizontalIcon />
          </Toggle>
        </PopoverTrigger>
      </Named>
      <PopoverContent side="top" align="end" padding="sm" className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
        <div className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">Text size</div>
        <div className="px-1.5">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            className="w-full"
            value={size || 'normal'}
            onValueChange={(value) => editor && value && applyFormat(editor, 'size', value === 'normal' ? '' : value)}
          >
            {TEXT_SIZES.map((s) => (
              <ToggleGroupItem key={s.label} value={s.value || 'normal'} className="flex-1" onMouseDown={keep}>
                {s.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="px-2 pt-2.5 pb-1 text-xs font-medium text-muted-foreground">Colour</div>
        <div role="radiogroup" aria-label="Colour" className="flex flex-wrap gap-0.5 px-1.5 pb-1.5">
          {TEXT_COLOURS.map((c) => (
            <Named key={c.label} name={c.label}>
              <button
                type="button"
                role="radio"
                aria-checked={color === c.value}
                aria-label={c.label}
                onMouseDown={keep}
                onClick={() => editor && applyFormat(editor, 'color', c.value)}
                className={cn(
                  'flex size-6.5 items-center justify-center rounded-md border border-transparent text-sm font-semibold hover:bg-accent',
                  c.value && 'text-(--swatch)',
                  color === c.value && 'border-foreground'
                )}
                // The colour the email will carry, not a theme token: shown as it will read.
                style={c.value ? ({ '--swatch': c.value } as CSSProperties) : undefined}
              >
                A
              </button>
            </Named>
          ))}
        </div>
        <Separator className="my-1" />
        <button
          type="button"
          onMouseDown={keep}
          onClick={() => {
            if (editor) pastePlain(editor.view)
            setOpen(false)
          }}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
        >
          <span className="flex-1 text-left">Paste as plain text</span>
          <span className="text-xs text-muted-foreground">{shortcutLabel('mod+shift+v')}</span>
        </button>
      </PopoverContent>
    </Popover>
  )
}

/** What the bar's picture button adds: the files picked, of these types. */
export interface NoteFormatPicture {
  /** MIME types offered by the file picker. */
  accept: readonly string[]
  /** The button was pressed, before the picker opens: the user's act, while it is fresh (an app's page in a chat). */
  pressed?: () => void
  add: (files: File[]) => void
}

/** The buttons themselves, in a line. `choose`: opens the file picker of the picture button (none without one). */
function FormatButtons({ editor, choose }: { editor: Editor | null; choose?: () => void }) {
  const state = useEditorState({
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
  const button = (b: (typeof BUTTONS)[number]) => (
    <Named key={b.format} name={b.label} keys={b.keys}>
      <Toggle size="icon-sm" pressed={!!state?.active[b.format]} disabled={!editor} aria-label={b.label} onMouseDown={keep} onPressedChange={() => editor && applyFormat(editor, b.format)}>
        <b.icon />
      </Toggle>
    </Named>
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
      <Separator orientation="vertical" className="mx-0.5 h-4 data-vertical:self-center" />
      {BUTTONS.filter((b) => b.group === 1).map(button)}
      <Separator orientation="vertical" className="mx-0.5 h-4 data-vertical:self-center" />
      <Named name="Clear formatting">
        <Toggle size="icon-sm" pressed={false} disabled={!editor} aria-label="Clear formatting" onMouseDown={keep} onPressedChange={() => editor && applyFormat(editor, 'clear')}>
          <RemoveFormattingIcon />
        </Toggle>
      </Named>
      <MoreButton editor={editor} size={state?.size ?? ''} color={state?.color ?? ''} />
    </>
  )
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
 * bulleted, numbered, quote, clear, and ⋯ (text size, colour, paste as plain text). Where its place is narrower than
 * `foldBelow` they fold behind "Aa", which opens them as a line above. Without an editor (not shown yet) they wait,
 * disabled.
 */
export function NoteFormatBar({ editor, foldBelow = 420, picture, className }: { editor: Editor | null; foldBelow?: number; picture?: NoteFormatPicture; className?: string }) {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const width = usePlaceWidth(element)
  const folded = width !== undefined && width < foldBelow
  const choose =
    picture &&
    (() => {
      picture.pressed?.()
      input.current?.click()
    })
  const picker = picture && <PictureInput picture={picture} input={input} />
  if (!folded) {
    return (
      <span ref={setElement} role="toolbar" aria-label="Formatting" className={cn('flex items-center gap-px', className)}>
        <FormatButtons editor={editor} choose={choose} />
        {picker}
      </span>
    )
  }
  return (
    <span ref={setElement} className={cn('flex items-center', className)}>
      {picker}
      <Popover>
        <PopoverTrigger asChild>
          <Toggle size="sm" aria-label="Formatting" disabled={!editor} onMouseDown={keep}>
            Aa
          </Toggle>
        </PopoverTrigger>
        <PopoverContent side="top" align="start" padding="sm" className="w-auto" onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}>
          <span role="toolbar" aria-label="Formatting" className="flex items-center gap-px">
            <FormatButtons editor={editor} choose={choose} />
          </span>
        </PopoverContent>
      </Popover>
    </span>
  )
}
