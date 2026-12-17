import type { Project } from '../../../shared/core/projects'
import { createStore, useStore } from '@/lib/store'
import { projectsClient } from '@/lib/clients'

// Projects live in the main process (userData/projects.json); this mirrors them. Main is asked on first use.
let loaded: Promise<void> | undefined
const store = createStore<Project[]>([], (store) => {
  loaded = projectsClient.list().then(store.set)
  projectsClient.on('changed', ({ projects }) => store.set(projects))
})

/** Resolves once the project list is in (the launch splash waits for it). */
export function projectsLoaded(): Promise<void> {
  store.get()
  return loaded!
}

/** The projects now, outside React (a click's handler). */
export const readProjects = (): Project[] => store.get()

export function useProjects(): Project[] {
  return useStore(store, (s) => s)
}
