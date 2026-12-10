import { describe, expect, it } from 'vitest'
import { appAsset } from './modules'

describe('appAsset', () => {
  it("names the app's file on the page's own origin, never the kit's that the importing module came from", () => {
    expect(appAsset('app.js', 'b 1', 'renshi-app://abc.apps.renshi/frame.html?theme=dark')).toBe('renshi-app://abc.apps.renshi/app.js?build=b%201')
  })
})
