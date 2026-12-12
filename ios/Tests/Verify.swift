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
  static func main() throws {
    let root = URL(fileURLWithPath: "ios/Library")
    func read(_ file: String) throws -> Data {
      try Data(contentsOf: root.appendingPathComponent(file))
    }
    let decoder = JSONDecoder()
    let library = try decoder.decode([StudyModel].self, from: read("library.json"))
    #if canImport(JavaScriptCore)
      let context = JSContext()!
      let script = String(decoding: try read("solver.js"), as: UTF8.self)
      let frame = context.evaluateScript(script + "\n;Study.frame")!
      precondition(context.exception == nil && !frame.isUndefined)
    #endif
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
      for system in model.systems {
        precondition(system.cam.count == 2 && system.cam.allSatisfy { $0.count == 3 })
        #if canImport(JavaScriptCore)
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
    print("Swift library and adaptive layout checks passed")
  }
}
