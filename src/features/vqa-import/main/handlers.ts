import type { Handlers } from '../../../shared/ipc-contract'
import type { VqaImportCalls } from '../shared'
import type { VqaImport } from './import'

/** Main's side of `window.api.vqaImport`. */
export function vqaImportHandlers(vqaImport: VqaImport): Handlers<VqaImportCalls> {
  return {
    firstLaunch: () => vqaImport.firstLaunch(),
    bringOver: () => vqaImport.bringOver(),
    removeOldApp: () => vqaImport.removeOldApp(),
    finish: async () => vqaImport.finish(),
    unreadable: () => vqaImport.unreadable()
  }
}
