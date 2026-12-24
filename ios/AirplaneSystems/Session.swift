import JavaScriptCore
import SwiftUI
import simd

// Stable row identities let a crank, playback or instrument update invalidate
// just its own view. Reading the whole Snapshot in a Form rebuilds every row.
@MainActor @Observable final class InspectorControl: Identifiable {
  let id: String
  let section: String
  var control: StudyControl
  init(_ control: StudyControl) {
    id = control.id
    section = control.section
    self.control = control
  }
}

@MainActor @Observable final class InspectorValues {
  private(set) var controls: [InspectorControl] = []
  private(set) var readings: [[String]] = []
  private(set) var alerts: [[String]] = []
  private(set) var note: String?
  private(set) var buses: [BusReading]?
  private(set) var flight: FlightInstruments?
  // Page layout depends on the presence of a diagram, never on its live values.
  private(set) var hasDisplay = false
  let displays = CockpitDisplays()

  func apply(_ frame: Snapshot) {
    if !controls.elementsEqual(frame.controls, by: { $0.id == $1.id && $0.section == $1.section }) {
      controls = frame.controls.map(InspectorControl.init)
    } else {
      for (row, next) in zip(controls, frame.controls) where row.control != next {
        row.control = next
      }
    }
    if readings != frame.readings { readings = frame.readings }
    if alerts != frame.alerts { alerts = frame.alerts }
    if note != frame.note { note = frame.note }
    let showsDisplay = frame.flight != nil || frame.buses?.isEmpty == false
    if hasDisplay != showsDisplay { hasDisplay = showsDisplay }
    if buses != frame.buses { buses = frame.buses }
    if flight != frame.flight { flight = frame.flight }
  }
}

// A simulation tick can move a mesh without changing any SwiftUI views.
// The current Metal surface receives these updates for this window only.
@MainActor protocol StudyDisplay: AnyObject {
  func refresh(_ session: StudySession, elapsed: Double)
  func refreshDisplays(_ session: StudySession)
}

