import type { ReactNode } from 'react'
import { ArrowLeftIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renshi/design/components/tabs'

/**
 * A skill's page: the way back, its name with its tag, what can be done with it, then its content; with `projects`, two
 * tabs, Skill (the content) and Projects.
 */
export function SkillPageLayout({
  back,
  onBack,
  title,
  tag,
  actions,
  projects,
  children
}: {
  back: string
  onBack: () => void
  title: string
  tag?: ReactNode
  actions: ReactNode
  projects?: ReactNode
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
      {projects ? (
        <Tabs defaultValue="skill" className="gap-5">
          <TabsList variant="line">
            <TabsTrigger value="skill">Skill</TabsTrigger>
            <TabsTrigger value="projects">Projects</TabsTrigger>
          </TabsList>
          <TabsContent value="skill" className="flex flex-col gap-5">
            {children}
          </TabsContent>
          <TabsContent value="projects" className="flex flex-col gap-3">
            {projects}
          </TabsContent>
        </Tabs>
      ) : (
        children
      )}
    </div>
  )
}
