import { systemClient } from '@/lib/clients'

/*
 * ⌘S / Ctrl+S is a menu item, so it works wherever the focus is and reaches a page in the embedded browser when no file
 * is on screen: the page of a file saved by hand registers here while it shows, which turns the item on.
 */

const hosts: (() => void)[] = []

const tell = () => systemClient.setSaveAvailable(hosts.length > 0)

export function registerSaveHost(save: () => void): () => void {
  hosts.push(save)
  tell()
  return () => {
    hosts.splice(hosts.indexOf(save), 1)
    tell()
  }
}

/** File › Save: the file on screen, the one shown last. */
export const saveOpenFile = () => hosts.at(-1)?.()

export const canSaveFile = () => hosts.length > 0
