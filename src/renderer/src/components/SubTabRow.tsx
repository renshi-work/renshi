import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The row of second-level tabs (`SubTab`) under the workspace's header: a browser's pages, the terminal's shells. 32 px
 * with a line under it. The tabs scroll sideways when they do not fit; `children` (the +, then what ends the row) stay
 * in place after them. `list`: what the scroller is (a `tablist`, its name).
 */
export function SubTabRow({ tabs, list, className, children }: { tabs: ReactNode; list?: ComponentProps<'div'>; className?: string; children?: ReactNode }) {
  return (
    <div className={cn('flex h-8 shrink-0 items-center gap-1 border-b pr-2', className)}>
      <div {...list} className={cn('scrollbar-none flex h-full min-w-0 items-center overflow-x-auto', list?.className)}>
        {tabs}
      </div>
      {children}
    </div>
  )
}
