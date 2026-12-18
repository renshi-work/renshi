import type { ReactNode } from 'react'
import { ArrowLeftIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'

/** A skill's page: the way back, its name with its tag, what can be done with it, then its content. */
export function SkillPageLayout({
  back,
  onBack,
  title,
  tag,
  actions,
  children
}: {
  back: string
  onBack: () => void
  title: string
  tag?: ReactNode
  actions: ReactNode
  children: ReactNode
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-8 pt-8 pb-16">
      <Button variant="ghost" size="sm" className="-mb-1 -ml-2.5 max-w-full self-start" onClick={onBack}>
        <ArrowLeftIcon data-icon="inline-start" />
        <span className="truncate">{back}</span>
      </Button>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="min-w-0 truncate text-xl font-semibold tracking-tight">{title}</h1>
        {tag}
        <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>
      </div>
      {children}
    </div>
  )
}
