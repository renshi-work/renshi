import { Children, Fragment, type ReactNode } from 'react'
import { FieldGroup, FieldSeparator } from '@renshi/design/components/field'

/** A settings page: title, optional intro and actions, then rows separated by hairlines. */
export function SettingsPage({
  title,
  description,
  actions,
  children
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-8 pt-8 pb-16">
      <div className="flex items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      <SettingRows>{children}</SettingRows>
    </div>
  )
}

/** Setting rows separated by hairlines. */
export function SettingRows({ children }: { children: ReactNode }) {
  return (
    <FieldGroup className="gap-0">
      {Children.toArray(children).map((row, i) => (
        <Fragment key={i}>
          {i > 0 && <FieldSeparator className="my-0" />}
          {row}
        </Fragment>
      ))}
    </FieldGroup>
  )
}
