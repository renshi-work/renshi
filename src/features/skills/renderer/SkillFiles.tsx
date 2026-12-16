import { useState } from 'react'
import { Card } from '@renshi/design/components/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { CodeLines } from '@/components/CodeLines'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { MarkdownContent } from '@/components/MarkdownContent'
import { languageFor } from '@/lib/workspace'

/** The files beside a skill's instructions, which its agent reads when they send it there: each opens to read. */
export function SkillFiles({ files }: { files?: Record<string, string> }) {
  const [open, setOpen] = useState<string | null>(null)
  const paths = Object.keys(files ?? {}).sort()
  if (!paths.length) return null
  const text = open !== null ? (files?.[open] ?? '') : ''
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium">Files</h2>
      <Card className="gap-0 py-0">
        {paths.map((path) => (
          <button
            key={path}
            type="button"
            onClick={() => setOpen(path)}
            className="flex cursor-default items-center gap-2 border-b px-4 py-2.5 text-left outline-none last:border-0 hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
          >
            <FileTypeIcon file={path} className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{path}</span>
          </button>
        ))}
      </Card>
      <Dialog open={open !== null} onOpenChange={(next) => !next && setOpen(null)}>
        <DialogContent className="flex max-h-4/5 flex-col sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="truncate pr-8">{open}</DialogTitle>
          </DialogHeader>
          {open?.endsWith('.md') ? (
            <div className="min-h-0 overflow-y-auto">
              <MarkdownContent text={text} className="text-sm" />
            </div>
          ) : (
            <CodeLines text={text} language={languageFor(open ?? '')} />
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
