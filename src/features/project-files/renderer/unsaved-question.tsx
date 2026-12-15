import { UnsavedFilesDialog } from '../../files/renderer'
import { createStore, useStore } from '@/lib/store'
import { baseName } from '@/workspace/list-tab'
import { sessionFiles, unsavedFiles, unsavedRead } from './session-files'

interface Question {
  sessions: { sessionId: string; paths: string[] }[]
  settle: (may: boolean) => void
}

const question = createStore<Question | null>(null)

/**
 * Asks about the unsaved edits of these sessions' files (all of them without `sessionIds`) before something that holds
 * them goes: the Files tab, a session, the window. True once they are saved or dropped, or there are none; false when
 * the user stays, or a file could not be saved. A new question takes the place of one still open, which is then a no.
 */
export async function askUnsaved(sessionIds?: readonly string[]): Promise<boolean> {
  if (sessionIds) await unsavedRead(sessionIds)
  question.get()?.settle(false)
  const sessions = unsavedFiles(sessionIds)
  if (!sessions.length) return true
  return new Promise((resolve) => {
    const mine: Question = {
      sessions,
      settle: (may) => {
        if (question.get() === mine) question.set(null)
        resolve(may)
      }
    }
    question.set(mine)
  })
}

/** The question `askUnsaved` asks, over whatever screen shows. */
export function UnsavedQuestion({ sessions: titled, onShow }: {
  /** Their titles say which one a file is in, when the question is about several. */
  sessions: { id: string; title: string }[]
  /** A file could not be saved: it is shown, and its strip says why. */
  onShow: (sessionId: string, path: string) => void
}) {
  const asked = useStore(question, (q) => q)
  const several = !!asked && asked.sessions.length > 1
  const files = asked?.sessions.flatMap(({ sessionId, paths }) => {
    const title = several ? titled.find((m) => m.id === sessionId)?.title : undefined
    return paths.map((path) => ({ id: `${sessionId}\n${path}`, name: baseName(path), folder: [path.split('/').slice(0, -1).join('/'), title].filter(Boolean).join(' · ') }))
  })
  return (
    <UnsavedFilesDialog
      files={files ?? null}
      onSaveAll={async () => {
        const saved = await Promise.all(asked!.sessions.map(({ sessionId }) => sessionFiles(sessionId).saveAll()))
        return saved.every(Boolean)
      }}
      onNotSaved={() => {
        const [left] = unsavedFiles(asked!.sessions.map((s) => s.sessionId))
        asked!.settle(false)
        if (left) onShow(left.sessionId, left.paths[0])
      }}
      onDiscard={() => {
        for (const { sessionId } of asked!.sessions) sessionFiles(sessionId).discard()
        asked!.settle(true)
      }}
      onCancel={() => asked!.settle(false)}
      onSaved={() => asked!.settle(true)}
    />
  )
}
