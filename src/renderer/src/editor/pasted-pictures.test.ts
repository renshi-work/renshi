import { describe, expect, it } from 'vitest'
import { pastedPictures, picturePath } from './pasted-pictures'

const PNG = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array.from({ length: 300 }, () => 0)))

describe("a paste's pictures", () => {
  it('those in the markup itself are copied from their bytes, under the description they have', () => {
    const { html, adding, lost } = pastedPictures(`<p>Hi<img alt="Chart" src="data:image/png;base64,\n${PNG}"></p>`)
    // Kept at its own address meanwhile, the one the document writes: no placeholder address ever reaches the file.
    expect(html).toBe(`<p>Hi<img alt="Chart" data-renshi-pasting src="data:image/png;base64,${PNG}"></p>`)
    expect(lost).toBe(0)
    expect(adding).toHaveLength(1)
    const [{ src, media, web }] = adding
    expect([src, web, 'name' in media && media.name]).toEqual([`data:image/png;base64,${PNG}`, false, 'Chart.png'])
    expect('data' in media && [...media.data.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
  })

  it("Word's and Outlook's temp files are read from the disk, by their path", () => {
    const word = 'file:///C:/Users/me/AppData/Local/Temp/msohtmlclip1/01/clip_image001.png'
    const { html, adding } = pastedPictures(`<img src="${word}"><img src='file:///var/folders/x/My%20shot.JPG'><img src="${word}">`)
    expect(html).toBe(`<img src="${word}"><img src="file:///var/folders/x/My%20shot.JPG"><img src="${word}">`)
    // Main takes them only from a temp folder (`pasted`).
    expect(adding.map((a) => a.media)).toEqual([
      { path: 'C:/Users/me/AppData/Local/Temp/msohtmlclip1/01/clip_image001.png', pasted: true },
      { path: '/var/folders/x/My shot.JPG', pasted: true }
    ])
  })

  it('a file that is not a picture, or of another computer, is never read', () => {
    const refused = ['file:///etc/passwd', 'file:///home/me/.ssh/id_rsa', 'file://server/share/a.png', 'file:////server/share/a.png', 'file://///server/share/a.png', 'file:///%5C%5Cserver%5Cshare%5Ca.png', 'file:///C://server/a.png', 'file:///a.svg', 'file:///a%00.png']
    expect(refused.map(picturePath)).toEqual(refused.map(() => null))
    expect(picturePath('file://localhost/tmp/a.gif')).toBe('/tmp/a.gif')
    const { html, adding, lost } = pastedPictures('<img src="file:///etc/passwd"><img src="file://server/share/a.png">')
    expect([html, adding, lost]).toEqual(['', [], 2])
  })

  it('those of an https site keep their address, each downloaded once; an http one stays a link', () => {
    const { html, adding } = pastedPictures('<img src="https://x.io/a.png?s=1&amp;t=2" srcset="https://x.io/a@2x.png 2x"><img src="https://x.io/a.png?s=1&amp;t=2"><img src="http://192.168.1.1/cgi?x=1">')
    expect(html).toBe('<img src="https://x.io/a.png?s=1&amp;t=2"><img src="https://x.io/a.png?s=1&amp;t=2"><img src="http://192.168.1.1/cgi?x=1">')
    expect(adding).toEqual([{ src: 'https://x.io/a.png?s=1&t=2', media: { url: 'https://x.io/a.png?s=1&t=2', pasted: true }, web: true }])
  })

  it('tracking pixels and spacers are left out, not counted', () => {
    const html = [
      '<img src="https://t.mail.io/open.gif" width="1" height="1">',
      '<img src="https://t.mail.io/o" style="width:1px;height:1px">',
      '<img src="https://t.mail.io/o2" style="display: none">',
      '<img src="data:image/gif;base64,R0lGODlh">',
      '<img src="https://x.io/logo.png" width="120">'
    ].join('')
    const out = pastedPictures(html)
    expect(out.html).toBe('<img src="https://x.io/logo.png" width="120">')
    expect([out.adding.map((a) => a.src), out.lost]).toEqual([['https://x.io/logo.png'], 0])
  })

  it("Outlook's inline pictures (blob:, cid:) can never come: taken out and counted; ours and the document's own stay", () => {
    const ours = `<img src="data:image/png;base64,${PNG}" data-renshi-media="<img src=a.png>">`
    const html = `<p>x<img alt="a > b" src='blob:https://outlook.office.com/1'><IMG SRC=cid:image001.png@01DA>${ours}<img src="media/b.png"><img src="data:text/plain;base64,${PNG}"></p>`
    const out = pastedPictures(html)
    expect(out.html).toBe(`<p>x${ours}<img src="media/b.png"></p>`)
    expect([out.adding, out.lost]).toEqual([[], 3])
    // A paragraph that held only those goes with them.
    expect(pastedPictures('<p>a</p><p><img src="cid:1"> <img src="cid:2"></p><p><img src="cid:3">b</p>').html).toBe('<p>a</p><p>b</p>')
    const broken = pastedPictures(`<img src="data:image/png,${'x'.repeat(300)}">`)
    expect([broken.html, broken.lost]).toEqual(['', 1])
  })
})
