import { createStore, useStore } from '@/lib/store'
import type { OpenFiles } from './open-files'
import { UnsavedFilesDialog } from './UnsavedFilesDialog'

/** Files of one set (`keptOpenFiles`) whose unsaved edits something is about to drop. */
export interface UnsavedSet {
  /** The set's: "<tab>:<session id>". */
  key: string
  files: OpenFiles
  ids: string[]
}

interface Question {
  sets: UnsavedSet[]
  settle: (may: boolean) => void
}

const question = createStore<Question | null>(null)

/**
 * Asks about unsaved edits before what holds them goes (a tab, a session, the window, one file). True once they are
 * saved or dropped, or there are none; false when the user stays, or a file could not be saved. A new question takes the
 * place of one still open, which is then a no.
 */
export function askToSave(sets: UnsavedSet[]): Promise<boolean> {
  question.get()?.settle(false)
  const asked = sets.filter(({ ids }) => ids.length > 0)
  if (!asked.length) return Promise.resolve(true)
  return new Promise((resolve) => {
    const mine: Question = {
      sets: asked,
      settle: (may) => {
        if (question.get() === mine) question.set(null)
        resolve(may)
      }
    }
    question.set(mine)
  })
}

const placeOf = (key: string) => {
  const colon = key.indexOf(':')
  return { tab: key.slice(0, colon), sessionId: key.slice(colon + 1) }
}

/** The question `askToSave` asks, over whatever screen shows. */
export function UnsavedQuestion({ sessions, onShow }: {
  /** Their titles say which one a file is in, when the question is about several. */
  sessions: { id: string; title: string }[]
  /** A file could not be saved: it is shown, and its strip says why. `id` is the tab's name for it. */
  onShow: (tab: string, sessionId: string, id: string) => void
}) {
  const asked = useStore(question, (q) => q)
  const several = new Set(asked?.sets.map(({ key }) => placeOf(key).sessionId)).size > 1
  const files = asked?.sets.flatMap(({ key, files, ids }) => {
    const title = several ? sessions.find((s) => s.id === placeOf(key).sessionId)?.title : undefined
    return ids.map((id) => {
      const path = files.nameOf(id).split('/')
      return { id: `${key}\n${id}`, name: path.pop()!, folder: [path.join('/'), title].filter(Boolean).join(' · ') }
    })
  })
  return (
    <UnsavedFilesDialog
      files={files ?? null}
      onSaveAll={async () => {
        const saved = await Promise.all(asked!.sets.map(({ files, ids }) => files.saveAll(ids)))
        return saved.every(Boolean)
      }}
      onNotSaved={() => {
        const left = asked!.sets.find(({ files, ids }) => ids.some((id) => files.get(id)?.dirty))
        asked!.settle(false)
        if (!left) return
        const { tab, sessionId } = placeOf(left.key)
        onShow(tab, sessionId, left.ids.find((id) => left.files.get(id)?.dirty)!)
      }}
      onDiscard={() => {
        for (const { files, ids } of asked!.sets) files.discard(ids)
        asked!.settle(true)
      }}
      onCancel={() => asked!.settle(false)}
      onSaved={() => asked!.settle(true)}
    />
  )
}
