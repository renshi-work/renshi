import { describe, expect, it } from 'vitest'
import { isLocalAddress, isPrivateAddress } from './guards'

describe('addresses on this computer', () => {
  it('are loopback and unspecified ones, in every spelling', () => {
    for (const address of ['127.0.0.1', '127.1.2.3', '0.0.0.0', '::1', '[::1]', '::', '0:0:0:0:0:0:0:1', '::ffff:127.0.0.1', '::ffff:7f00:1']) {
      expect([address, isLocalAddress(address)]).toEqual([address, true])
    }
  })

  it('are not other addresses nor names (a name is checked once resolved)', () => {
    for (const address of ['192.168.1.10', '10.0.0.1', '2001:db8::1', '::ffff:192.168.1.1', 'localhost', '']) {
      expect([address, isLocalAddress(address)]).toEqual([address, false])
    }
  })
})

describe('addresses of this computer or its network (a preview reaches none)', () => {
  it('are loopback, private, link-local and shared ones, in every spelling', () => {
    for (const address of ['127.0.0.1', '::1', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.10', '169.254.169.254', '100.64.0.1', 'fd00::1', 'fe80::1', '::ffff:192.168.1.1', '[fd12::3]']) {
      expect([address, isPrivateAddress(address)]).toEqual([address, true])
    }
  })

  it('are not public addresses nor names', () => {
    for (const address of ['93.184.215.14', '172.32.0.1', '8.8.8.8', '2606:4700::1111', '::ffff:8.8.8.8', 'localhost', '']) {
      expect([address, isPrivateAddress(address)]).toEqual([address, false])
    }
  })
})
