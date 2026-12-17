import { existsSync, mkdirSync, readdirSync, realpathSync, rmdirSync, rmSync, symlinkSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { containedPath } from '../../../../main/platform'

/**
 * How a server.ts below `system` writes in a session's files. Node's permission model takes the folders a child may
 * write in when it starts, but sessions come and go while it runs. So the child may write in one folder of links beside
 * its data folder, `<app-data>/.sessions/<holder>/`, and each session it is given gets a link there (a junction on
 * Windows) to the app's own folder in that session's files (`appSessionFilesDir`): Node follows a link from a folder it
 * may write in. That link is the `filesDir` server.ts gets. Plain Node, no Electron.
 */

const LINKS = '.sessions'

/** The folder of a holder's links, beside its data folder `data`. */
export const sessionLinks = (data: string) => join(dirname(data), LINKS, basename(data))

/**
 * The link to `folder`, the app's own folder in a session's files (`files`), made when it is not there or leads
 * elsewhere. Refused when that folder leads out of the session's files: it is what runs in the session that could have
 * made it a link, and this one is followed by a child that may write nowhere else.
 */
export function sessionLink(data: string, session: string, folder: string, files: string): string {
  if (!/^[\w-]+$/.test(session)) throw new Error('Not a session id.')
  if (!containedPath(files, folder, { real: true })) throw new Error("The app's folder in this session's files leads out of them.")
  const real = realpathSync(folder)
  const dir = sessionLinks(data)
  mkdirSync(dir, { recursive: true })
  const link = join(dir, session)
  for (let tries = 0; ; tries++) {
    if (leadsTo(link) === real) return link
    // A link only: never what it leads to.
    rmSync(link, { force: true })
    try {
      symlinkSync(real, link, 'junction')
      return link
    } catch (err) {
      // Another call made it meanwhile: looked at again.
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST' || tries > 2) throw err
    }
  }
}

function leadsTo(link: string): string | undefined {
  try {
    return realpathSync(link)
  } catch {
    return undefined
  }
}

/** A session is gone: every holder's link to it in `root`, the folder of the apps' data. */
export function dropSessionLinks(root: string, session: string) {
  const all = join(root, LINKS)
  for (const holder of existsSync(all) ? readdirSync(all) : []) {
    const dir = join(all, holder)
    rmSync(join(dir, session), { force: true })
    dropIfEmpty(dir)
  }
}

/** A holder's data is gone: its links, never what they lead to. */
export function dropHolderLinks(data: string) {
  const dir = sessionLinks(data)
  if (!existsSync(dir)) return
  for (const link of readdirSync(dir)) rmSync(join(dir, link), { force: true })
  dropIfEmpty(dir)
}

function dropIfEmpty(dir: string) {
  try {
    if (!readdirSync(dir).length) rmdirSync(dir)
  } catch {
    // Gone already, or a link made meanwhile.
  }
}
