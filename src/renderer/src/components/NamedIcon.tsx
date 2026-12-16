import { createElement, useSyncExternalStore, type ReactNode } from 'react'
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

/** A lucide icon by the name an app gives it ("at-sign"); `fallback`, else a bell, for one that does not exist. */
export function NamedIcon({ name, className, fallback }: { name?: string; className?: string; fallback?: ReactNode }) {
  const all = useSyncExternalStore(subscribe, () => icons)
  if (name && !all) return <span aria-hidden className={cn('size-4 shrink-0', className)} />
  const icon = name ? (all?.[exportName(name)] as LucideIcon | undefined) : undefined
  if (!icon && fallback !== undefined) return fallback
  return createElement(icon ?? BellIcon, { className })
}
