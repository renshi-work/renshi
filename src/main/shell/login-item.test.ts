import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const os = vi.hoisted(() => ({ isMac: false, isWindows: false, isLinux: false }))
const login = vi.hoisted(() => ({ now: { openAtLogin: false, wasOpenedAtLogin: false, status: 'not-registered' }, asked: [] as unknown[], set: [] as unknown[] }))
vi.mock('../platform', () => ({
  get isMac() {
    return os.isMac
  },
  get isLinux() {
    return os.isLinux
  }
}))
vi.mock('electron', () => ({
  app: {
    getLoginItemSettings: (options?: unknown) => (login.asked.push(options), login.now),
    setLoginItemSettings: (settings: unknown) => login.set.push(settings)
  }
}))
const { AT_LOGIN, autostartEntry, autostartFile, autostartProgram, followLoginSetting, openedAtLogin, startsAtLogin } = await import('./login-item')

const root = mkdtempSync(join(tmpdir(), 'renshi-login-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
beforeEach(() => {
  Object.assign(os, { isMac: false, isWindows: false, isLinux: false })
  login.now = { openAtLogin: false, wasOpenedAtLogin: false, status: 'not-registered' }
  login.asked.length = login.set.length = 0
  vi.unstubAllEnvs()
})

/** The setting, followed from a launch. */
function follow(on: boolean, packaged = true) {
  let change = () => {}
  followLoginSetting({ packaged, on: () => on, onChange: (listener) => void (change = listener) })
  return (value: boolean) => {
    on = value
    change()
  }
}

describe('the Linux autostart file', () => {
  it('is in the autostart folder, wherever the user keeps it', () => {
    expect(autostartFile({}, '/home/ann')).toBe(join('/home/ann', '.config', 'autostart', 'renshi.desktop'))
    expect(autostartFile({ XDG_CONFIG_HOME: '/data/config' }, '/home/ann')).toBe(join('/data/config', 'autostart', 'renshi.desktop'))
    expect(autostartFile({ XDG_CONFIG_HOME: 'config' }, '/home/ann')).toBe(join('/home/ann', '.config', 'autostart', 'renshi.desktop'))
  })

  it('starts the AppImage, or the installed program', () => {
    expect(autostartProgram({ APPIMAGE: '/home/ann/Renshi.AppImage', APPDIR: '/tmp/.mount_x' }, '/tmp/.mount_x/renshi')).toBe('/home/ann/Renshi.AppImage')
    // Started from the terminal of another app's AppImage.
    expect(autostartProgram({ APPIMAGE: '/home/ann/Editor.AppImage', APPDIR: '/tmp/.mount_e' }, '/opt/Renshi/renshi')).toBe('/opt/Renshi/renshi')
    expect(autostartProgram({}, '/opt/Renshi/renshi')).toBe('/opt/Renshi/renshi')
  })

  it('says it was started at login, and quotes the path as desktop files want it', () => {
    expect(autostartEntry('/opt/Renshi/renshi')).toBe(
      '[Desktop Entry]\nType=Application\nName=Renshi\nExec="/opt/Renshi/renshi" --opened-at-login\nTryExec=/opt/Renshi/renshi\nTerminal=false\n'
    )
    expect(autostartEntry('/home/ann/My apps/100%/a$b"c.AppImage')).toContain('Exec="/home/ann/My apps/100%%/a\\\\$b\\\\"c.AppImage" --opened-at-login\n')
    expect(startsAtLogin(autostartEntry('/a b/renshi'), '/a b/renshi')).toBe(true)
    expect(startsAtLogin(autostartEntry('/a b/renshi'), '/c/renshi')).toBe(false)
  })

  it('is written with the setting and removed with it; what the desktop wrote in it stays', () => {
    os.isLinux = true
    vi.stubEnv('XDG_CONFIG_HOME', root)
    vi.stubEnv('APPIMAGE', '/home/ann/Renshi.AppImage')
    vi.stubEnv('APPDIR', dirname(process.execPath))
    const file = autostartFile(process.env, '/')
    const set = follow(false)
    expect(() => readFileSync(file)).toThrow()
    set(true)
    expect(readFileSync(file, 'utf8')).toBe(autostartEntry('/home/ann/Renshi.AppImage'))
    const disabled = `${readFileSync(file, 'utf8')}X-GNOME-Autostart-enabled=false\n`
    writeFileSync(file, disabled)
    follow(true)
    expect(readFileSync(file, 'utf8')).toBe(disabled)
    vi.stubEnv('APPIMAGE', '/opt/Renshi.AppImage')
    vi.stubEnv('APPDIR', dirname(process.execPath))
    follow(true)
    expect(readFileSync(file, 'utf8')).toBe(autostartEntry('/opt/Renshi.AppImage'))
    set(false)
    expect(() => readFileSync(file)).toThrow()
    expect(login.set).toEqual([])
  })
})

describe('macOS and Windows', () => {
  it('Windows starts it with the argument, and is asked with it', () => {
    const set = follow(false)
    expect(login.set).toEqual([])
    set(true)
    set(true)
    expect(login.asked).toEqual([{ args: [AT_LOGIN] }])
    expect(login.set).toEqual([{ args: [AT_LOGIN], openAtLogin: true }])
  })

  it('macOS takes no argument; registered already, or turned off in its settings, it is left alone', () => {
    os.isMac = true
    follow(true)
    expect(login.set).toEqual([{ openAtLogin: true }])
    login.now.openAtLogin = true
    follow(true)
    Object.assign(login.now, { openAtLogin: false, status: 'requires-approval' })
    follow(true)
    expect(login.set).toHaveLength(1)
  })

  it('an unpackaged build registers nothing', () => {
    follow(true, false)(true)
    expect(login.set).toEqual([])
  })
})

it('knows a launch at login by its argument, or from macOS', () => {
  expect(openedAtLogin(['renshi', AT_LOGIN])).toBe(true)
  login.now.wasOpenedAtLogin = true
  expect(openedAtLogin(['renshi'])).toBe(false)
  os.isMac = true
  expect(openedAtLogin(['renshi'])).toBe(true)
})
