import type { ReactNode } from 'react'
import { Field, FieldContent, FieldDescription, FieldTitle } from '@renshi/design/components/field'

/**
 * One setting: label and description on the left, its control on the right
 * (or below, when `stacked`). `id` is the anchor settings search scrolls to.
 */
export function SettingRow({
  id,
  label,
  description,
  stacked,
  children
}: {
  id: string
  label: ReactNode
  description?: ReactNode
  stacked?: boolean
  children?: ReactNode
}) {
  return (
    <Field
      id={`setting-${id}`}
      orientation={stacked ? 'vertical' : 'horizontal'}
      // eslint-disable-next-line shadcn/no-restyle -- The corners of the tint a search result leaves on its row for a moment.
      className="-mx-3 w-auto scroll-mt-6 rounded-lg px-3 py-5 transition-colors duration-700"
    >
      <FieldContent>
        <FieldTitle>{label}</FieldTitle>
        {description && <FieldDescription>{description}</FieldDescription>}
      </FieldContent>
      {children && <div className={stacked ? 'flex flex-col gap-3' : 'flex shrink-0 items-center gap-2'}>{children}</div>}
    </Field>
  )
}
