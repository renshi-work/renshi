import type { ReactNode } from 'react'

/** One line of the routine's settings: its name, and its controls at the right. */
export function RoutineSettingRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex min-h-13 flex-wrap items-center gap-x-4 gap-y-2 border-b py-3">
      <span aria-hidden className="text-2sm font-medium">
        {label}
      </span>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{children}</div>
    </div>
  )
}
