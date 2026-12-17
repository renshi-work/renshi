import { createElement, useSyncExternalStore } from 'react'
import { BellIcon, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** All of lucide, in its own file, loaded the first time an app names an icon (apps get it from there too). */
let icons: Record<string, unknown> | null = null
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  loading ??= import('@/lib/lucide').then((all) => {
    icons = all
    for (const l of listeners) l()
  })
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const exportName = (name: string) => `${name.replace(/(?:^|-)(\w)/g, (_, c: string) => c.toUpperCase())}Icon`

/** A lucide icon by the name an app gives it ("at-sign"); `fallback` (a bell; null: an empty space) for one that does not exist. */
export function NamedIcon({ name, className, fallback = BellIcon }: { name?: string; className?: string; fallback?: LucideIcon | null }) {
  const all = useSyncExternalStore(subscribe, () => icons)
  const blank = <span aria-hidden className={cn('size-4 shrink-0', className)} />
  if (name && !all) return blank
  const icon = (name ? (all?.[exportName(name)] as LucideIcon | undefined) : undefined) ?? fallback
  return icon ? createElement(icon, { className }) : blank
}
