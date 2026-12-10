import { describe, expect, it } from 'vitest'
import { FragmentedMp4 } from './mp4'

/** The boxes of `bytes` at one level: type, start offset, size, payload. */
function boxes(bytes: Uint8Array, from = 0, to = bytes.length) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const found: { type: string; at: number; size: number; body: Uint8Array }[] = []
  for (let at = from; at < to; ) {
    const size = view.getUint32(at)
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    found.push({ type, at, size, body: bytes.subarray(at + 8, at + size) })
    if (size < 8) throw new Error(`bad box ${type} at ${at}`)
    at += size
  }
  return found
}
const child = (body: Uint8Array, path: string[], skip = 0): Uint8Array => {
  let current = body.subarray(skip)
  for (const type of path) {
    const box = boxes(current).find((b) => b.type === type)
    if (!box) throw new Error(`no ${type}`)
    current = box.body
  }
  return current
}
const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at)

const AVCC = new Uint8Array([1, 0x64, 0, 0x33, 0xff, 0xe1, 0, 4, 0x67, 0x64, 0, 0x33, 1, 0, 4, 0x68, 0xee, 0x3c, 0x80])
const sample = (ms: number, key = false) => ({ data: new Uint8Array([ms % 256, 1, 2, 3]), timestamp: ms * 1000, key })

function writer() {
  const written: Uint8Array[] = []
  const mp4 = new FragmentedMp4((bytes) => written.push(bytes), { width: 1280, height: 720, avcC: AVCC })
  const file = () => {
    const all = new Uint8Array(written.reduce((n, w) => n + w.length, 0))
    let at = 0
    for (const w of written) all.set(w, (at += w.length) - w.length)
    return all
  }
  return { mp4, written, file }
}

describe('a fragmented MP4 written as the video is encoded', () => {
  it('writes its header with the first sample, then each fragment once the next key frame comes', () => {
    const { mp4, file } = writer()
    mp4.add(sample(0, true))
    expect(boxes(file()).map((b) => b.type)).toEqual(['ftyp', 'moov'])
    for (let ms = 33; ms < 2000; ms += 33) mp4.add(sample(ms))
    // Nothing more until a key frame closes the fragment: its last sample's duration is known only then.
    expect(boxes(file()).map((b) => b.type)).toEqual(['ftyp', 'moov'])
    mp4.add(sample(2000, true))
    expect(boxes(file()).map((b) => b.type)).toEqual(['ftyp', 'moov', 'moof', 'mdat'])
  })

  it('describes the H.264 track in its header', () => {
    const { mp4, file } = writer()
    mp4.add(sample(0, true))
    const moov = boxes(file())[1]!.body
    const stsd = child(moov, ['trak', 'mdia', 'minf', 'stbl', 'stsd'])
    const avc1 = boxes(stsd, 8)[0]!
    expect(avc1.type).toBe('avc1')
    expect(new DataView(avc1.body.buffer, avc1.body.byteOffset).getUint16(24)).toBe(1280)
    expect(new DataView(avc1.body.buffer, avc1.body.byteOffset).getUint16(26)).toBe(720)
    expect([...child(avc1.body, ['avcC'], 78)]).toEqual([...AVCC])
    expect(boxes(moov).map((b) => b.type)).toEqual(['mvhd', 'trak', 'mvex'])
  })

  it('times each sample from its timestamp and points at its bytes', () => {
    const { mp4, file } = writer()
    mp4.add(sample(0, true))
    mp4.add(sample(40))
    mp4.add(sample(1100, true))
    mp4.add(sample(1150))
    mp4.finish(1500_000)
    const top = boxes(file())
    expect(top.map((b) => b.type)).toEqual(['ftyp', 'moov', 'moof', 'mdat', 'moof', 'mdat', 'mfra'])
    const [moof1, mdat1, moof2] = [top[2]!, top[3]!, top[4]!]
    const trun = child(moof1.body, ['traf', 'trun'])
    expect(u32(trun, 4)).toBe(2) // samples
    expect(u32(trun, 8)).toBe(mdat1.at + 8 - moof1.at) // data offset, from the moof
    // 90 kHz: 40 ms then 1060 ms; sizes 4; the first a sync sample, the second not.
    expect([u32(trun, 12), u32(trun, 16), u32(trun, 20)]).toEqual([3600, 4, 0x02000000])
    expect([u32(trun, 24), u32(trun, 28), u32(trun, 32)]).toEqual([95400, 4, 0x01010000])
    expect([...mdat1.body]).toEqual([0, 1, 2, 3, 40, 1, 2, 3])
    // The second fragment starts where the first ended, and its last sample lasts until the recording's end.
    const tfdt = child(moof2.body, ['traf', 'tfdt'])
    expect(u32(tfdt, 8)).toBe(99000)
    const trun2 = child(moof2.body, ['traf', 'trun'])
    expect([u32(trun2, 12), u32(trun2, 24)]).toEqual([4500, 31500])
  })

  it('ends with an index of its fragments, for players that seek', () => {
    const { mp4, file } = writer()
    mp4.add(sample(0, true))
    mp4.add(sample(1000, true))
    mp4.finish(2000_000)
    const top = boxes(file())
    const mfra = top.at(-1)!
    const tfra = child(mfra.body, ['tfra'])
    expect(u32(tfra, 12)).toBe(2) // entries
    // version 1: time and moof offset as 64-bit values (low words here), then 1-byte traf, trun and sample numbers.
    expect([u32(tfra, 20), u32(tfra, 28)]).toEqual([0, top[2]!.at])
    expect([u32(tfra, 39), u32(tfra, 47)]).toEqual([90000, top[4]!.at])
    const mfro = boxes(mfra.body).find((b) => b.type === 'mfro')!
    expect(u32(mfro.body, 4)).toBe(mfra.size)
  })

  it('never writes a sample that lasts no time, nor anything after it finished', () => {
    const { mp4, written, file } = writer()
    mp4.add(sample(0, true))
    mp4.add(sample(0))
    mp4.finish(0)
    const trun = child(boxes(file())[2]!.body, ['traf', 'trun'])
    expect([u32(trun, 12), u32(trun, 24)]).toEqual([1, 1])
    const count = written.length
    mp4.add(sample(10))
    mp4.finish(20_000)
    expect(written).toHaveLength(count)
  })
})
