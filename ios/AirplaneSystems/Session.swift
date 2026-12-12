import JavaScriptCore
import SwiftUI

@MainActor @Observable final class StudySession {
  private(set) var models: [StudyModel] = []
  private(set) var model: StudyModel?
  private(set) var system: StudySystem?
  private(set) var assets: StudyAssets?
  private(set) var snapshot = Snapshot()
  private(set) var motion: [String: Float] = [:]
  private(set) var selected: Int?
  private(set) var walkIndex: Int?
  private(set) var camera = CameraMode.original
  private(set) var cameraRevision = 0
  private(set) var focused: Int?
  var error: String?
  var inspector = true
  var xray = true
  var paused = false
  @ObservationIgnored private var program: JSValue?

  var part: Part? { selected.flatMap { assets?.assembly.parts[$0] } }
  var step: WalkStep? { walkIndex.flatMap { assets?.assembly.walk[$0] } }

  func openLibrary() {
    do {
      let data = try Data(contentsOf: StudyAssets.file("library.json"))
      let library = try JSONDecoder().decode([StudyModel].self, from: data)
      let script = try String(contentsOf: StudyAssets.file("solver.js"), encoding: .utf8)
      guard let context = JSContext(), let first = library.first else { throw StudyError.library }
      guard let function = context.evaluateScript(script + "\n;Study.frame"),
        context.exception == nil, !function.isUndefined
      else { throw StudyError.simulation }
      program = function
      models = library
      choose(library.first { $0.id == UserDefaults.standard.string(forKey: "model") } ?? first)
    } catch { self.error = error.localizedDescription }
  }

  func choose(_ model: StudyModel) {
    let defaults = UserDefaults.standard
    let saved = defaults.string(forKey: "system." + model.id)
    selected = nil
    walkIndex = nil
    assets = nil
    self.model = model
    defaults.set(model.id, forKey: "model")
    paused = model.category == "Flight data"
    xray = model.category == "Airplanes" || model.category == "Components"
    select(model.systems.first { $0.id == saved } ?? model.systems[0])
  }

  func loadModel() async {
    guard let id = model?.id else { return }
    do {
      let loaded = try await StudyAssets.load(id)
      guard !Task.isCancelled, id == model?.id else { return }
      assets = loaded
    } catch {
      if !Task.isCancelled { self.error = error.localizedDescription }
    }
  }

  func select(_ system: StudySystem) {
    self.system = system
    if system.id != "overview" { xray = true }
    if let model { UserDefaults.standard.set(system.id, forKey: "system." + model.id) }
    walkIndex = nil
    selected = nil
    inspector = true
    orient(.original)
    update()
  }

  func inspect(_ index: Int?, focus: Bool = false) {
    if let index, assets?.assembly.parts.indices.contains(index) != true { return }
    selected = index
    if index != nil { inspector = true }
    if focus { orient(.original, focus: index) }
  }

  func orient(_ mode: CameraMode, focus: Int? = nil) {
    camera = mode
    focused = focus
    cameraRevision += 1
  }

  func resumeWalk() {
    guard let assets else { return }
    let saved = UserDefaults.standard.integer(forKey: "walk." + assets.id)
    walk(to: assets.assembly.walk.indices.contains(saved) ? saved : 0)
  }

  func walk(to index: Int?) {
    guard let assets else { return }
    var next = index
    if let index, !assets.assembly.walk.indices.contains(index) {
      UserDefaults.standard.removeObject(forKey: "walk." + assets.id)
      next = nil
    }
    if let next { UserDefaults.standard.set(next, forKey: "walk." + assets.id) }
    selected = nil
    walkIndex = next
    inspector = true
    orient(.original)
  }

  func update(_ elapsed: Double = 0, key: String = "", value: Double = 0) {
    guard let model, let system, error == nil else { return }
    do {
      guard let result = program?.call(withArguments: [model.id, system.id, elapsed, key, value]),
        result.isString, let json = result.toString()
      else { throw StudyError.simulation }
      var next = try JSONDecoder().decode(Snapshot.self, from: Data(json.utf8))
      // Moving meshes alone shouldn't invalidate every control in the inspector.
      if motion != next.motion { motion = next.motion }
      next.motion = [:]
      if snapshot != next { snapshot = next }
    } catch { self.error = error.localizedDescription }
  }
}
