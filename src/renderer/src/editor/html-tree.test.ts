import { describe, expect, it } from 'vitest'
import { cleanStyle, htmlTree, sameLayout, signatureInput, signatureOutput, withoutDroppedContent } from './html-tree'

describe('cleanStyle', () => {
  it('keeps the signature list and drops what loads, runs or is not on it', () => {
    expect(cleanStyle('color: #1a73e8; font-size: 12px; position: fixed; background: url(https://x.test/a.png); width: expression(alert(1))')).toBe('color: #1a73e8; font-size: 12px')
    expect(cleanStyle('padding: 0 8px; border-left: 2px solid #ccc; vertical-align: top')).toBe('padding: 0 8px; border-left: 2px solid #ccc; vertical-align: top')
    expect(cleanStyle('color: var(--x); font-family: "Segoe UI", Arial')).toBe('font-family: "Segoe UI", Arial')
    expect(cleanStyle('color: red; font-size: 9px; font-weight: bold', ['color', 'font-size'])).toBe('font-weight: bold')
    expect(cleanStyle(null)).toBe('')
  })

  it('keeps no property that takes a picture, and no value that could load one, however it is written', () => {
    const loads = [
      "border-image: image-set('https://t.example/p.png' 1x) 1",
      "-webkit-border-image: url('https://t.example/p.png') 30",
      "BORDER-IMAGE: IMAGE-SET('https://t.example/p.png' 1x) 1",
      'border-image-source: url(https://t.example/p.png)',
      "border-color: -webkit-image-set('https://t.example/p.png' 1x)",
      'border-left: 10px solid cross-fade(url(a.png), url(b.png), 50%)',
      'border-right: 4px solid image(https://t.example/p.png)',
      'border-bottom: 4px solid element(#x)',
      'border: 4px solid paint(x)',
      "border: 1px solid im\\61ge-set('https://t.example/p.png' 1x)",
      'border: 1px solid \\75rl(https://t.example/p.png)',
      "border: 1px solid image-set/**/('https://t.example/p.png' 1x)",
      'border: 1px /* x */ solid red',
      "border-top: 1px solid 'red'",
      'list-style-type: "→"',
      'list-style-image: url(a.png)',
      'background-image: linear-gradient(red, blue)',
      'font-family: url(https://t.example/f.woff)'
    ]
    for (const style of loads) expect(cleanStyle(`color: red; ${style}`), style).toBe('color: red')
    // The font shorthand's quoted family, as real signatures write it, but no function, address, escape or comment in it.
    for (const style of ['font: 12px url(x.woff)', 'font: 12px "Segoe UI" url(x)', 'font: 12px "a\\62 c"', 'font: 12px /* x */ "Segoe UI"', "font: 12px 'x', image-set('a.png' 1x)", 'font: "Segoe UI"'])
      expect(cleanStyle(`color: red; ${style}`), style).toBe('color: red')
    expect(cleanStyle('font: 12px "Segoe UI"; color: red')).toBe('font: 12px "Segoe UI"; color: red')
    expect(cleanStyle("font: italic bold 12px/1.4 'Helvetica Neue', \"Segoe UI\", Arial, sans-serif")).toBe("font: italic bold 12px/1.4 'Helvetica Neue', \"Segoe UI\", Arial, sans-serif")
    // What loads nothing stays: colours in functions, grid repeats, a font's quoted names.
    expect(cleanStyle('COLOR: RGB(1, 2, 3); grid-template-columns: repeat(2, minmax(0, 1fr)); font-family: "Segoe UI", \'Helvetica Neue\', Arial; border-top: 1px solid #ccc')).toBe(
      'color: RGB(1, 2, 3); grid-template-columns: repeat(2, minmax(0, 1fr)); font-family: "Segoe UI", \'Helvetica Neue\', Arial; border-top: 1px solid #ccc'
    )
  })
})

describe('htmlTree', () => {
  it('reads tags, attributes and text, entities decoded', () => {
    const tree = htmlTree('<table cellpadding="0"><tr><td style="color: red">A &amp; B</td></tr></table>')
    const table = tree.children[0]
    expect(typeof table !== 'string' && table.tag).toBe('table')
    expect(typeof table !== 'string' && table.attrs.get('cellpadding')).toBe('0')
  })
})

