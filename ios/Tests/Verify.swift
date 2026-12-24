import Foundation

#if canImport(simd)
  import simd
#endif

#if canImport(JavaScriptCore)
  import JavaScriptCore
#endif

@main
struct Verify {
  #if canImport(simd)
    static func verifyCamera(_ model: StudyModel, assembly: Assembly) {
      let parts = assembly.parts.filter {
        model.id != "eights-on-pylons" || $0.role == "wind0" || $0.role == "wind15"
      }
      precondition(!parts.isEmpty)
      var orbit = Orbit()
      for mode in CameraMode.allCases {
        orbit.reset(model.systems[0].cam, mode: mode, focus: nil, overview: parts)
        for aspect: Float in [0.44, 0.95, 1.45, 2.6] {
          orbit.aspect = aspect
          let projection = orbit.projection
          for part in parts {
            let c = Point3(point: part.center)
            let e = Point3(point: part.extent)
            for x in [-e.x, e.x] {
              for y in [-e.y, e.y] {
                for z in [-e.z, e.z] {
                  let clip = projection * SIMD4<Float>(c + Point3(x, y, z), 1)
                  precondition(clip.w > 0 && clip.z >= 0 && clip.z <= clip.w)
                  precondition(max(abs(clip.x), abs(clip.y)) < clip.w * 0.881, model.id)
                }
              }
            }
          }
        }
      }
    }
  #endif
  private struct Sample: Decodable {
    let op: UInt32
    let before, after: Data
    func values(_ bytes: Data) -> [Double] {
      precondition(bytes.count % 8 == 0)
      return bytes.withUnsafeBytes { raw in
        (0..<(raw.count / 8)).map {
          Double(
            bitPattern: UInt64(
              littleEndian: raw.loadUnaligned(fromByteOffset: $0 * 8, as: UInt64.self)))
        }
      }
    }
  }

  private static func verifyNativeParity(_ path: String) throws {
    let data = try Data(contentsOf: URL(fileURLWithPath: path))
    let samples = try JSONDecoder().decode([Sample].self, from: data)
    var largest = 0.0
    let operations = Set(samples.map(\.op))
    precondition(
      operations.isSuperset(of: Array(1...18) + Array(20...24)),
      "Missing operation in parity capture: \(operations.sorted())")
    for (sampleIndex, sample) in samples.enumerated() {
      var words = sample.values(sample.before)
      let expected = sample.values(sample.after)
      let ok = words.withUnsafeMutableBufferPointer {
        airplane_sim(sample.op, $0.baseAddress, $0.count)
      }
      precondition(ok != 0 && words.count == expected.count)
      for i in words.indices {
        let x = words[i]
        let y = expected[i]
        if x == y || (x.isNaN && y.isNaN) { continue }
        let difference = abs(x - y)
        precondition(
          x.isFinite && y.isFinite && difference <= 1e-9 * max(1, abs(y)),
          "Sample \(sampleIndex), op \(sample.op), word \(i), native \(x), Wasm \(y)")
        largest = max(largest, difference)
      }
    }
    print(
      "Matched \(samples.count) Wasm records from \(operations.count) operations. Largest absolute difference \(largest)"
    )
  }

  private static func verifyDisplayParity(_ path: String) throws {
    struct Screen: Decodable {
      let name, json: String
      let mfd: Bool
      let words: Data
    }
    let data = try Data(contentsOf: URL(fileURLWithPath: path))
    let screens = try JSONDecoder().decode([Screen].self, from: data)
    precondition(screens.contains { $0.mfd } && screens.contains { !$0.mfd })
    for screen in screens {
      let list = displayList(Data(screen.json.utf8), mfd: screen.mfd)
      let bytes = list.withUnsafeBytes { Data($0) }
      precondition(!list.isEmpty && screen.words == bytes, "GDU mismatch in \(screen.name)")
    }
    print("Matched \(screens.count) GDU display lists against WebAssembly")
  }

