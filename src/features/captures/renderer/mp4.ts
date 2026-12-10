/**
 * A fragmented MP4 of one H.264 track, written as the video is encoded: the header goes out with the first sample,
 * then each fragment (moof + mdat) once the next key frame closes it, and an index of the fragments (mfra) at the
 * end. Every byte is appended, never rewritten, so the file on disk plays up to its last fragment at any moment.
 * (Chromium's MP4 MediaRecorder keeps the whole video in memory until it stops.)
 */

/** One encoded frame: its bytes (AVCC, length-prefixed NAL units), its time in microseconds, whether it is a key frame. */
export interface Mp4Sample {
  data: Uint8Array
  timestamp: number
  key: boolean
}

export interface Mp4Track {
  width: number
  height: number
  /** The encoder's AVCDecoderConfigurationRecord (WebCodecs' `decoderConfig.description`). */
  avcC: Uint8Array
}

const TIMESCALE = 90_000
/** A fragment closes at the first key frame at least this long after its start. */
const FRAGMENT_US = 1_000_000
const SYNC = 0x02000000
const NOT_SYNC = 0x01010000

type Part = Uint8Array | number[]

function box(type: string, ...parts: Part[]): Uint8Array {
  const size = 8 + parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(size)
  new DataView(out.buffer).setUint32(0, size)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  let at = 8
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
const fullBox = (type: string, version: number, flags: number, ...parts: Part[]) => box(type, [version, ...u24(flags)], ...parts)
const u8 = (n: number) => [n & 0xff]
const u16 = (n: number) => [(n >>> 8) & 0xff, n & 0xff]
const u24 = (n: number) => [(n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
const u64 = (n: number) => [...u32(Math.floor(n / 2 ** 32)), ...u32(n >>> 0)]
const zeros = (n: number) => new Array<number>(n).fill(0)
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const MATRIX = [...u32(0x00010000), ...zeros(12), ...u32(0x00010000), ...zeros(12), ...u32(0x40000000)]

function header({ width, height, avcC }: Mp4Track): Uint8Array {
  const ftyp = box('ftyp', ascii('isom'), u32(0x200), ascii('isomiso2iso6avc1mp41'))
  const mvhd = fullBox('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(0), u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(2))
  const tkhd = fullBox('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(0), zeros(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width << 16), u32(height << 16))
  const mdhd = fullBox('mdhd', 0, 0, u32(0), u32(0), u32(TIMESCALE), u32(0), u16(0x55c4), u16(0))
  const hdlr = fullBox('hdlr', 0, 0, u32(0), ascii('vide'), zeros(12), ascii('VideoHandler'), [0])
  const avc1 = box(
    'avc1',
    zeros(6), u16(1), zeros(16), u16(width), u16(height), u32(0x00480000), u32(0x00480000), u32(0), u16(1), zeros(32), u16(0x18), u16(0xffff),
    box('avcC', avcC)
  )
  const stbl = box(
    'stbl',
    fullBox('stsd', 0, 0, u32(1), avc1),
    fullBox('stts', 0, 0, u32(0)),
    fullBox('stsc', 0, 0, u32(0)),
    fullBox('stsz', 0, 0, u32(0), u32(0)),
    fullBox('stco', 0, 0, u32(0))
  )
  const minf = box('minf', fullBox('vmhd', 0, 1, zeros(8)), box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1))), stbl)
  const trak = box('trak', tkhd, box('mdia', mdhd, hdlr, minf))
  const mvex = box('mvex', fullBox('trex', 0, 0, u32(1), u32(1), u32(0), u32(0), u32(0)))
  const moov = box('moov', mvhd, trak, mvex)
  const out = new Uint8Array(ftyp.length + moov.length)
  out.set(ftyp)
  out.set(moov, ftyp.length)
  return out
}

/** 90 kHz ticks from microseconds. */
const ticks = (us: number) => Math.round((us * TIMESCALE) / 1_000_000)

export class FragmentedMp4 {
  /** Samples waiting for the key frame that closes their fragment. */
  private pending: Mp4Sample[] = []
  private written = 0
  private sequence = 0
  private started = false
  private finished = false
  /** Where each fragment starts in the file and at what time, for the closing index. */
  private fragments: { time: number; offset: number }[] = []
  /** The decode time the next fragment starts at (its samples follow on from the last one written). */
  private nextTime = 0

  constructor(
    private write: (bytes: Uint8Array) => void,
    private track: Mp4Track
  ) {}

  add(sample: Mp4Sample): void {
    if (this.finished) return
    if (!this.started) {
      this.started = true
      this.emit(header(this.track))
    }
    const first = this.pending[0]
    if (sample.key && first && sample.timestamp - first.timestamp >= FRAGMENT_US) this.flush(sample.timestamp)
    this.pending.push(sample)
  }

  /** Writes the last fragment, its final sample lasting until `endUs`, then the index. Nothing is written after. */
  finish(endUs: number): void {
    if (this.finished) return
    this.finished = true
    if (this.pending.length) this.flush(endUs)
    if (!this.fragments.length) return
    const entries = this.fragments.flatMap((f) => [...u64(f.time), ...u64(f.offset), ...u8(1), ...u8(1), ...u8(1)])
    const tfra = fullBox('tfra', 1, 0, u32(1), u32(0), u32(this.fragments.length), entries)
    const size = 8 + tfra.length + 16
    this.emit(box('mfra', tfra, fullBox('mfro', 0, 0, u32(size))))
  }

  /** Writes the pending samples as one fragment; `untilUs` is when the last one ends. */
  private flush(untilUs: number) {
    const samples = this.pending
    this.pending = []
    const times = [...samples.map((s) => ticks(s.timestamp)), ticks(untilUs)]
    const durations = samples.map((_, i) => Math.max(1, times[i + 1]! - times[i]!))
    const entries = samples.flatMap((s, i) => [...u32(durations[i]!), ...u32(s.data.length), ...u32(s.key ? SYNC : NOT_SYNC)])
    const time = this.nextTime
    this.nextTime += durations.reduce((n, d) => n + d, 0)
    const moofOf = (dataOffset: number) =>
      box(
        'moof',
        fullBox('mfhd', 0, 0, u32(this.sequence + 1)),
        box(
          'traf',
          fullBox('tfhd', 0, 0x020000, u32(1)),
          fullBox('tfdt', 1, 0, u64(time)),
          fullBox('trun', 0, 0x000701, u32(samples.length), u32(dataOffset), entries)
        )
      )
    const moof = moofOf(moofOf(0).length + 8)
    this.sequence++
    this.fragments.push({ time, offset: this.written })
    this.emit(moof)
    this.emit(box('mdat', ...samples.map((s) => s.data)))
  }

  private emit(bytes: Uint8Array) {
    this.written += bytes.length
    this.write(bytes)
  }
}
