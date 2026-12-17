import { useState } from 'react'
import { useNavigate } from 'react-router'
import { mcp, showInFolder, useSession } from '@renshi/app'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@renshi/ui'
import { batchPath } from '../paths'
import type { BatchRow, RunRequest } from '../types'
import { askItem, batchItem, type Ask } from './ask'
import { server } from './api'
import { act, useAttach, type Action } from './parts'
import { fileManager } from './when'

const ACTIVE: BatchRow['status'][] = ['waiting', 'starting', 'running']

/** Starts a batch from a page. */
export function useRun() {
  const navigate = useNavigate()
  /** `follow`: open the new batch's page, or with a test's id that test's page in it. */
  return (request: RunRequest, follow: boolean | string = false) =>
    act(async () => {
      const row = await server.run(request)
      if (follow) navigate(batchPath(row.number, typeof follow === 'string' ? follow : undefined))
    }, 'The tests could not start')
}

/**
 * What can be done with a batch: on screen (Ask the agent to fix, Ask why, Run again, Stop), and the rest in its right-click
 * menu and its ⋯, which hold the same list. Delete asks first.
 */
export function useBatchActions(options: { follow?: boolean } = {}) {
  const navigate = useNavigate()
  const attach = useAttach()
  const run = useRun()
  const session = useSession()
  const here = session?.environments.find((e) => e.session)?.name
  const [deleting, setDeleting] = useState<BatchRow | undefined>()

  const read = (b: BatchRow) => mcp.tests.read_test_batch({ batch: b.number })
  const ask = (b: BatchRow, what: Ask) =>
    attach(
      read(b).then(({ view, failures }) => askItem(what, failures, view, here)),
      what === 'fix' ? 'Attached, with what to ask the agent' : 'Attached, with the question'
    )
  const handlers = {
    ask,
    again: (b: BatchRow) => run({ again: b.number }, options.follow),
    failed: (b: BatchRow) => run({ again: b.number, only: 'failed' }, options.follow),
    others: (b: BatchRow) => run({ again: b.number, only: 'not-run' }, options.follow),
    stop: (b: BatchRow) => act(() => mcp.tests.stop_test_batch({ batch: b.number }), 'It could not be stopped'),
    attach: (b: BatchRow) => attach(read(b).then(({ view, failures }) => batchItem(view, failures))),
    output: (b: BatchRow) => navigate(`${batchPath(b.number)}/output`),
    folder: (b: BatchRow) =>
      act(async () => {
        const view = await server.batch(b.number)
        await showInFolder(view.outputFile.replace(/[\\/][^\\/]*$/, ''))
      }),
    remove: (b: BatchRow) => setDeleting(b)
  }

  /** The list of the menu and the ⋯. */
  const actionsOf = (b: BatchRow): Action[] => {
    const h = handlers
    if (b.old) return [{ label: 'Command and output', run: () => h.output(b) }]
    if (ACTIVE.includes(b.status)) {
      return [
        { label: b.status === 'waiting' ? 'Cancel' : 'Stop', run: () => h.stop(b) },
        { label: 'Attach to the message', run: () => h.attach(b), separated: true },
        { label: 'Command and output', run: () => h.output(b) }
      ]
    }
    const failed = b.counts.failed
    const bad = failed > 0 || b.status === 'not-started'
    const others = b.counts.notRun
    return [
      ...(bad ? [{ label: 'Ask the agent to fix', run: () => h.ask(b, 'fix') }, { label: 'Ask why', run: () => h.ask(b, 'why') }] : []),
      { label: b.status === 'not-started' ? 'Try again' : 'Run again', run: () => h.again(b), separated: bad },
      ...(failed && failed < b.counts.total ? [{ label: `Run the ${failed} failed`, run: () => h.failed(b) }] : []),
      ...(others && b.status !== 'not-started' ? [{ label: `Run the ${others} ${others === 1 ? 'other' : 'others'}`, run: () => h.others(b) }] : []),
      { label: 'Attach to the message', run: () => h.attach(b) },
      { label: 'Command and output', run: () => h.output(b), separated: true },
      { label: `Show in ${fileManager()}`, run: () => h.folder(b) },
      { label: 'Delete…', run: () => h.remove(b), destructive: true, separated: true }
    ]
  }

  const dialog = (
    <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(undefined)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete batch {deleting?.number}?</AlertDialogTitle>
          <AlertDialogDescription>Its results, pictures and videos are deleted.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              const b = deleting
              if (!b) return
              act(async () => {
                await server.removeBatch(b.number)
                if (options.follow) navigate('/results')
              }, 'It could not be deleted')
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )

  return { ...handlers, actionsOf, dialog }
}
