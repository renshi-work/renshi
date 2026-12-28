import { defineContract } from '../../../shared/ipc-contract'
import type { CodexPluginsCalls } from './types'

export type * from './types'

export const codexPluginsContract = defineContract<CodexPluginsCalls>('codexPlugins', {
  calls: { list: 'invoke', attach: 'invoke' }
})
export { isPluginRef, pluginRefSharedKind } from './kind'
