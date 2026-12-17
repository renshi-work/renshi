import { Menu, nativeImage, Tray } from 'electron'
import { isWindows } from '../platform'

/** The icon's size at 100 %: the notification area's on Windows, the panel's on Linux. */
const SIZE = isWindows ? 16 : 22

export interface TrayHost {
  /** Whether the icon is to be there now (never on macOS, whose Dock brings the window back). */
  wanted(): boolean
  /** A picture of the app's icon, any size. */
  icon: string
  open(): void
  quit(): void
}

/** The app's icon at the tray's size, sharp on a 200 % screen too. */
function trayIcon(file: string) {
  const source = nativeImage.createFromPath(file)
  const icon = nativeImage.createEmpty()
  for (const scaleFactor of [1, 2]) {
    const side = SIZE * scaleFactor
    icon.addRepresentation({ scaleFactor, width: side, height: side, buffer: source.resize({ width: side, height: side, quality: 'best' }).toPNG() })
  }
  return icon
}

/** Renshi's icon in the system tray (Windows, Linux), the way back to a hidden window. `sync` puts it there or takes it away. */
export function createTray(host: TrayHost): { sync(): void } {
  let tray: Tray | null = null
  return {
    sync() {
      const wanted = host.wanted()
      if (wanted === !!tray) return
      if (!wanted) {
        tray?.destroy()
        tray = null
        return
      }
      tray = new Tray(trayIcon(host.icon))
      tray.setToolTip('Renshi')
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Open Renshi', click: () => host.open() },
          { label: 'Quit Renshi', click: () => host.quit() }
        ])
      )
      tray.on('click', () => host.open())
    }
  }
}
