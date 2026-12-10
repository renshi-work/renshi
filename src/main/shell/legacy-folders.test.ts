import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { LEGACY_NAMES } from '../../shared/core/legacy-names'
import { dataFolderInUse, hasAppData, mayMoveOutsideDataFolder, moveDataFolder, moveUserApps, renameIdentityPartitions, runLegacyMoves } from './legacy-folders'

const OLD = LEGACY_NAMES.slug
const [PREVIOUS, FIRST] = LEGACY_NAMES.dataFolders
const temp = () => mkdtempSync(join(tmpdir(), 'renshi-legacy-folders-'))

function write(path: string, text = '{}') {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
}

describe('moveDataFolder', () => {
  const setup = () => {
    const appData = temp()
    const current = join(appData, 'Renshi')
    // Electron makes the new folder before any of our code runs, and Chromium may have put caches in it.
    write(join(current, 'Cache', 'data_0'), 'cache')
    return { appData, current }
  }

  it('moves the previous data folder over, Local State and partitions with it', () => {
    const { appData, current } = setup()
    write(join(appData, PREVIOUS!, 'settings.json'), '{"theme":"dark"}')
    write(join(appData, PREVIOUS!, 'Local State'), '{"os_crypt":{}}')
    write(join(appData, PREVIOUS!, 'Partitions', `${OLD}-identity-a`, 'Cookies'), 'c')

    expect(moveDataFolder({ appData, current, isDefault: true })).toEqual({ moved: join(appData, PREVIOUS!) })
    expect(readFileSync(join(current, 'settings.json'), 'utf8')).toBe('{"theme":"dark"}')
    expect(existsSync(join(current, 'Local State'))).toBe(true)
    expect(existsSync(join(current, 'Partitions', `${OLD}-identity-a`, 'Cookies'))).toBe(true)
    expect(existsSync(join(current, 'Cache'))).toBe(false)
    expect(existsSync(join(appData, PREVIOUS!))).toBe(false)
  })

  it('takes the first name too, when it is the only one holding data', () => {
    const { appData, current } = setup()
    write(join(appData, FIRST!, 'projects.json'), '[]')
    mkdirSync(join(appData, PREVIOUS!)) // made by a launch that skipped the move: no app data
    expect(moveDataFolder({ appData, current, isDefault: true })).toEqual({ moved: join(appData, FIRST!) })
    expect(existsSync(join(current, 'projects.json'))).toBe(true)
  })

  it('prefers the previous name when both hold data, and leaves the other alone', () => {
    const { appData, current } = setup()
    write(join(appData, FIRST!, 'settings.json'), '"first"')
    write(join(appData, PREVIOUS!, 'sessions', 's1.json'), '"previous"')
    moveDataFolder({ appData, current, isDefault: true })
    expect(readFileSync(join(current, 'sessions', 's1.json'), 'utf8')).toBe('"previous"')
    expect(readFileSync(join(appData, FIRST!, 'settings.json'), 'utf8')).toBe('"first"')
  })

  it('does nothing once the new folder holds app data, so it runs at every launch', () => {
    const { appData, current } = setup()
    write(join(current, 'settings.json'), '"new"')
    write(join(appData, PREVIOUS!, 'settings.json'), '"old"')
    expect(moveDataFolder({ appData, current, isDefault: true })).toBeUndefined()
    expect(readFileSync(join(current, 'settings.json'), 'utf8')).toBe('"new"')
    expect(existsSync(join(appData, PREVIOUS!, 'settings.json'))).toBe(true)
  })

  it('never moves into a folder given with --user-data-dir', () => {
    const { appData, current } = setup()
    write(join(appData, PREVIOUS!, 'settings.json'))
    expect(moveDataFolder({ appData, current, isDefault: false })).toBeUndefined()
    expect(existsSync(join(appData, PREVIOUS!, 'settings.json'))).toBe(true)
  })

  it('logs and leaves things as they are when the move fails', () => {
    const appData = temp()
    write(join(appData, PREVIOUS!, 'settings.json'))
    const log = vi.fn()
    // The new folder's parent does not exist: the rename fails.
    const current = join(appData, 'missing', 'Renshi')
    expect(moveDataFolder({ appData, current, isDefault: true, log })).toBeUndefined()
    expect(log).toHaveBeenCalled()
    expect(existsSync(join(appData, PREVIOUS!, 'settings.json'))).toBe(true)
  })

  it('leaves the folder where it is while the earlier app has it open', () => {
    const { appData, current } = setup()
    write(join(appData, PREVIOUS!, 'settings.json'), '"old"')
    const inUse = vi.fn(() => true)
    expect(moveDataFolder({ appData, current, isDefault: true, inUse })).toEqual({ inUse: join(appData, PREVIOUS!) })
    expect(inUse).toHaveBeenCalledWith(join(appData, PREVIOUS!))
    expect(existsSync(join(appData, PREVIOUS!, 'settings.json'))).toBe(true)
    expect(existsSync(join(current, 'settings.json'))).toBe(false)
  })

  it('on Windows, a rename refused for another reason than a lock is only logged', () => {
    const appData = temp()
    write(join(appData, PREVIOUS!, 'settings.json'))
    const log = vi.fn()
    // A file where the new folder's parent would be: the rename fails, here with ENOTDIR, not a lock.
    write(join(appData, 'blocked'), 'x')
    const current = join(appData, 'blocked', 'Renshi')
    expect(moveDataFolder({ appData, current, isDefault: true, log, inUse: () => false, windows: true })).toBeUndefined()
    expect(log).toHaveBeenCalled()
  })

  it('reads app data as settings, projects or a session', () => {
    const dir = temp()
    expect(hasAppData(dir)).toBe(false)
    mkdirSync(join(dir, 'sessions'))
    expect(hasAppData(dir)).toBe(false)
    write(join(dir, 'sessions', 'a.json'))
    expect(hasAppData(dir)).toBe(true)
  })
})

