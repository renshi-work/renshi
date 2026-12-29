/**
 * macOS: a generic password read from the login Keychain in Renshi's own process, through the Security framework
 * (koffi, loaded on first use and only here, on macOS). The system's dialog names Renshi, and "Always Allow" adds
 * Renshi's code signature to the item's access list: never a tool another process could run, as
 * `/usr/bin/security` would be.
 */
import type Koffi from 'koffi'
import type { LibraryHandle } from 'koffi'

/** What the Keychain answered for one item. `denied`: Deny, Cancel or no answer; `missing`: no such item. */
export type KeychainAnswer = { kind: 'found'; password: string } | { kind: 'denied' } | { kind: 'missing' }

/** Reads the generic password of `service` and `account` (the system's dialog may show and wait for the person). */
export type KeychainRead = (service: string, account: string) => Promise<KeychainAnswer>

const SECURITY = '/System/Library/Frameworks/Security.framework/Security'
/** OSStatus codes (SecBase.h). */
export const ERR_SEC_ITEM_NOT_FOUND = -25300
export const ERR_SEC_USER_CANCELED = -128
export const ERR_SEC_AUTH_FAILED = -25293

/** The answer for a status of `SecKeychainFindGenericPassword`. */
export function keychainAnswer(status: number, password: () => string): KeychainAnswer {
  if (status === 0) return { kind: 'found', password: password() }
  if (status === ERR_SEC_ITEM_NOT_FOUND) return { kind: 'missing' }
  // errSecUserCanceled, errSecAuthFailed, errSecInteractionNotAllowed and the rest: no key without the person's yes.
  return { kind: 'denied' }
}

type KoffiFunction = ReturnType<LibraryHandle['func']>

interface Security {
  koffi: typeof Koffi
  find: KoffiFunction
  free: KoffiFunction
}

let security: Promise<Security> | undefined

function loadSecurity(): Promise<Security> {
  security ??= import('koffi').then(({ default: koffi }) => {
    const lib = koffi.load(SECURITY)
    const find = lib.func('SecKeychainFindGenericPassword', 'int32', [
      'void *',
      'uint32',
      'const char *',
      'uint32',
      'const char *',
      koffi.out(koffi.pointer('uint32')),
      koffi.out(koffi.pointer('void *')),
      'void *'
    ])
    const free = lib.func('SecKeychainItemFreeContent', 'int32', ['void *', 'void *'])
    return { koffi, find, free }
  })
  return security
}

/**
 * The app's `KeychainRead`. The call runs on koffi's worker thread (`async`): the main process goes on while the
 * system's dialog waits.
 */
export const readKeychain: KeychainRead = async (service, account) => {
  const { koffi, find, free } = await loadSecurity()
  const length: [number] = [0]
  const data: [unknown] = [null]
  const status = await new Promise<number>((resolve, reject) => {
    find.async(null, Buffer.byteLength(service), service, Buffer.byteLength(account), account, length, data, null, (err: unknown, result: number) =>
      err ? reject(err) : resolve(result)
    )
  })
  try {
    return keychainAnswer(status, () => (length[0] && data[0] ? Buffer.from(new Uint8Array(koffi.view(data[0], length[0]))).toString('utf8') : ''))
  } finally {
    if (data[0]) free(null, data[0])
  }
}
