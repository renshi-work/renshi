import { describe, expect, it } from 'vitest'
import { withoutUrlSecrets } from './url-secrets'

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