describe('dataFolderInUse', () => {
  const lockTo = (dir: string, target: string) => {
    mkdirSync(dir, { recursive: true })
    symlinkSync(target, join(dir, 'SingletonLock'))
  }
  const none = () => []

  it('reads Chromium’s SingletonLock: open while its pid lives on this host', () => {
    const dir = join(temp(), PREVIOUS!)
    lockTo(dir, 'my-mac.local-4242')
    expect(dataFolderInUse(dir, { windows: false, host: 'my-mac.local', alive: (pid) => pid === 4242, processes: none })).toBe(true)
    // A lock left by a crash, or by another computer sharing the folder.
    expect(dataFolderInUse(dir, { windows: false, host: 'my-mac.local', alive: () => false, processes: none })).toBe(false)
    expect(dataFolderInUse(dir, { windows: false, host: 'other', alive: () => true, processes: none })).toBe(false)
  })

  it('without a lock (macOS), finds a process started on that data folder, not on one whose name starts the same', () => {
    const dir = join(temp(), 'Application Support', PREVIOUS!)
    mkdirSync(dir, { recursive: true })
    const helper = (folder: string) => `/Applications/X.app/Helper --type=gpu-process --user-data-dir=${folder} --shared-files`
    expect(dataFolderInUse(dir, { windows: false, processes: () => ['/sbin/launchd', helper(dir)] })).toBe(true)
    expect(dataFolderInUse(dir, { windows: false, processes: () => [`/x --user-data-dir=${dir}`] })).toBe(true)
    expect(dataFolderInUse(dir, { windows: false, processes: () => [helper(`${dir} Backup`), helper(`${dir}2`)] })).toBe(false)
    expect(dataFolderInUse(dir, { windows: false, processes: none })).toBe(false)
  })

  it('on Windows, reads the lockfile: open only when it cannot be opened', () => {
    const dir = temp()
    expect(dataFolderInUse(dir, { windows: true })).toBe(false)
    write(join(dir, 'lockfile'), '')
    expect(dataFolderInUse(dir, { windows: true })).toBe(false)
  })
})

describe('renameIdentityPartitions', () => {
  it('gives the identities’ partitions the new name and keeps the ones saved in sessions', () => {
    const data = temp()
    const partitions = join(data, 'Partitions')
    write(join(partitions, `${OLD}-identity-1`, 'Cookies'), 'one')
    write(join(partitions, `${OLD}-identity-2`, 'Cookies'), 'two')
    write(join(partitions, `${OLD}-session-chat`, 'Cookies'))
    write(join(partitions, 'oc-session', 'Cookies'))
    // Already there under the new name (an identity opened in Renshi before): left as it is, the old one too.
    write(join(partitions, 'renshi-identity-2', 'Cookies'), 'new')

    expect(renameIdentityPartitions(data)).toBe(1)
    expect(readdirSync(partitions).sort()).toEqual([`${OLD}-identity-2`, `${OLD}-session-chat`, 'oc-session', 'renshi-identity-1', 'renshi-identity-2'].sort())
    expect(readFileSync(join(partitions, 'renshi-identity-1', 'Cookies'), 'utf8')).toBe('one')
    expect(readFileSync(join(partitions, 'renshi-identity-2', 'Cookies'), 'utf8')).toBe('new')
    expect(renameIdentityPartitions(data)).toBe(0)
  })

  it('does nothing without a Partitions folder', () => {
    expect(renameIdentityPartitions(temp())).toBe(0)
  })
})

