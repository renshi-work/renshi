import { report } from '@/lib/report'
import type { RoutineAllowance, RoutinePatch, RoutineState } from '../shared'
import { routinesClient } from './client'
import { keepDraft, messageDraft, selectRoutine } from './place'

// What the screen asks of main: a refusal is a toast.

export const changeRoutine = (id: string, patch: RoutinePatch) => report(routinesClient.change(id, patch), 'Could not change the routine')

/** The words typed while it saves stay a draft; a refusal keeps them all. */
export const saveMessage = (id: string, message: string) =>
  report(
    routinesClient.change(id, { message }).then(() => messageDraft(id) === message && keepDraft(id, undefined)),
    'Could not save the message'
  )

export const runRoutine = (id: string) => report(routinesClient.run(id), 'Could not run the routine')

export const pauseRoutine = ({ id, name, paused }: RoutineState) =>
  report(routinesClient.setPaused(id, !paused), paused ? `Could not resume “${name}”` : `Could not pause “${name}”`)

/** The copy opens: paused, to be changed first. */
export const duplicateRoutine = (id: string) =>
  report(
    routinesClient.duplicate(id).then((copy) => selectRoutine(copy.id)),
    'Could not duplicate the routine'
  )

export const deleteRoutine = (id: string) =>
  report(
    routinesClient.delete(id).then(() => keepDraft(id, undefined)),
    'Could not delete the routine'
  )

export const disallow = (id: string, allowance: RoutineAllowance) => report(routinesClient.disallow(id, allowance), 'Could not take the permission back')
