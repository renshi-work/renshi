// renshi-apple-speech: Apple Speech (macOS 26+, SpeechAnalyzer + SpeechTranscriber) for Renshi's dictation.
// Built by scripts/build-apple-speech.mjs, spawned by src/features/dictation/main/engines/apple/.
//
// Two commands, each one JSON object per line on stdout:
//
//   renshi-apple-speech status
//     {"type":"status","available":true,"locales":["en-US","fr-FR",…],"installed":["fr-FR"],
//      "systemLocale":"fr-BE","authorization":"notDetermined"}
//
//   renshi-apple-speech transcribe <locale>
//     stdin: raw 16 kHz mono float32 little-endian PCM, until EOF (EOF = the end of the recording).
//     {"type":"locale","locale":"fr-FR"}                       the locale used
//     {"type":"pack","progress":0.42}                          fetching the speech pack (first use of a language)
//     {"type":"ready"}                                         listening
//     {"type":"partial","text":"bonjour à tous"}               the whole tentative text so far
//     {"type":"final","text":"Bonjour à tous."}                the finalized text, after EOF; then exit 0
//     {"type":"error","code":"language|pack-failed|unavailable|failed","message":"…"}   then exit 1
//
// Cancel by killing the process (SIGTERM).

import AVFoundation
import Foundation
import Speech

setvbuf(stdout, nil, _IOLBF, 0)

let outputLock = NSLock()

func emit(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.withoutEscapingSlashes]),
        var line = String(data: data, encoding: .utf8) else { return }
  line += "\n"
  outputLock.lock()
  FileHandle.standardOutput.write(line.data(using: .utf8)!)
  outputLock.unlock()
}

func fail(_ code: String, _ message: String) -> Never {
  emit(["type": "error", "code": code, "message": message])
  exit(1)
}

func bcp47(_ locale: Locale) -> String { locale.identifier(.bcp47) }

func authorizationName() -> String {
  switch SFSpeechRecognizer.authorizationStatus() {
  case .authorized: return "authorized"
  case .denied: return "denied"
  case .restricted: return "restricted"
  case .notDetermined: return "notDetermined"
  @unknown default: return "unknown"
  }
}

/// The supported locale equivalent to `locale` (fr_BE → fr-BE). `supportedLocale(equivalentTo:)` alone also answers
/// for languages it has no speech pack for (nl-NL), so the answer must be one of `supportedLocales`.
func supportedLocale(_ locale: Locale) async -> Locale? {
  guard let equivalent = await SpeechTranscriber.supportedLocale(equivalentTo: locale) else { return nil }
  let supported = await SpeechTranscriber.supportedLocales
  return supported.first { bcp47($0) == bcp47(equivalent) }
}

func status() async {
  guard SpeechTranscriber.isAvailable else {
    emit(["type": "status", "available": false, "locales": [String](), "installed": [String](), "authorization": authorizationName()])
    return
  }
  let supported = await SpeechTranscriber.supportedLocales.map(bcp47).sorted()
  let installed = await SpeechTranscriber.installedLocales.map(bcp47).sorted()
  var out: [String: Any] = ["type": "status", "available": true, "locales": supported, "installed": installed, "authorization": authorizationName()]
  if let system = await supportedLocale(Locale.current) { out["systemLocale"] = bcp47(system) }
  emit(out)
}

final class Reported: @unchecked Sendable { var value = false }

/// Makes sure the locale's speech pack is on this Mac, reporting progress while macOS fetches it.
func ensurePack(_ transcriber: SpeechTranscriber, locale: Locale) async {
  if await AssetInventory.status(forModules: [transcriber]) == .installed { return }
  do {
    guard let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) else { return }
    let progress = request.progress
    // Progress every 250 ms, once a fetch takes longer than that (a pack already on the Mac answers at once).
    let reported = Reported()
    let reporter = Task {
      var last = -1.0
      while true {
        try? await Task.sleep(nanoseconds: 250_000_000)
        if Task.isCancelled { break }
        let fraction = progress.fractionCompleted
        if fraction != last {
          emit(["type": "pack", "progress": fraction])
          reported.value = true
          last = fraction
        }
      }
    }
    defer { reporter.cancel() }
    do {
      try await request.downloadAndInstall()
    } catch {
      // Each app may keep only `maximumReservedLocales` languages: give the oldest back and try once more.
      let reserved = await AssetInventory.reservedLocales
      guard reserved.count >= AssetInventory.maximumReservedLocales, let oldest = reserved.first(where: { bcp47($0) != bcp47(locale) }) else { throw error }
      await AssetInventory.release(reservedLocale: oldest)
      guard let retry = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) else { return }
      try await retry.downloadAndInstall()
    }
    reporter.cancel()
    if reported.value { emit(["type": "pack", "progress": 1.0]) }
  } catch {
    fail("pack-failed", error.localizedDescription)
  }
}

