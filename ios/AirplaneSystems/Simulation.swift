import JavaScriptCore

// The UI adapter owns state records. Run the actual integration synchronously
// in native Rust. No WebAssembly interpreter or JSON conversion on this path.
func installSimulation(in context: JSContext) {
  let run: @convention(block) (UInt32, JSValue) -> Bool = { op, value in
    guard let ctx = value.context?.jsGlobalContextRef, let ref = value.jsValueRef,
      JSValueGetTypedArrayType(ctx, ref, nil) == kJSTypedArrayTypeFloat64Array,
      let array = JSValueToObject(ctx, ref, nil)
    else { return false }
    let count = JSObjectGetTypedArrayLength(ctx, array, nil)
    let offset = JSObjectGetTypedArrayByteOffset(ctx, array, nil)
    guard let base = JSObjectGetTypedArrayBytesPtr(ctx, array, nil) else { return false }
    // No other JavaScriptCore calls until Rust has returned this loan.
    return airplane_sim(op, base.advanced(by: offset).assumingMemoryBound(to: Double.self), count)
      != 0
  }
  context.setObject(run, forKeyedSubscript: "__airplaneSim" as NSString)
}

// The recorded instrument faces arrive in one typed array.
func displayWords(_ value: JSValue?) -> [UInt32] {
  guard let value, let ctx = value.context?.jsGlobalContextRef, let ref = value.jsValueRef,
    JSValueGetTypedArrayType(ctx, ref, nil) == kJSTypedArrayTypeUint32Array,
    let array = JSValueToObject(ctx, ref, nil)
  else { return [] }
  let count = JSObjectGetTypedArrayLength(ctx, array, nil)
  let offset = JSObjectGetTypedArrayByteOffset(ctx, array, nil)
  guard count > 0, let base = JSObjectGetTypedArrayBytesPtr(ctx, array, nil) else { return [] }
  let words = base.advanced(by: offset).assumingMemoryBound(to: UInt32.self)
  return Array(UnsafeBufferPointer(start: words, count: count))
}

// The five engines and their two accessory studies have no scripting runtime.
// Swift holds the current record and Rust mutates it in place. The exported
// offsets and starting records come from the same layouts used by Wasm.
final class EngineLibrary: Decodable {
  private struct Model: Decodable {
    let accessory: Bool
    let controls: [StudyControl]
    let presets: [String: Data]
  }
  private struct State {
    var words: [Double]
    var angle = 0.0
    var completed = 0.0
    var exploded = false
  }
  private let models: [String: Model]
  private let input, output: [String: Int]
  private var sessions: [String: State] = [:]
  private enum CodingKeys: String, CodingKey { case models, input, output }

  private func restore(_ bytes: Data) throws -> [Double] {
    guard bytes.count > 0, bytes.count % 8 == 0, bytes.count <= 4096 * 8 else {
      throw StudyError.simulation
    }
    let size = bytes.count / 8
    guard input.values.allSatisfy({ (0..<size).contains($0) }),
      output.values.allSatisfy({ (0..<size).contains($0) })
    else { throw StudyError.simulation }
    return bytes.withUnsafeBytes { raw in
      (0..<size).map {
        Double(
          bitPattern: UInt64(
            littleEndian: raw.loadUnaligned(fromByteOffset: $0 * 8, as: UInt64.self)))
      }
    }
  }
  func frame(_ id: String, _ dt: Double, _ key: String, _ value: Double) throws -> (
    motion: [String: Float], panel: Snapshot
  )? {
    guard let model = models[id] else { return nil }
    guard let idle = model.presets["idle"], let time = input["dt"], let rpm = output["rpm"],
      let map = output["map"], let hp = output["hp"], let fuel = output["fuel"]
    else { throw StudyError.simulation }
    if sessions[id] == nil || key == "$reset" { sessions[id] = State(words: try restore(idle)) }
    guard var state = sessions.removeValue(forKey: id) else { throw StudyError.simulation }
    defer { sessions[id] = state }
    // The ignition switch runs OFF, R, L, BOTH, START. Rust's L/R bits are 1/2.
    func magnetos(_ x: Double) -> Double { x == 1 ? 2 : x == 2 ? 1 : x }
    if let preset = model.presets[key] {
      state.words = try restore(preset)
    } else if key == "explode" {
      state.exploded = value != 0
    } else if key == "cycle" {
      state.angle = min(720, max(0, value))
    } else if let index = input[key], let control = model.controls.first(where: { $0.id == key }) {
      let v = min(control.max ?? 1, max(0, value))
      state.words[index] = key == "mags" ? magnetos(v) : v
    }
    if dt > 0 && dt.isFinite {
      state.words[time] = dt
      let ok = state.words.withUnsafeMutableBufferPointer {
        airplane_engine($0.baseAddress, $0.count)
      }
      guard ok != 0 else { throw StudyError.simulation }
      // Keep full turns when wrapping the slider. Belt ratios can be fractional.
      state.angle += min(state.words[rpm], 12) * 6 * dt
      if state.angle > 720 {
        state.completed += floor(state.angle / 720)
        state.angle.formTruncatingRemainder(dividingBy: 720)
      }
    }
    var motion = ["cycle": Float(state.angle / 720)]
    if model.accessory {
      for (src, dst) in [("throttle", "throttle"), ("mixture", "mixture"), ("carbHeat", "heat")] {
        if let index = input[src] { motion[dst] = Float(state.words[index]) }
      }
    } else {
      motion["completedCycles"] = Float(state.completed)
      if model.controls.contains(where: { $0.id == "explode" }) {
        motion["explode"] = state.exploded ? 1 : 0
      }
    }
    var panel = Snapshot()
    panel.controls = model.controls
    for n in panel.controls.indices {
      let name = panel.controls[n].id
      if name == "cycle" {
        panel.controls[n].value = state.angle
      } else if name == "explode" {
        panel.controls[n].value = state.exploded ? 1 : 0
      } else if let index = input[name], panel.controls[n].kind != .button {
        let x = state.words[index]
        panel.controls[n].value = name == "mags" ? magnetos(x) : x
      }
    }
    panel.readings = [
      ["RPM", String(format: "%.0f", state.words[rpm])],
      ["Manifold pressure", String(format: "%.1f inHg", state.words[map])],
      ["Power", String(format: "%.1f hp", state.words[hp])],
      ["Fuel flow", String(format: "%.1f lb/h", state.words[fuel])],
    ]
    return (motion, panel)
  }
}

// Both SwiftUI and Metal use these commands from the native Rust renderer.
func displayList(_ data: Data, mfd: Bool) -> [UInt32] {
  data.withUnsafeBytes { bytes in
    Array(unsafeUninitializedCapacity: 32768) { buffer, count in
      count = airplane_gdu(
        mfd ? 1 : 0, bytes.bindMemory(to: UInt8.self).baseAddress, bytes.count,
        buffer.baseAddress, buffer.count)
    }
  }
}
