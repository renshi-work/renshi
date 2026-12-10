import { describe, expect, it } from 'vitest'
import { maskUrlSecrets, withoutUrlSecrets } from './url-secrets'

describe('withoutUrlSecrets', () => {
  it('drops credential parameters from the query and a query-like fragment', () => {
    expect(withoutUrlSecrets('https://app.test/cb?code=X&state=Y&tab=2#access_token=Z')).toBe('https://app.test/cb?state=Y&tab=2')
    expect(withoutUrlSecrets('https://s3.test/f.png?X-Amz-Signature=abc&X-Amz-Credential=k&v=1')).toBe('https://s3.test/f.png?v=1')
    expect(withoutUrlSecrets('https://app.test/?Token=abc')).toBe('https://app.test/')
    expect(withoutUrlSecrets('https://app.test/#id_token=a&scope=openid')).toBe('https://app.test/#scope=openid')
  })

  it('keeps a code that is not an OAuth callback’s, and leaves other URLs exactly as they were', () => {
    expect(withoutUrlSecrets('https://shop.test/?code=FR')).toBe('https://shop.test/?code=FR')
    expect(withoutUrlSecrets('https://shop.test/a%20b?q=a+b&x=%2F#section-2')).toBe('https://shop.test/a%20b?q=a+b&x=%2F#section-2')
    expect(withoutUrlSecrets('not a url')).toBe('not a url')
  })
})

describe('maskUrlSecrets', () => {
  it('masks the values of credential parameters wherever a query appears in text', () => {
    expect(maskUrlSecrets('curl "https://api.test/v1?api_key=abc123&page=2"', '<redacted>')).toBe('curl "https://api.test/v1?api_key=<redacted>&page=2"')
    expect(maskUrlSecrets('GET /cb?code=X&state=Y and ?code=FR', '*')).toBe('GET /cb?code=*&state=Y and ?code=FR')
    expect(maskUrlSecrets('see #access_token=Z', '*')).toBe('see #access_token=*')
  })
})
