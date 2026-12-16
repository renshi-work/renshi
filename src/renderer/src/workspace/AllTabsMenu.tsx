import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { ChevronDownIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import type { PillKey } from '@/workspace/pills'

/** An open tab as its pill and its row here show it. */
export interface TabFace {
  key: PillKey
  icon: ReactNode
  /** The driving chat's badge, on a browser when chats share browsers. */
  badge?: ReactNode
  label: string
  /** The uncommitted files, on Changes. */
  count?: number
}

/**
 * The list of every open tab, in the bar's order, the one on screen checked: on the bar only while its tabs overflow.
 * `onFocusLost`: it goes away with the keyboard focus on its button.
 */
export function AllTabsMenu({
  tabs,
  shown,
  onPick,
  onFocusLost
}: {
  tabs: TabFace[]
  shown: PillKey | null
  onPick: (key: PillKey) => void
  onFocusLost: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const focusLost = useRef(onFocusLost)
  useLayoutEffect(() => {
    focusLost.current = onFocusLost
  })
  useLayoutEffect(() => {
    const el = button.current
    return () => {
      if (el && document.activeElement === el) focusLost.current()
    }
  }, [])
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button ref={button} variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground app-no-drag" aria-label="All tabs">
          <ChevronDownIcon className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuRadioGroup value={shown ?? ''}>
          {tabs.map(({ key, icon, badge, label, count }) => (
            <DropdownMenuRadioItem key={key} value={key} onSelect={() => onPick(key)}>
              {icon}
              {badge}
              <span className="truncate">{label}</span>
              {!!count && <span className="text-muted-foreground tabular-nums">{count}</span>}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
