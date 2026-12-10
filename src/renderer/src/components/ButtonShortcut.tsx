import { shortcutLabel } from '@/lib/shortcuts'

/**
 * A button's shortcut, written inside it as faint text rather than a `Kbd` chip: a chip filled most of a small
 * button's height and clashed with a `ChatBadge` beside it ("Add to chat", the screenshot editor's save). Hidden from
 * screen readers: the button itself carries `aria-keyshortcuts` (`ariaShortcut`).
 */
export function ButtonShortcut({ keys }: { keys: string }) {
  return (
    <span aria-hidden className="ml-0.5 text-xs font-normal opacity-60">
      {shortcutLabel(keys)}
    </span>
  )
}