describe('signatureInput and signatureOutput', () => {
  it('makes font and center what they mean', () => {
    expect(signatureInput('<font color="#888" face="Arial" size="2">Ann</font>')).toBe('<span style="color: #888; font-family: Arial; font-size: small">Ann</span>')
    expect(signatureInput('<center>Ann</center>')).toBe('<div style="text-align: center">Ann</div>')
  })

  it('reads an empty line as empty and writes it back with its <br>', () => {
    expect(signatureInput('<div>Ann</div><div><br></div><div>Acme</div>')).toBe('<div>Ann</div><div></div><div>Acme</div>')
    expect(signatureOutput('<div>Ann</div><div></div><div>Acme</div>')).toBe('<div>Ann</div><div><br></div><div>Acme</div>')
  })

  it('drops a pasted form with its fields, labels and button words, and scripts, as the cleaner does', () => {
    const pasted =
      '<table><tbody><tr><td><b>Sam Okafor</b></td></tr></tbody></table><script>alert("x")</script>' +
      '<form action="https://forms.example/s"><label for="e">Your email</label><input name="email" placeholder="Subscribe"><button>Subscribe</button></form>' +
      '<p>Ops <BUTTON type="button">Call</BUTTON><input type="hidden" value="t"> desk</p><select><option>One</option></select><textarea>Note</textarea>'
    const read = signatureInput(pasted)
    expect(read).toBe('<table><tbody><tr><td><b>Sam Okafor</b></td></tr></tbody></table><p>Ops  desk</p>')
    // Mail's server.test.ts holds the words kept to the cleaner's (`cleanSignature`).
  })

  it('leaves what a signature holds as written, and a form never closed takes the rest with it', () => {
    const kept = '<div style="color: #333">Sam <a href="https://harbourline.example">site</a><br><img src="cid:a@renshi" alt="Logo"></div><!-- note -->'
    expect(withoutDroppedContent(kept)).toBe(kept)
    expect(withoutDroppedContent('<p>Sam</p><form><button>Go')).toBe('<p>Sam</p>')
  })

  it('drops the empty lines the editor keeps at the end', () => {
    expect(signatureOutput('<table><tbody><tr><td>A</td></tr></tbody></table><div></div>')).toBe('<table><tbody><tr><td>A</td></tr></tbody></table>')
  })
})

describe('sameLayout', () => {
  it('is blind to whitespace, attribute order, tbody and how bold is written', () => {
    expect(sameLayout('<table border="0" cellpadding="0"><tr><td>\n  <b>Ann</b>\n</td></tr></table>', '<table cellpadding="0" border="0"><tbody><tr><td><strong>Ann</strong></td></tr></tbody></table>')).toBe(true)
    expect(sameLayout('<span style="font-weight: 700">Ann</span>', '<b>Ann</b>')).toBe(true)
    expect(sameLayout('<p>Ann <i>Lee</i></p>', '<p>Ann  <em>Lee</em></p>')).toBe(true)
  })

  it('reads a colour as the browser writes it back, and the CSSOM’s trailing semicolon', () => {
    expect(sameLayout('<td style="color: #333; border-right: 2px solid #1A73E8">A</td>', '<td style="color: rgb(51, 51, 51); border-right: 2px solid rgb(26, 115, 232);">A</td>')).toBe(true)
    expect(sameLayout('<td style="color: #333">A</td>', '<td style="color: rgb(51, 51, 52)">A</td>')).toBe(false)
  })

  it('reads a cell’s text and the same text in a div alike', () => {
    expect(sameLayout('<table><tr><td>Ann</td></tr></table>', '<table><tbody><tr><td><div>Ann</div></td></tr></tbody></table>')).toBe(true)
  })

  it('sees a lost attribute, a lost style declaration, a lost tag or another picture', () => {
    expect(sameLayout('<table width="400"><tr><td>A</td></tr></table>', '<table><tr><td>A</td></tr></table>')).toBe(false)
    expect(sameLayout('<td style="padding: 4px; color: red">A</td>', '<td style="color: red">A</td>')).toBe(false)
    expect(sameLayout('<div>A</div><table><tr><td>B</td></tr></table>', '<div>A</div><div>B</div>')).toBe(false)
    expect(sameLayout('<img src="a.png" width="80">', '<img src="a.png">')).toBe(false)
    expect(sameLayout('<a href="https://a.test">A</a>', '<a href="https://b.test">A</a>')).toBe(false)
  })

  it('ignores what never shows', () => {
    expect(sameLayout('<style>p{}</style><div>A</div><!-- x -->', '<div>A</div>')).toBe(true)
  })

  it('reads a signature ending with empty lines as the editor writes it back, without them (onFit)', () => {
    // As the editor holds them (`signatureInput`) and writes them back (`signatureOutput`, none at the end).
    for (const value of ['<p>Sam</p><div><br></div>', '<div>Sam</div><div><br></div>', '<p>Sam</p><p></p>', '<p>Sam</p><p><br></p>\n<div><br/></div>\n']) {
      expect(sameLayout(value, signatureOutput(signatureInput(value))), value).toBe(true)
    }
    // An empty line between lines still counts, and one with a style of its own too.
    expect(sameLayout('<p>A</p><div><br></div><p>B</p>', '<p>A</p><p>B</p>')).toBe(false)
    expect(sameLayout('<p>A</p><div style="height: 20px"><br></div>', '<p>A</p>')).toBe(false)
  })
})