describe('moveUserApps', () => {
  it('moves the apps folder and leaves separate copies and clones where they are', () => {
    const home = temp()
    write(join(home, OLD, 'apps', 'you', 'board', 'package.json'))
    write(join(home, OLD, 'apps', 'you', 'board', '.git', 'HEAD'), 'ref: refs/heads/main\n')
    write(join(home, OLD, 'workspaces', 'shop', 'session-1', '.git'), 'gitdir: /x\n')
    write(join(home, OLD, 'repos', 'shop', 'README.md'))

    expect(moveUserApps(home)).toBe(true)
    expect(existsSync(join(home, 'renshi', 'apps', 'you', 'board', '.git', 'HEAD'))).toBe(true)
    expect(existsSync(join(home, OLD, 'apps'))).toBe(false)
    expect(existsSync(join(home, OLD, 'workspaces', 'shop', 'session-1', '.git'))).toBe(true)
    expect(existsSync(join(home, OLD, 'repos', 'shop', 'README.md'))).toBe(true)
    expect(moveUserApps(home)).toBe(false)
  })

  it('leaves both alone when the new apps folder exists already', () => {
    const home = temp()
    write(join(home, OLD, 'apps', 'you', 'a', 'package.json'))
    write(join(home, 'renshi', 'apps', 'you', 'b', 'package.json'))
    expect(moveUserApps(home)).toBe(false)
    expect(existsSync(join(home, OLD, 'apps', 'you', 'a', 'package.json'))).toBe(true)
  })

  it('puts nothing in a ~/renshi that is a git repository (someone’s clone)', () => {
    const home = temp()
    write(join(home, OLD, 'apps', 'you', 'a', 'package.json'))
    write(join(home, 'renshi', '.git', 'HEAD'), 'ref: refs/heads/main\n')
    expect(moveUserApps(home)).toBe(false)
    expect(existsSync(join(home, 'renshi', 'apps'))).toBe(false)
    expect(existsSync(join(home, OLD, 'apps', 'you', 'a', 'package.json'))).toBe(true)
  })

  it('leaves a linked apps folder and an overridden one alone', () => {
    const home = temp()
    const elsewhere = temp()
    mkdirSync(join(home, OLD))
    symlinkSync(elsewhere, join(home, OLD, 'apps'), 'junction')
    expect(moveUserApps(home)).toBe(false)
    const other = temp()
    write(join(other, OLD, 'apps', 'you', 'a', 'package.json'))
    expect(moveUserApps(other, { overridden: true })).toBe(false)
  })
})

describe('runLegacyMoves', () => {
  const launch = (defaultFolder: boolean, legacyOpen = false) => {
    const appData = temp()
    const home = temp()
    const userData = join(appData, defaultFolder ? 'Renshi' : 'smoke-data')
    mkdirSync(userData)
    write(join(appData, PREVIOUS!, 'settings.json'))
    write(join(home, OLD, 'apps', 'you', 'board', 'package.json'))
    const paths = { appData, userData, sessionData: userData, defaultUserData: join(appData, 'Renshi'), home, appsOverridden: false }
    const result = runLegacyMoves(paths, undefined, () => legacyOpen)
    return { appData, home, userData, result }
  }

  it('moves nothing and stops the launch while the earlier app is open', () => {
    const { appData, home, userData, result } = launch(true, true)
    expect(result).toEqual({ legacyAppOpen: true })
    expect(existsSync(join(appData, PREVIOUS!, 'settings.json'))).toBe(true)
    expect(existsSync(join(userData, 'settings.json'))).toBe(false)
    expect(existsSync(join(home, OLD, 'apps', 'you', 'board', 'package.json'))).toBe(true)
    expect(existsSync(join(home, 'renshi'))).toBe(false)
    expect(mayMoveOutsideDataFolder()).toBe(false)
  })

  it('moves the data folder and the apps folder on the default data folder', () => {
    const { home, userData, result } = launch(true)
    expect(result).toEqual({ legacyAppOpen: false })
    expect(existsSync(join(userData, 'settings.json'))).toBe(true)
    expect(existsSync(join(home, 'renshi', 'apps', 'you', 'board', 'package.json'))).toBe(true)
    expect(mayMoveOutsideDataFolder()).toBe(true)
  })

  // `pnpm smoke` runs on a throwaway --user-data-dir: it once moved the user's real ~/<old>/apps.
  it('touches nothing outside a data folder given with --user-data-dir', () => {
    const { appData, home } = launch(false)
    expect(existsSync(join(appData, PREVIOUS!, 'settings.json'))).toBe(true)
    expect(existsSync(join(home, OLD, 'apps', 'you', 'board', 'package.json'))).toBe(true)
    expect(existsSync(join(home, 'renshi'))).toBe(false)
    expect(mayMoveOutsideDataFolder()).toBe(false)
  })
})