/// Reads stdin (float32 PCM) on a thread of its own, converting it into the analyzer's format, until EOF.
func readAudio(into continuation: AsyncStream<AnalyzerInput>.Continuation, target: AVAudioFormat, ended: @escaping @Sendable () -> Void) {
  let source = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false)!
  guard let converter = AVAudioConverter(from: source, to: target) else { fail("failed", "No converter from \(source) to \(target)") }
  let chunkFrames = 1_600 // 100 ms
  let thread = Thread {
    var pending = Data()
    var buffer = [UInt8](repeating: 0, count: chunkFrames * 4)
    func send(_ bytes: Data, final: Bool) {
      let frames = bytes.count / 4
      guard frames > 0 || final else { return }
      let input = AVAudioPCMBuffer(pcmFormat: source, frameCapacity: AVAudioFrameCount(max(frames, 1)))!
      input.frameLength = AVAudioFrameCount(frames)
      bytes.withUnsafeBytes { raw in
        if frames > 0 { memcpy(input.floatChannelData![0], raw.baseAddress!, frames * 4) }
      }
      let ratio = target.sampleRate / source.sampleRate
      let capacity = AVAudioFrameCount(Double(frames) * ratio + 1_024)
      let output = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity)!
      var given = false
      var error: NSError?
      converter.convert(to: output, error: &error) { _, status in
        if given || frames == 0 {
          status.pointee = final ? .endOfStream : .noDataNow
          return nil
        }
        given = true
        status.pointee = .haveData
        return input
      }
      if let error { fail("failed", "Audio conversion: \(error.localizedDescription)") }
      if output.frameLength > 0 { continuation.yield(AnalyzerInput(buffer: output)) }
    }
    while true {
      let count = read(0, &buffer, buffer.count)
      if count <= 0 { break }
      pending.append(buffer, count: count)
      let whole = pending.count - pending.count % 4
      if whole >= chunkFrames * 4 {
        send(pending.prefix(whole), final: false)
        pending.removeFirst(whole)
      }
    }
    send(pending.prefix(pending.count - pending.count % 4), final: true)
    continuation.finish()
    ended()
  }
  thread.start()
}

func transcribe(_ requested: String) async {
  guard SpeechTranscriber.isAvailable else { fail("unavailable", "Speech transcription is not available on this Mac.") }
  guard let locale = await supportedLocale(Locale(identifier: requested)) else {
    fail("language", "Apple Speech does not support \(requested).")
  }
  emit(["type": "locale", "locale": bcp47(locale)])
  let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults, .fastResults], attributeOptions: [])
  await ensurePack(transcriber, locale: locale)

  let analyzer = SpeechAnalyzer(modules: [transcriber])
  guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) else {
    fail("failed", "No audio format for the transcriber.")
  }
  let results = Task { () throws -> String in
    var finalized = ""
    for try await result in transcriber.results {
      let text = String(result.text.characters)
      if result.isFinal {
        finalized += text
        emit(["type": "partial", "text": finalized])
      } else {
        emit(["type": "partial", "text": finalized + text])
      }
    }
    return finalized
  }
  do {
    try await analyzer.prepareToAnalyze(in: format)
    let (stream, continuation) = AsyncStream.makeStream(of: AnalyzerInput.self)
    try await analyzer.start(inputSequence: stream)
    emit(["type": "ready"])
    // Until EOF on stdin; then the analyzer finalizes everything heard and the results end.
    await withCheckedContinuation { (ended: CheckedContinuation<Void, Never>) in
      readAudio(into: continuation, target: format) { ended.resume() }
    }
    try await analyzer.finalizeAndFinishThroughEndOfInput()
    let text = try await results.value
    emit(["type": "final", "text": text.trimmingCharacters(in: .whitespacesAndNewlines)])
    exit(0)
  } catch {
    fail("failed", error.localizedDescription)
  }
}

let args = CommandLine.arguments.dropFirst()
switch args.first {
case "status":
  await status()
case "transcribe":
  await transcribe(args.dropFirst().first ?? Locale.current.identifier(.bcp47))
default:
  fail("failed", "Usage: renshi-apple-speech status | transcribe <locale>")
}
