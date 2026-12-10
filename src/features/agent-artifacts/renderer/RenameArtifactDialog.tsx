import { useState } from 'react'
import type { AgentArtifact } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Input } from '@renshi/design/components/input'

/** Changes an agent artifact's display title; the file keeps its name so the agent's references still work. */
export function RenameArtifactDialog({
  artifact,
  onRename,
  onClose
}: {
  artifact: AgentArtifact | null
  onRename: (artifact: AgentArtifact, title: string) => void
  onClose: () => void
}) {
  return (
    <Dialog open={!!artifact} onOpenChange={(open) => !open && onClose()}>
      {artifact && <RenameForm key={artifact.id} artifact={artifact} onRename={onRename} onClose={onClose} />}
    </Dialog>
  )
}

function RenameForm({ artifact, onRename, onClose }: { artifact: AgentArtifact; onRename: (artifact: AgentArtifact, title: string) => void; onClose: () => void }) {
  const [title, setTitle] = useState(artifact.title)
  const submit = () => {
    onRename(artifact, title.trim())
    onClose()
  }
  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Rename artifact</DialogTitle>
        <DialogDescription>
          Only the title shown in the app changes. The file stays <span className="font-mono">{artifact.path}</span>, so the agent&apos;s
          references keep working. Clear the title to go back to the document&apos;s own.
        </DialogDescription>
      </DialogHeader>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Input autoFocus aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} onFocus={(e) => e.currentTarget.select()} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Rename</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
