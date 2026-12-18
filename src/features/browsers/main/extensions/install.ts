import type { ExtensionFrom, ExtensionId, ExtensionView, PreparedExtension } from '../../shared'
import type { ExtensionParts } from './parts'
import type { ExtensionsHost } from './types'

const NOT_YET = 'Adding extensions is not built yet.'

/**
 * Wave 1, task B (docs/architecture/browser-extensions-plan.md): an identity's extensions on disk and in settings.
 * Reads one before it is added (a store link downloaded as a CRX3, checked and unpacked; a folder read), asks through
 * the window (`consent`, or the caller of `prepare`), adds it (`extension.save`), updates store ones silently but one
 * that asks for more (it waits, off), reloads unpacked ones, removes them with their data. Sets the Chrome Web Store up
 * on identity partitions (its own "Add to Chrome", through electron-chrome-web-store) and Private ones (6b).
 */
export class ExtensionInstaller {
  constructor(
    private host: ExtensionsHost,
    private parts: ExtensionParts
  ) {}

  /** The identity's extensions for Settings. Until built: the records of settings, nothing read from their files. */
  async list(identity: string): Promise<ExtensionView[]> {
    void this.parts
    const extensions = this.host.settings().browserIdentities.find((i) => i.id === identity)?.extensions ?? []
    return extensions.map(({ granted: _granted, ...e }) => ({
      ...e,
      status: e.pendingUpdate ? 'update-waits' : e.off ? 'off' : 'on',
      can: [],
      gaps: [],
      popup: false,
      options: false
    }))
  }

  async prepare(identity: string, from: ExtensionFrom): Promise<PreparedExtension | null> {
    void identity
    void from
    throw new Error(NOT_YET)
  }

  async install(token: string, options: { agents?: boolean } = {}): Promise<void> {
    void token
    void options
    throw new Error(NOT_YET)
  }

  async cancel(token: string): Promise<void> {
    void token
  }

  async remove(identity: string, id: ExtensionId): Promise<void> {
    void identity
    void id
    throw new Error(NOT_YET)
  }

  async reload(identity: string, id: ExtensionId): Promise<void> {
    void identity
    void id
    throw new Error(NOT_YET)
  }

  async checkUpdate(identity: string, id: ExtensionId): Promise<string> {
    void identity
    void id
    throw new Error(NOT_YET)
  }

  async review(identity: string, id: ExtensionId): Promise<PreparedExtension> {
    void identity
    void id
    throw new Error(NOT_YET)
  }

  /** The folders the runtime loads for the identity: its extensions neither off nor waiting for a review. */
  loadable(identity: string): { id: ExtensionId; path: string }[] {
    void identity
    return []
  }

  /**
   * The Chrome Web Store's own "Add to Chrome" on a partition, before any of its pages loads: an identity's asks the
   * window (`consent`); a Private one's (`identity` null) answers that it has none (`privateStore`, 6b).
   */
  setUpStore(identity: string | null, partition: string) {
    void identity
    void partition
  }

  /** Deleted identities: their extensions' files go (their partition is cleared by `WindowBrowsers`). */
  identitiesGone(ids: string[]) {
    void ids
  }
}
