import { app, nativeImage, shell } from 'electron'

/** What "Open in" needs of Electron: the only file of this feature's main side that imports it. */
export const electronOs = {
  /** The default https handler's app name ("Google Chrome.app", "chrome.exe"): macOS and Windows. */
  defaultBrowserApp: async () => (await app.getApplicationInfoForProtocol('https://')).name,
  /** The default https handler's desktop id ("firefox.desktop"): Linux. */
  defaultBrowserDesktopId: () => app.getApplicationNameForProtocol('https://'),
  /** QuickLook's thumbnail of a file (an app bundle's Dock icon) as a PNG data URL; undefined when empty. */
  async thumbnail(path: string, size: number): Promise<string | undefined> {
    const image = await nativeImage.createThumbnailFromPath(path, { width: size, height: size })
    return image.isEmpty() ? undefined : image.toDataURL()
  },
  /** An executable's own icon as a PNG data URL; undefined when empty. */
  async fileIcon(path: string): Promise<string | undefined> {
    const image = await app.getFileIcon(path, { size: 'large' })
    return image.isEmpty() ? undefined : image.toDataURL()
  },
  /** Opens a folder in the file manager; resolves with an error message, empty when it worked. */
  openPath: (path: string) => shell.openPath(path)
}
