import '@sentry/electron/preload'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { DEV_FEEDBACK_CHANNELS, type DevFeedbackApi } from '../features/dev-feedback/shared'
import type { Api } from '../shared/api'
import { CONTRACTS } from '../shared/contracts'
import { contractClients, eventBus } from './contract-client'

const HOME_ARG = '--renshi-home='

// The one `app:event` listener: the contract clients' `on` and the raw `events` stream all hear it through this bus.
const bus = eventBus()

/**
 * `window.api` = the contracts' clients, plus what cannot be a contract call: the home folder main passes on the
 * command line (read synchronously; a sandboxed preload has no `os`), the path of a dropped `File` (only `webUtils`
 * here can read it, and a File cannot cross IPC) and the raw event stream.
 */
const api: Api = {
  ...contractClients(CONTRACTS, bus),
  homeDir: process.argv.find((a) => a.startsWith(HOME_ARG))?.slice(HOME_ARG.length) ?? '',
  // Electron has no File.path any more: the path of a dropped or pasted file comes from here.
  filePath: (file) => webUtils.getPathForFile(file),
  events: (cb) => bus.subscribe(cb)
}

contextBridge.exposeInMainWorld('api', api)

// The development-only UI feedback widget (src/features/dev-feedback).
// The constant condition drops it from production builds.
if (import.meta.env.DEV) {
  const devFeedback: DevFeedbackApi = {
    capture: (rect) => ipcRenderer.invoke(DEV_FEEDBACK_CHANNELS.capture, rect),
    saveImage: (name, png) => ipcRenderer.invoke(DEV_FEEDBACK_CHANNELS.saveImage, name, png),
    saveBatch: (number, markdown) => ipcRenderer.invoke(DEV_FEEDBACK_CHANNELS.saveBatch, number, markdown),
    copy: (text) => ipcRenderer.invoke(DEV_FEEDBACK_CHANNELS.copy, text),
    linearOptions: () => ipcRenderer.invoke(DEV_FEEDBACK_CHANNELS.linearOptions),
    linearConnect: (key) => ipcRenderer.invoke(DEV_FEEDBACK_CHANNELS.linearConnect, key),
    linearPush: (ticket) => ipcRenderer.invoke(DEV_FEEDBACK_CHANNELS.linearPush, ticket)
  }
  contextBridge.exposeInMainWorld('devFeedback', devFeedback)
}