  static func main() throws {
    if let path = CommandLine.arguments.dropFirst().first { try verifyNativeParity(path) }
    if let path = CommandLine.arguments.dropFirst(2).first { try verifyDisplayParity(path) }
    let root = URL(fileURLWithPath: "ios/Library")
    func read(_ file: String) throws -> Data {
      try Data(contentsOf: root.appendingPathComponent(file))
    }
    let decoder = JSONDecoder()
    let engines = try decoder.decode(EngineLibrary.self, from: read("engines.json"))
    let library = try decoder.decode([StudyModel].self, from: read("library.json"))
    #if canImport(JavaScriptCore)
      let context = JSContext()!
      installSimulation(in: context)
      let script = String(decoding: try read("solver.js"), as: UTF8.self)
      let frame = context.evaluateScript(script + "\n;Study.frame")!
      precondition(context.exception == nil && !frame.isUndefined)
    #endif
    var nativeInputs = 0
    for model in library {
      let assembly = try decoder.decode(Assembly.self, from: read(model.id + ".json"))
      precondition(!assembly.parts.isEmpty && !model.systems.isEmpty)
      for part in assembly.parts {
        precondition(part.center.count == 3 && part.extent.count == 3)
        for track in part.motion.values {
          precondition(!track.isEmpty && track.allSatisfy { $0.count == 10 })
        }
      }
      #if canImport(simd)
        verifyCamera(model, assembly: assembly)
      #endif
      if model.category == "Engines" {
        // Exercise the actual Apple controls in headless CI as well as XCTest.
        let id = model.id
        let initial = try engines.frame(id, 0, "$reset", 0)!
        _ = try engines.frame(id, 0, "throttle", 1)
        let idle = try engines.frame(id, 0, "idle", 0)!
        precondition(idle.panel == initial.panel, id)
        let half = try engines.frame(id, 0, "cycle", 360)!
        precondition(half.motion["cycle"] == 0.5, id)
        let end = try engines.frame(id, 0, "cycle", 720)!
        precondition(end.motion["cycle"] == 1 && end.motion["completedCycles"] == 0, id)
        let wrapped = try engines.frame(id, 0.05, "", 0)!
        precondition(wrapped.motion["completedCycles"] == 1, id)
        let cycle = wrapped.motion["cycle"]!
        precondition(cycle > 0 && cycle < 0.01, id)
        let reset = try engines.frame(id, 0, "$reset", 0)!
        precondition(reset.motion == initial.motion && reset.panel == initial.panel, id)
      }
      for system in model.systems {
        precondition(system.cam.count == 2 && system.cam.allSatisfy { $0.count == 3 })
        #if canImport(JavaScriptCore)
          if let result = try engines.frame(model.id, 0.05, "", 0) {
            precondition(
              !result.panel.controls.isEmpty && result.motion.values.allSatisfy(\.isFinite))
            for control in result.panel.controls {
              let values: [Double]
              switch control.kind {
              case .choice:
                values = control.options!.indices.map(Double.init)
              case .button:
                values = [0]
              case .switch:
                values = [control.value == 0 ? 1 : 0]
              case .slider:
                values = [control.min!, control.max!]
              }
              for v in values {
                nativeInputs += 1
                _ = try engines.frame(model.id, 0, "$reset", 0)
                let changed = try engines.frame(model.id, 0.05, control.id, v)!
                precondition(changed.motion.values.allSatisfy(\.isFinite))
                precondition(changed.panel.readings.count == 4)
                for reading in changed.panel.readings {
                  let number = reading[1].split(separator: " ")[0]
                  precondition(Double(number)?.isFinite == true)
                }
                for field in changed.panel.controls where field.kind != .button {
                  guard let value = field.value, value.isFinite, value >= field.min!,
                    value <= field.max!
                  else {
                    fatalError("Invalid \(model.id) control \(field.id) after \(control.id)")
                  }
                }
              }
            }
            continue
          }
          let text = frame.call(withArguments: [model.id, system.id, 0.05, "", 0])!.toString()!
          let snapshot = try decoder.decode(Snapshot.self, from: Data(text.utf8))
          precondition((snapshot.alerts + snapshot.readings).allSatisfy { $0.count == 2 })
        #endif
      }
    }
    let sizes: [(CGFloat, CGFloat, Bool)] = [
      (382, 580, false), (594, 368, true), (669, 867, false), (951, 585, true), (385, 571, false),
      (744, 1048, false), (1024, 1280, false), (1024, 768, true), (1366, 1024, true),
    ]
    for (w, h, wide) in sizes {
      let panel = PanelLayout(width: w, height: h, accessibility: false, visible: true)
      precondition(panel.sideBySide == wide)
      precondition(
        wide ? panel.stageWidth >= 300 && w - panel.stageWidth >= 280 : h - panel.stageHeight > 180)
      let full = PanelLayout(width: w, height: h, accessibility: false, visible: false)
      precondition(full.stageWidth == w && full.stageHeight == h)
    }
    print(
      "Swift library and adaptive layout checks passed, including \(nativeInputs) native engine control changes"
    )
  }
}
