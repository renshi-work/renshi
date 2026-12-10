import type { ReactNode } from 'react'

/** A card of Settings → Notifications (and of an app being built's Alerts tab): its title, then its switches' column names over its rows. */
export function AlertsCard({ id, title, columns, children }: { id?: string; title: string; columns: string[]; children: ReactNode }) {
  return (
    <section id={id && `setting-${id}`} className="scroll-mt-6 overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center px-3 py-2.5">
        <h2 className="flex-1 text-sm font-semibold">{title}</h2>
        {columns.map((c) => (
          <span key={c} className="w-17 text-center text-xs text-muted-foreground">
            {c}
          </span>
        ))}
      </div>
      {children}
    </section>
  )
}

/** The columns of an app's switches. */
export const APP_ALERT_COLUMNS = ['In the list', 'Banner', 'Sound']