@MainActor @Observable final class StudySession {
  static let tickSeconds = 1.0 / 20
  private let defaults: UserDefaults
  init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
    panel.displays.onImage = { [weak self] in
      guard let self else { return }
      #if os(iOS)
        // The full-screen viewer covers the cockpit. It catches up on closing.
        if panel.displays.expanded { return }
      #endif
      display?.refreshDisplays(self)
    }
    faces.onImage = { [weak self] in
      guard let self else { return }
      display?.refreshDisplays(self)
    }
  }

  private(set) var models: [StudyModel] = []
  private(set) var model: StudyModel?
  private(set) var system: StudySystem?
  private(set) var assets: StudyAssets?
  // The session and Metal always see the latest solver output. Sample the
  // inspector independently and publish every user command immediately.
  @ObservationIgnored private(set) var snapshot = Snapshot()
  let panel = InspectorValues()
  let faces = CockpitFaces()
  @ObservationIgnored private var cockpitElapsed = 0.0
  /// The panel needs a picture even while paused or seen from outside.
  @ObservationIgnored private var cockpitStale = true
  @ObservationIgnored private var panelElapsed = 0.0
  @ObservationIgnored private var panelPending = false
  @ObservationIgnored weak var display: (any StudyDisplay)?
  var windowVisible = true
  @ObservationIgnored private(set) var motion: [String: Float] = [:]
  private(set) var selected: Int?
  private(set) var walkIndex: Int?
  private(set) var camera = CameraMode.original
  private(set) var cameraRevision = 0
  private(set) var focused: Int?
  var error: String?
  var inspector = true {
    didSet { if inspector { flushPanel() } }
  }
  var xray = true {
    didSet { if xray != oldValue { refreshCockpit(immediate: true) } }
  }
  var paused = false {
    didSet {
      if paused {
        flushPanel()
        // Freeze the mesh at the same instant shown on the controls.
        display?.refresh(self, elapsed: 0)
      }
    }
  }
  @ObservationIgnored private var study: JSValue?
  @ObservationIgnored private var engines: EngineLibrary?
  // The scene owns the camera. UIKit may replace the Metal view while folding.
  @ObservationIgnored let viewState = CameraState()
  private typealias CameraPosition = (mode: CameraMode, orbit: Orbit?)
  @ObservationIgnored private var beforeFocus: CameraPosition?
  @ObservationIgnored private var savedView:
    (position: CameraPosition, selected: Int?, focused: Int?, xray: Bool, inspector: Bool)?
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
    display = nil
    assets = nil
    faces.reset()
    cockpitStale = true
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
      refreshCockpit(immediate: true)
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
    if index != selected, index == nil || !focus, let beforeFocus {
      restore(beforeFocus)
      self.beforeFocus = nil
      focused = nil
    }
    selected = index
    if let index {
      inspector = true
      if focus { orient(.original, focus: index) }
    }
  }

  // If Metal hasn't applied a pending camera command yet, the current orbit
  // still belongs to the previous view. Reapply the command on return.
  private var cameraPosition: CameraPosition {
    (camera, viewState.revision == cameraRevision ? viewState.orbit : nil)
  }

  private func restore(_ position: CameraPosition) {
    camera = position.mode
    cameraRevision += 1
    if var orbit = position.orbit {
      viewState.departure = viewState.presented
      viewState.land()
      orbit.aspect = viewState.orbit.aspect
      viewState.orbit = orbit
      viewState.revision = cameraRevision
    }
  }

  func orient(_ mode: CameraMode, focus: Int? = nil) {
    // Repeated searches and temporary walk poses share one return point.
    // A deliberate change of camera outside the walk replaces it.
    if walkIndex == nil {
      if focus == nil {
        beforeFocus = nil
      } else if beforeFocus == nil {
        beforeFocus = cameraPosition
      }
    }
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
      if walkIndex == nil {
        savedView = (cameraPosition, selected, focused, xray, inspector)
        inspector = true
      }
      defaults.set(index, forKey: progressKey)
      selected = nil
      walkIndex = index
      xray = true
      orient(.original)
    } else {
      if index != nil { defaults.removeObject(forKey: progressKey) }
      walkIndex = nil
      if let savedView {
        restore(savedView.position)
        selected = savedView.selected
        focused = savedView.focused
        xray = savedView.xray
        inspector = savedView.inspector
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

  /// The avionics studies sample their own displays, with the selections shown beside them.
  private var showsFlight: Bool {
    snapshot.flight?.gdu != nil || assets?.assembly.faces == nil || !showsCockpit
  }
  private var showsCockpit: Bool {
    guard let system, let assembly = assets?.assembly, walkIndex == nil else { return false }
    return !xray || assembly.parts.contains { $0.screen != nil && $0.sys.contains(system.id) }
  }

  /// Samples the instruments on the 3D panel. From outside the airplane one
  /// picture is enough until a control changes.
  private func refreshCockpit(_ elapsed: Double = 0, immediate: Bool = false) {
    guard let model, let study, showsCockpit, let atlas = assets?.assembly.faces else { return }
    cockpitElapsed += elapsed
    guard immediate || cockpitStale || cockpitElapsed >= 0.2 && viewsCockpit else { return }
    cockpitElapsed = 0
    let all = cockpitStale
    cockpitStale = false
    faces.update(
      displayWords(study.invokeMethod("faces", withArguments: [model.id, all])), atlas: atlas)
    guard snapshot.flight?.gdu == nil,
      let json = study.invokeMethod("glass", withArguments: [model.id])?.toString()
    else { return }
    panel.displays.update(
      try? JSONDecoder().decode(FlightInstruments?.self, from: Data(json.utf8)), viewer: false)
  }

  private var viewsCockpit: Bool {
    guard let screen = assets?.assembly.parts.first(where: { $0.screen != nil }) else {
      return false
    }
    let c = screen.center
    return simd_distance(viewState.presented.eye, SIMD3(c[0], c[1], c[2])) < 4
  }

  private func flushPanel() {
    guard panelPending, inspector || system?.id == "avionics" else { return }
    // Screen planes stay live even with the inspector closed. Sample once per
    // instrument update, independently of the display link and solver.
    if showsFlight { panel.displays.update(snapshot.flight) }
    if inspector { panel.apply(snapshot) }
    panelPending = !inspector
    panelElapsed = 0
  }

  private func publish(
    _ next: Snapshot?, motion nextMotion: [String: Float], elapsed: Double, immediate: Bool
  ) {
    let moved = motion != nextMotion
    if moved { motion = nextMotion }
    if let next, next != snapshot {
      snapshot = next
      panelPending = true
    }
    panelElapsed += elapsed
    if immediate || paused || panelElapsed >= 0.2 { flushPanel() }
    refreshCockpit(elapsed, immediate: immediate)
    #if os(iOS)
      // The full-screen viewer consumes the same instrument images directly.
      // Skip motion for the covered 3D cockpit.
      if panel.displays.expanded { return }
    #endif
    if moved || immediate {
      display?.refresh(self, elapsed: immediate ? 0 : elapsed)
    }
  }

  func update(_ elapsed: Double = 0, key: String = "", value: Double = 0) {
    guard let model, let system, error == nil else { return }
    do {
      if let next = try engines?.frame(model.id, elapsed, key, value) {
        // An exploded assembly can move beyond the entire close-up. Reframe
        // only when the user changes that switch, keeping an active part focus.
        if key == "explode", model.category == "Engines",
          next.motion["explode"] != motion["explode"]
        {
          // The old group framing would now center the wrong position.
          beforeFocus?.orbit = nil
          orient(camera, focus: focused == selected ? focused : nil)
        }
        publish(
          next.panel, motion: next.motion, elapsed: elapsed, immediate: elapsed == 0 || !key.isEmpty
        )
        return
      }
      if study == nil {
        let script = try String(contentsOf: StudyAssets.file("solver.js"), encoding: .utf8)
        guard let context = JSContext() else { throw StudyError.library }
        installSimulation(in: context)
        guard let study = context.evaluateScript(script + "\n;Study"),
          context.exception == nil, study.isObject
        else { throw StudyError.simulation }
        self.study = study
      }
      guard
        let result = study?.invokeMethod(
          "frame", withArguments: [model.id, system.id, elapsed, key, value, true]),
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
      if let time = next.panel?.controls.first(where: { $0.id == "time" }), time.value == time.max {
        paused = true
      }
      publish(
        next.panel, motion: next.motion, elapsed: elapsed, immediate: elapsed == 0 || !key.isEmpty)
    } catch { self.error = error.localizedDescription }
  }
}
