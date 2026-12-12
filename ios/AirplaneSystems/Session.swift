import JavaScriptCore
import SwiftUI

@MainActor @Observable final class StudySession {
  private let defaults: UserDefaults
  init(defaults: UserDefaults = .standard) { self.defaults = defaults }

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
  @ObservationIgnored private var engines: EngineLibrary?
  // The scene owns the camera. UIKit may replace the Metal view while folding.
  @ObservationIgnored let viewState = CameraState()
  @ObservationIgnored private var savedView: (Orbit, Int?, Bool)?
  private(set) var equipped = true
  private(set) var walkSteps: [WalkStep] = []
  private var progressKey: String {
    "walk." + (model?.id ?? "") + (model?.id == "sr22t" && !equipped ? ".standard" : "")
  }
  private func refreshWalk() {
    let steps = assets?.assembly.walk ?? []
    walkSteps = equipped ? steps : assets?.assembly.standardWalk ?? steps
  }

  var part: Part? { selected.flatMap { assets?.assembly.parts[$0] } }
  var step: WalkStep? { walkIndex.map { walkSteps[$0] } }

  func openLibrary() {
    do {
      let data = try Data(contentsOf: StudyAssets.file("library.json"))
      let library = try JSONDecoder().decode([StudyModel].self, from: data)
      guard let first = library.first else { throw StudyError.library }
      engines = try JSONDecoder().decode(
        EngineLibrary.self, from: Data(contentsOf: StudyAssets.file("engines.json")))
      models = library
      choose(library.first { $0.id == defaults.string(forKey: "model") } ?? first)
    } catch { self.error = error.localizedDescription }
  }

  func choose(_ model: StudyModel) {
    let saved = defaults.string(forKey: "system." + model.id)
    selected = nil
    walkIndex = nil
    savedView = nil
    assets = nil
    walkSteps = []
    self.model = model
    defaults.set(model.id, forKey: "model")
    paused = model.category == "Flight data"
    select(model.systems.first { $0.id == saved } ?? model.systems[0])
  }

  func loadModel() async {
    guard let id = model?.id else { return }
    do {
      let loaded = try await StudyAssets.load(id)
      guard !Task.isCancelled, id == model?.id else { return }
      assets = loaded
      refreshWalk()
    } catch {
      if !Task.isCancelled { self.error = error.localizedDescription }
    }
  }

  func select(_ system: StudySystem) {
    self.system = system
    savedView = nil
    xray = system.id != "overview" || model?.category == "Components"
    if let model { defaults.set(system.id, forKey: "system." + model.id) }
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
    guard !walkSteps.isEmpty else { return }
    let saved = defaults.integer(forKey: progressKey)
    walk(to: walkSteps.indices.contains(saved) ? saved : 0)
  }

  func walk(to index: Int?) {
    guard assets != nil else { return }
    if let index, walkSteps.indices.contains(index) {
      if walkIndex == nil { savedView = (viewState.orbit, selected, xray) }
      defaults.set(index, forKey: progressKey)
      selected = nil
      walkIndex = index
      inspector = true
      xray = true
      orient(.original)
    } else {
      if index != nil { defaults.removeObject(forKey: progressKey) }
      walkIndex = nil
      if let savedView {
        let aspect = viewState.orbit.aspect
        viewState.orbit = savedView.0
        viewState.orbit.aspect = aspect
        viewState.revision = cameraRevision
        selected = savedView.1
        xray = savedView.2
        self.savedView = nil
      }
    }
  }

  func togglePlayback() {
    if paused, let time = snapshot.controls.first(where: { $0.id == "time" }),
      time.value == time.max
    {
      update(key: "restart")
    }
    paused.toggle()
  }

  func update(_ elapsed: Double = 0, key: String = "", value: Double = 0) {
    guard let model, let system, error == nil else { return }
    do {
      if let next = try engines?.frame(model.id, elapsed, key, value) {
        if motion != next.motion { motion = next.motion }
        if snapshot != next.panel { snapshot = next.panel }
        return
      }
      if program == nil {
        let script = try String(contentsOf: StudyAssets.file("solver.js"), encoding: .utf8)
        guard let context = JSContext() else { throw StudyError.library }
        installSimulation(in: context)
        guard let function = context.evaluateScript(script + "\n;Study.frame"),
          context.exception == nil, !function.isUndefined
        else { throw StudyError.simulation }
        program = function
      }
      guard
        let result = program?.call(withArguments: [model.id, system.id, elapsed, key, value, true]),
        result.isString, let json = result.toString()
      else { throw StudyError.simulation }
      let next = try JSONDecoder().decode(StudyFrame.self, from: Data(json.utf8))
      // Moving meshes alone shouldn't invalidate every control in the inspector.
      let fitted = next.motion["equipment"] != 0
      if equipped != fitted {
        equipped = fitted
        if let part, !part.visible(equipped: fitted) {
          inspect(nil)
          orient(.original)
        }
        refreshWalk()
      }
      if motion != next.motion { motion = next.motion }
      guard let panel = next.panel else { return }
      if let time = panel.controls.first(where: { $0.id == "time" }), time.value == time.max {
        paused = true
      }
      if snapshot != panel { snapshot = panel }
    } catch { self.error = error.localizedDescription }
  }
}
