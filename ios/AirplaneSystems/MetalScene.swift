import MetalKit
import SwiftUI
import simd

// A cool field separates white paint from the background. Use the same
// sRGB components for the opaque drawable, its margins and the loading view.
struct StudyBackdrop {
  let clear: MTLClearColor
  var color: Color { Color(.sRGB, red: clear.red, green: clear.green, blue: clear.blue) }

  init(_ scheme: ColorScheme) {
    clear =
      scheme == .dark
      ? MTLClearColorMake(0.075, 0.135, 0.19, 1)
      : MTLClearColorMake(0.855, 0.915, 0.965, 1)
  }
}

#if os(macOS)
  extension MetalScene: NSViewRepresentable {
    static func dismantleNSView(_ view: StudyView, coordinator: ()) { view.stopPlayback() }
    func makeNSView(context: Context) -> StudyView { makeStudyView() }
    func updateNSView(_ view: StudyView, context: Context) { update(view) }
  }
#else
  extension MetalScene: UIViewRepresentable {
    static func dismantleUIView(_ view: StudyView, coordinator: ()) { view.stopPlayback() }
    func makeUIView(context: Context) -> StudyView { makeStudyView() }
    func updateUIView(_ view: StudyView, context: Context) { update(view) }
  }
  extension StudyView: UIGestureRecognizerDelegate {}
#endif

extension Orbit {
  @MainActor mutating func reset(
    for study: StudySession, system: StudySystem, assets: StudyAssets,
    preserveViewAngleAndZoom: Bool = false
  )
  {
    let parts = assets.assembly.parts
    let engine = study.model?.category == "Engines"
    let group = engine && system.id != "overview" && study.step == nil
    let isolated = group && study.xray ? parts.filter { $0.sys.contains(system.id) } : []
    var overview: [Part] = []
    var closeUp = false
    var airplaneSystem = false
    if study.step == nil && (system.id == "overview" || engine) {
      overview = isolated.isEmpty ? parts : isolated
      if assets.id == "eights-on-pylons" {
        // Fit the maneuver paths, excluding the surrounding farmland.
        overview = parts.filter { $0.role == "wind0" || $0.role == "wind15" }
      }
    } else if study.step == nil, study.model?.category == "Airplanes" {
      airplaneSystem = true
      (overview, closeUp) = Self.framing(system, parts: parts, equipped: study.equipped)
    }
    reset(
      study.step?.cam ?? system.cam, mode: study.camera,
      focus: study.focused.map { parts[$0] }, overview: overview,
      centerGroup: !isolated.isEmpty || airplaneSystem,
      closeUp: closeUp, exploded: engine && study.motion["explode"] == 1,
      preserveViewAngleAndZoom: preserveViewAngleAndZoom)
  }

  // The authored cameras suit a desktop window. Compare each one with the
  // distance that shows the whole airplane to see what its author meant.
  static func framing(_ system: StudySystem, parts: [Part], equipped: Bool)
    -> (parts: [Part], closeUp: Bool)
  {
    let airplane = parts.filter { $0.skin && $0.visible(equipped: equipped) }
    var whole = Orbit()
    whole.reset(system.cam, mode: .original, focus: nil, overview: airplane, centerGroup: true)
    let closeness = whole.radius / whole.distance
    // A wide view keeps both wings and the tail in the picture.
    if closeness > 0.58 { return (airplane, false) }
    // A look at the instrument panel stays where it is. Antennas and wiring
    // of the same system can reach the tail.
    if closeness < 0.2 { return ([], false) }
    let group = parts.filter {
      $0.sys.contains(system.id) && $0.spotlightOnly != true && $0.screen == nil
        && $0.visible(equipped: equipped)
    }
    // Wiring that runs to the wingtips needs nearly as much room as the airplane.
    var close = Orbit()
    close.reset(system.cam, mode: .original, focus: nil, overview: group, centerGroup: true)
    return close.distance > 0.65 * whole.distance ? (airplane, false) : (group, true)
  }
}

@MainActor struct MetalScene {
  let session: StudySession
  let assets: StudyAssets
  @Environment(\.colorScheme) private var colors
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private func makeStudyView() -> StudyView {
    let view = StudyView(frame: .zero, device: MTLCreateSystemDefaultDevice())
    do {
      view.cameraState = session.viewState
      try view.prepare(assets, engine: session.model?.category == "Engines")
    } catch {
      Task { @MainActor in session.error = error.localizedDescription }
    }
    return view
  }

  private func update(_ view: StudyView) {
    guard let system = session.system, assets.id == session.assets?.id else { return }
    let dark = colors == .dark
    view.clearColor = StudyBackdrop(colors).clear
    view.dark = dark
    view.reduceMotion = reduceMotion
    session.display = view
    view.refresh(session)
    view.describeZoom(
      "\(session.part?.name ?? system.name), \(Int((100 / view.orbit.zoomScale).rounded())) percent"
    )
    let id = assets.id
    view.onPick = { index in
      guard session.assets?.id == id, session.step == nil else { return }
      if let index, let part = session.assets?.assembly.parts[index], part.opensDisplay,
        session.system?.id == "avionics", session.panel.displays.image != nil
      {
        session.panel.displays.mfd = part.screen == "mfd"
        session.panel.displays.expanded = true
      } else {
        session.inspect(index)
      }
    }
    view.onReset = { session.orient(.original) }
    view.requestFrame()
  }
}

private struct Appearance {
  var transform: Matrix
  var color, flags: SIMD4<Float>
}
private struct Uniforms {
  var projection: Matrix
  var eye, pass: SIMD4<Float>
}
private struct GridUniforms {
  var projection: Matrix
  var color, plane: SIMD4<Float>
}

private func rgba(_ rgb: Int, alpha: Float = 1) -> SIMD4<Float> {
  SIMD4(
    Float((rgb >> 16) & 255) / 255, Float((rgb >> 8) & 255) / 255, Float(rgb & 255) / 255, alpha)
}

final class StudyView: MTKView, StudyDisplay {
  fileprivate var dark = false
  var reduceMotion = false

  private weak var study: StudySession?
  private var playback = MotionPlayback()
  private var explosion: Transition?
  private(set) var coast: Coast?
  var presentedOrbit: Orbit { cameraState.presented }
  var assemblySeparation: Float? { previousMotion["explode"] }
  private var link: CADisplayLink?
  private var pendingDraw = false
  private var separation: Float = 0

  func requestFrame() {
    // While animating, submit camera changes and the new pose together.
    if link != nil { pendingDraw = true } else { invalidateSurface() }
  }

  private var visibleInputs = Set<String>()

  fileprivate func stopPlayback() {
    coast = nil
    cameraState.land()
    stopMotion()
  }

  // Pausing the airplane or starting a walk leaves a camera move under way.
  private func stopMotion() {
    playback = MotionPlayback()
    explosion = nil
    stopClockIfIdle()
  }

  private func stopClockIfIdle() {
    guard playback.end == nil, explosion == nil, coast == nil, !cameraState.moving else { return }
    link?.invalidate()
    link = nil
    if pendingDraw {
      pendingDraw = false
      invalidateSurface()
    }
  }

  private func animate() {
    guard link == nil else { return }
    #if os(macOS)
      let clock = displayLink(target: self, selector: #selector(advance))
    #else
      let clock = CADisplayLink(target: self, selector: #selector(advance))
    #endif
    clock.preferredFrameRateRange = CAFrameRateRange(minimum: 30, maximum: 60, preferred: 60)
    clock.add(to: .main, forMode: .common)
    link = clock
  }

  @objc private func advance(_ clock: CADisplayLink) {
    displayFrame(at: clock.targetTimestamp)
  }

  func displayFrame(at timestamp: Double) {
    guard let session = study, session.display === self, let parts = session.assets?.assembly.parts,
      window != nil, session.windowVisible, !reduceMotion
    else {
      stopPlayback()
      return
    }
    // Display one solver interval behind real time. Sample on the refresh
    // timeline so main-thread scheduling jitter doesn't modulate shaft speed.
    let time = timestamp - 1.0 / 60 - StudySession.tickSeconds
    var motion = playback.pose(at: time) ?? previousMotion
    if cameraState.moving {
      cameraState.advance(to: timestamp)
      pendingDraw = true
    }
    if var coast {
      let delta = coast.step(to: timestamp)
      self.coast = coast.finished ? nil : coast
      moveCamera(CGPoint(x: CGFloat(delta.x), y: CGFloat(delta.y)), pan: coast.pan)
    }
    if let explosion {
      let progress = explosion.progress(at: timestamp)
      motion["explode"] = explosion.value(at: progress)
      separation = progress
      pendingDraw = true
      if progress == 1 { self.explosion = nil }
    } else if let assemblySeparation, motion["explode"] != assemblySeparation {
      // A solver sample can predate the last frame of the presentation.
      motion["explode"] = assemblySeparation
    }
    if motion != previousMotion, updateTransforms(parts, motion: motion, playing: true) {
      pendingDraw = true
    }
    if pendingDraw {
      pendingDraw = false
      draw()
    }
    // Allow a late solver tick without tearing down the link every third frame.
    if let end = playback.end, time > end + StudySession.tickSeconds / 2 {
      playback = MotionPlayback()
    }
    stopClockIfIdle()
  }

  func refresh(_ session: StudySession, elapsed: Double = 0) {
    guard let assets = session.assets, let system = session.system else { return }
    study = session
    let step = session.step
    var motion = step?.motion ?? session.motion
    motion["equipment"] = session.equipped ? 1 : 0
    let now = CACurrentMediaTime()
    let sameSystem = style?.system == system.id && step == nil
    let canMove = style != nil && !reduceMotion && window != nil && session.windowVisible
    let canAnimate = canMove && sameSystem
    let goal = motion["explode"]
    let previousGoal = explosion?.to ?? assemblySeparation
    let toggled = sameSystem && goal != nil && previousGoal != nil && goal != previousGoal
    if !canMove { stopPlayback() } else if !canAnimate { stopMotion() }
    let restored = cameraState.departure
    cameraState.departure = nil
    if restored != nil || cameraState.revision != session.cameraRevision {
      let origin = restored ?? presentedOrbit
      if cameraState.revision != session.cameraRevision {
        orbit.reset(for: session, system: system, assets: assets, preserveViewAngleAndZoom: toggled)
        cameraState.revision = session.cameraRevision
      }
      coast = nil
      cameraState.land()
      if canMove {
        // The camera follows the assemblies in step when they move apart.
        cameraState.fly(
          from: origin, start: now, duration: toggled ? Transition.assembly : Transition.camera)
        animate()
      }
    }
    if canAnimate, toggled, let goal, let from = assemblySeparation {
      explosion = Transition(from: from, to: goal, start: now, duration: Transition.assembly)
      separation = 0
      animate()
    }
    refreshDisplays(session)
    if elapsed > 0, canAnimate, !session.paused, style?.equipment == motion["equipment"],
      style?.wind == motion["wind"]
    {
      let last = playback.target ?? previousMotion
      if visibleInputs.contains(where: { $0 != "explode" && last[$0] != motion[$0] }) {
        playback.append(motion, from: previousMotion, at: now, elapsed: elapsed)
        animate()
      }
      return
    }
    if let explosion {
      playback = MotionPlayback()
      motion["explode"] = explosion.value(at: separation)
    } else {
      stopMotion()
    }
    let moved = updateAppearance(
      assets.assembly.parts, system: system, xray: session.xray, dark: dark,
      selected: session.selected, step: step, motion: motion,
      walkIndex: session.walkIndex, playing: !reduceMotion && step == nil,
      focusing: session.focused != nil && session.focused == session.selected)
    if moved { requestFrame() }
  }

  var cameraState = CameraState()
  var orbit: Orbit {
    get { cameraState.orbit }
    set { cameraState.orbit = newValue }
  }
  private struct Style: Equatable {
    let system: String
    let xray, dark, focusing: Bool
    let selected, step: Int?
    let equipment, wind: Float?
    let screens: Set<Panel>
  }
  private var style: Style?
  // A shaft assembly can contain dozens of separate meshes. Group by
  // identical authored transforms once, then solve each pose once per frame.
  private struct Track: Hashable {
    let motion: [String: [[Float]]]
    let prop: [Float]?
    let shaft: ShaftRotation?
    let role: String?

    var inputs: [String] {
      var keys = Array(motion.keys)
      if prop != nil { keys.append("spin") }
      if shaft != nil { keys += ["cycle", "completedCycles"] }
      if role == "trainer" { keys += ["x", "z", "height", "yaw", "roll"] }
      if role == "c5" { keys += ["bank", "pitch", "slat", "flap"] }
      return keys
    }
  }
  private struct Animation {
    let inputs: [String]
    let indices: [Int]
  }
  private var animationGroups: [Animation] = []
  private var visibleGroups: [Animation] = []
  private var previousMotion: [String: Float] = [:]
  private var translucent = false
  private var tables: [MTLBuffer] = []
  private var tableIndex = 0
  private let available = DispatchSemaphore(value: 3)

  var onPick: ((Int?) -> Void)?
  var onReset: (() -> Void)?
  private var queue: MTLCommandQueue?
  // Every Metal device that runs the app supports four samples.
  static let samples = 4
  private var pipeline, pickPipeline: MTLRenderPipelineState?
  private var gridPipeline: MTLRenderPipelineState?
  private var groundY: Float?
  private var opaqueDepth, transparentDepth: MTLDepthStencilState?
  private var vertices, indices, morph: MTLBuffer?
  private var materials = [Appearance]()
  // The PFD and MFD share one picture, the other instruments another.
  fileprivate enum Panel { case displays, faces }
  private var paint: MTLTexture?
  private var panels = [Panel: MTLTexture]()
  private var lastImages = [Panel: CGImage]()
  private var uploads = [Panel: Task<Void, Never>]()
  // MetalKit copies the picture and builds its smaller sizes in the background.
  // Each command buffer retains its immutable texture until GPU completion.
  func refreshDisplays(_ session: StudySession) {
    upload(session.panel.displays.image, to: .displays)
    upload(session.faces.image, to: .faces)
  }

  private func upload(_ image: CGImage?, to panel: Panel) {
    guard let device, let image, image !== lastImages[panel] else { return }
    lastImages[panel] = image
    uploads[panel] = Task { [weak self] in
      let texture = try? await MTKTextureLoader(device: device).newTexture(
        cgImage: image, options: [.SRGB: false, .generateMipmaps: true])
      // A newer picture may have finished first.
      guard let self, let texture, lastImages[panel] === image else { return }
      let first = panels[panel] == nil
      panels[panel] = texture
      // The screens show plain glass until there is a picture to put on them.
      if first, let study { refresh(study) } else { requestFrame() }
    }
  }

  func finishUpload() async { for task in uploads.values { await task.value } }

  private var pickAt: CGPoint?
  private var spin: Float = 0

  private var engine = false

  func prepare(_ assets: StudyAssets, engine: Bool) throws {
    self.engine = engine
    // Standalone engines have no authored runway height. Keep a fixed grid
    // beneath both the installed and separated parts throughout the transition.
    groundY = assets.assembly.groundY
    if engine {
      groundY = assets.assembly.parts.map {
        $0.center[1] - $0.extent[1] + min(0, $0.motion["explode"]?.last?[1] ?? 0)
      }.min()
    }
    guard let device, let library = device.makeDefaultLibrary(),
      let queue = device.makeCommandQueue()
    else { throw StudyError.gpu }
    self.queue = queue
    var tracks: [Track: [Int]] = [:]
    for (i, part) in assets.assembly.parts.enumerated() where part.isDynamic {
      let track = Track(motion: part.motion, prop: part.prop, shaft: part.shaft, role: part.role)
      tracks[track, default: []].append(i)
    }
    animationGroups = tracks.map { Animation(inputs: $0.key.inputs, indices: $0.value) }
    for _ in 0..<3 {
      guard
        let buffer = device.makeBuffer(
          length: assets.assembly.parts.count * MemoryLayout<Appearance>.stride,
          options: .storageModeShared)
      else { throw StudyError.gpu }
      tables.append(buffer)
    }
    isPaused = true
    enableSetNeedsDisplay = true
    depthStencilPixelFormat = .depth32Float
    colorPixelFormat = .bgra8Unorm
    sampleCount = Self.samples
    // Four depth samples per pixel would cost more memory than the picture.
    // Apple GPUs keep them in tile memory and never write them out.
    if device.supportsFamily(.apple1) { depthStencilStorageMode = .memoryless }
    #if os(iOS)
      isMultipleTouchEnabled = true
      registerForTraitChanges([UITraitDisplayScale.self]) { (view: StudyView, _) in
        view.setNeedsLayout()
      }
    #endif
    let descriptor = MTLRenderPipelineDescriptor()
    descriptor.vertexFunction = library.makeFunction(name: "studyVertex")
    descriptor.fragmentFunction = library.makeFunction(name: "studyFragment")
    descriptor.depthAttachmentPixelFormat = depthStencilPixelFormat
    descriptor.rasterSampleCount = Self.samples
    let attachment = descriptor.colorAttachments[0]!
    attachment.pixelFormat = colorPixelFormat
    attachment.isBlendingEnabled = true
    attachment.sourceAlphaBlendFactor = .one
    attachment.destinationAlphaBlendFactor = .oneMinusSourceAlpha
    attachment.sourceRGBBlendFactor = .sourceAlpha
    attachment.destinationRGBBlendFactor = .oneMinusSourceAlpha
    pipeline = try device.makeRenderPipelineState(descriptor: descriptor)
    // Part IDs can't be averaged, so the pick pass keeps one sample.
    descriptor.rasterSampleCount = 1
    pickPipeline = try device.makeRenderPipelineState(descriptor: descriptor)
    descriptor.rasterSampleCount = Self.samples
    if groundY != nil {
      descriptor.vertexFunction = library.makeFunction(name: "gridVertex")
      descriptor.fragmentFunction = library.makeFunction(name: "gridFragment")
      gridPipeline = try device.makeRenderPipelineState(descriptor: descriptor)
    }
    let depth = MTLDepthStencilDescriptor()
    depth.depthCompareFunction = .lessEqual
    depth.isDepthWriteEnabled = true
    opaqueDepth = device.makeDepthStencilState(descriptor: depth)
    depth.isDepthWriteEnabled = false
    transparentDepth = device.makeDepthStencilState(descriptor: depth)
    func upload(_ data: Data) throws -> MTLBuffer {
      try data.withUnsafeBytes { bytes in
        guard let address = bytes.baseAddress,
          let buffer = device.makeBuffer(
            bytes: address, length: bytes.count, options: .storageModeShared)
        else { throw StudyError.gpu }
        return buffer
      }
    }
    vertices = try upload(assets.vertices)
    indices = try upload(assets.indices)
    morph = try assets.morph.map(upload)
    if let data = assets.paint {
      paint = try MTKTextureLoader(device: device).newTexture(
        data: data, options: [.SRGB: false, .generateMipmaps: true])
    } else {
      // Metal requires a bound texture even for models whose parts never sample it.
      let blank = MTLTextureDescriptor.texture2DDescriptor(
        pixelFormat: .rgba8Unorm, width: 1, height: 1, mipmapped: false)
      blank.usage = .shaderRead
      paint = device.makeTexture(descriptor: blank)
    }
    guard paint != nil else { throw StudyError.gpu }
    configureInteraction()
  }

  #if os(macOS)
    private var anchor: CGPoint?
    private var dragging = false

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()
      let center = NotificationCenter.default
      let name = NSWindow.didChangeOcclusionStateNotification
      center.removeObserver(self, name: name, object: nil)
      guard let window else { return }
      center.addObserver(
        self, selector: #selector(windowVisibilityChanged), name: name, object: window)
      windowVisibilityChanged()
    }

    @objc private func windowVisibilityChanged() {
      // AppKit can attach the view during a SwiftUI update. Only the current
      // surface for this window can suspend or resume its simulation.
      Task { @MainActor [weak self] in
        guard let self, let window, let session = study, session.display === self else {
          return
        }
        session.windowVisible = window.occlusionState.contains(.visible)
        if !session.windowVisible { stopPlayback() }
      }
    }

    private func configureInteraction() {
      setAccessibilityElement(true)
      setAccessibilityRole(.slider)
      setAccessibilityLabel("3D model zoom")
      setAccessibilityHelp("Adjust zoom or use the Study menu to change the camera.")
    }

    override func accessibilityPerformIncrement() -> Bool {
      zoomBy(1.2)
      return true
    }
    override func accessibilityPerformDecrement() -> Bool {
      zoomBy(1 / 1.2)
      return true
    }
    func describeZoom(_ text: String) { setAccessibilityValue(text) }
    private func invalidateSurface() { needsDisplay = true }

    override func mouseDown(with event: NSEvent) {
      holdCamera()
      anchor = event.locationInWindow
      dragging = false
    }

    override func mouseDragged(with event: NSEvent) {
      guard let anchor else { return }
      let next = event.locationInWindow
      let delta = CGPoint(x: next.x - anchor.x, y: anchor.y - next.y)
      guard dragging || hypot(delta.x, delta.y) > 3 else { return }
      dragging = true
      self.anchor = next
      moveCamera(delta, pan: event.modifierFlags.contains(.shift))
    }

    override func mouseUp(with event: NSEvent) {
      defer { anchor = nil }
      guard anchor != nil, !dragging else { return }
      if event.clickCount > 1 {
        onReset?()
        return
      }
      var point = convert(event.locationInWindow, from: nil)
      guard bounds.contains(point) else { return }
      if !isFlipped { point.y = bounds.maxY - point.y }
      pickAt = point
      requestFrame()
    }

    override func scrollWheel(with event: NSEvent) {
      if event.hasPreciseScrollingDeltas {
        moveCamera(CGPoint(x: event.scrollingDeltaX, y: event.scrollingDeltaY), pan: true)
      } else {
        zoomBy(exp(Float(event.scrollingDeltaY) * 0.1))
      }
    }

    override func magnify(with event: NSEvent) { zoomBy(max(0.01, 1 + Float(event.magnification))) }

    override func layout() {
      super.layout()
      resizeStage(scale: window?.backingScaleFactor ?? 1)
    }

    override func viewDidChangeBackingProperties() {
      super.viewDidChangeBackingProperties()
      needsLayout = true
    }
  #else
    func describeZoom(_ text: String) { accessibilityValue = text }
    private func invalidateSurface() { setNeedsDisplay() }

    private func configureInteraction() {
      let tap = UITapGestureRecognizer(target: self, action: #selector(pick))
      let reset = UITapGestureRecognizer(target: self, action: #selector(resetView))
      reset.numberOfTapsRequired = 2
      tap.require(toFail: reset)
      addGestureRecognizer(tap)
      addGestureRecognizer(reset)
      let orbitGesture = UIPanGestureRecognizer(target: self, action: #selector(drag))
      orbitGesture.maximumNumberOfTouches = 1
      orbitGesture.allowedScrollTypesMask = .continuous
      addGestureRecognizer(orbitGesture)
      let move = UIPanGestureRecognizer(target: self, action: #selector(drag))
      move.minimumNumberOfTouches = 2
      addGestureRecognizer(move)
      let pinch = UIPinchGestureRecognizer(target: self, action: #selector(zoom))
      pinch.delegate = self
      addGestureRecognizer(pinch)
      isAccessibilityElement = true
      accessibilityLabel = "3D model"
      accessibilityHint = "Adjust to zoom. Use the camera and parts menus to change the view."
      accessibilityTraits = .adjustable
    }

    func gestureRecognizer(
      _ gestureRecognizer: UIGestureRecognizer,
      shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
      (otherGestureRecognizer as? UIPanGestureRecognizer)?.minimumNumberOfTouches == 2
    }

    override func accessibilityIncrement() { zoomBy(1.2) }
    override func accessibilityDecrement() { zoomBy(1 / 1.2) }
    @objc private func resetView() { onReset?() }
    @objc private func pick(_ gesture: UITapGestureRecognizer) {
      pickAt = gesture.location(in: self)
      setNeedsDisplay()
    }
    @objc private func zoom(_ gesture: UIPinchGestureRecognizer) {
      zoomBy(Float(gesture.scale))
      gesture.scale = 1
    }
    @objc private func drag(_ gesture: UIPanGestureRecognizer) {
      let delta = gesture.translation(in: self)
      gesture.setTranslation(.zero, in: self)
      let pan = gesture.minimumNumberOfTouches == 2
      moveCamera(delta, pan: pan)
      if gesture.state == .ended { release(gesture.velocity(in: self), pan: pan) }
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
      holdCamera()
      super.touchesBegan(touches, with: event)
    }

    override func didMoveToWindow() {
      super.didMoveToWindow()
      setNeedsLayout()
    }

    override func layoutSubviews() {
      super.layoutSubviews()
      // Resolve the active screen on every layout, including Duo display
      // transitions where the point scale can stay the same on both panels.
      let scale = window?.windowScene?.screen.nativeScale ?? traitCollection.displayScale
      guard scale > 0 else { return }
      // MetalKit can report the effective scale after rounding to whole pixels.
      if (bounds.width * contentScaleFactor).rounded() != (bounds.width * scale).rounded() {
        contentScaleFactor = scale
      }
      resizeStage(scale: scale)
    }
  #endif

  private func zoomBy(_ factor: Float) {
    cameraState.adjust { $0.zoom(by: factor) }
    describeZoom("\(Int((100 / orbit.zoomScale).rounded())) percent")
    requestFrame()
  }

  private func moveCamera(_ delta: CGPoint, pan: Bool) {
    let (x, y) = (Float(delta.x), Float(delta.y))
    let height = Float(max(1, bounds.height))
    cameraState.adjust { if pan { $0.pan(x, y, height: height) } else { $0.turn(x, y) } }
    requestFrame()
  }

  // Touching the model catches a coasting or flying camera.
  func holdCamera() {
    coast = nil
    // Separating assemblies carry their camera along until they stop.
    if explosion == nil { cameraState.hold() }
  }

  func release(_ velocity: CGPoint, pan: Bool) {
    guard !reduceMotion, window != nil else { return }
    coast = Coast(
      velocity: [Float(velocity.x), Float(velocity.y)], pan: pan, at: CACurrentMediaTime())
    if coast != nil { animate() }
  }

  private func resizeStage(scale: CGFloat) {
    let size = CGSize(
      width: (bounds.width * scale).rounded(), height: (bounds.height * scale).rounded())
    if size.width > 0 && size.height > 0 {
      autoResizeDrawable = false
      let aspect = Float(size.width / size.height)
      if drawableSize != size || orbit.aspect != aspect {
        drawableSize = size
        cameraState.adjust { $0.aspect = aspect }
        requestFrame()
      }
    }
  }

  @discardableResult func updateAppearance(
    _ parts: [Part], system: StudySystem, xray: Bool, dark: Bool, selected: Int?,
    step: WalkStep?, motion: [String: Float], walkIndex: Int?, playing: Bool,
    focusing: Bool = false
  ) -> Bool {
    let next = Style(
      system: system.id, xray: xray, dark: dark, focusing: focusing, selected: selected,
      step: walkIndex,
      equipment: motion["equipment"], wind: motion["wind"], screens: Set(panels.keys))
    // Reuse colors, pick masks and every static transform between simulation samples.
    if style == next { return updateTransforms(parts, motion: motion, playing: playing) }
    spin = playing ? motion["spin"] ?? 0 : 0
    previousMotion = motion
    visibleInputs.removeAll(keepingCapacity: true)
    style = next
    translucent = false
    let name = selected.map { parts[$0].name }
    let hasTarget = step.map { !$0.ids.isEmpty || !$0.names.isEmpty } ?? false
    let showAll =
      step != nil || system.id == "overview" || !parts.contains { $0.sys.contains(system.id) }
    materials.removeAll(keepingCapacity: true)
    for (index, part) in parts.enumerated() {
      let chosen = selected == index || (name == part.name && !part.name.isEmpty)
      let lit = chosen || (step.map { part.matches($0) } ?? false)
      let active = showAll || part.sys.contains(system.id)
      // A close-up can put the camera behind another component. Keep the
      // surroundings as context without obscuring the focused part or its ID.
      let faded = (focusing || hasTarget || (xray && !active)) && !lit
      // A group is an isolation study. Hundreds of translucent engine meshes
      // would otherwise accumulate enough opacity to conceal the crankshaft.
      let isolated = engine && xray && !showAll
      let ghost = xray && part.skin && !lit && !isolated && !focusing
      let hidden =
        // In X-ray each instrument belongs to its own systems.
        (part.screen != nil && (step != nil || (xray && !part.sys.contains(system.id))) && !lit)
        || (part.spotlightOnly == true && !lit)
        || (part.concealed == true && !xray && !lit)
        || (isolated && !active && !lit)
        || !part.visible(equipped: motion["equipment"] != 0)
        || (part.role == "wind0" && motion["wind"] != 0)
        || (part.role == "wind15" && motion["wind"] != 15)
      let morph: Float =
        part.role == "c5"
        ? (part.name == "Flap"
          ? motion["flap"] ?? 0 : part.name == "Slat" ? motion["slat"] ?? 0 : 0) : 0
      let glass = part.glass == true && !xray && !lit && !faded
      let transparent = faded || ghost || glass
      if transparent && !hidden { translucent = true }
      let pickable = !part.name.isEmpty && !hidden && (!transparent || ghost || glass)
      let painted = part.painted == true && !xray && !lit && !transparent
      let display: Float = part.screen == "pfd" ? -2 : part.screen == "mfd" ? -3 : -4
      let lighted = panels[part.opensDisplay ? .displays : .faces] != nil
      let surface =
        part.screen != nil && !lit && !faded && lighted ? display : painted ? -1 : morph
      let flags = SIMD4<Float>(
        hidden ? -1 : transparent ? 1 : 0, pickable ? 1 : 0, lit ? 1 : 0, surface)
      // Engine covers have authored metal finishes even when they also ghost in X-ray.
      let solid = part.solid ?? (part.skin && !engine ? 0xE5EBF0 : part.color)
      var color = rgba(xray ? part.color : solid)
      if lit {
        color = rgba(0xFF8120)
      } else if ghost && active && !showAll {
        color = rgba(system.color, alpha: 0.44)
      } else if ghost {
        color = rgba(dark ? 0xB5D3EA : 0x355573, alpha: 0.115)
      } else if faded {
        color = rgba(dark ? 0x829AB1 : 0x547089, alpha: 0.021)
      } else if glass {
        color = rgba(0x6F8FAA, alpha: 0.22)
      } else if dark {
        color += [0.08, 0.08, 0.08, 0]
      }
      // An alpha of 2 tells the shader to paint only the outside, over this trim color.
      if painted, let interior = part.interior { color = rgba(interior, alpha: 2) }
      // Windows are dark from outside and clear from the cabin.
      if part.glazing == true, !xray, !lit, !transparent { color.w = 3 }
      let transform = part.isDynamic ? part.transform(motion, spin: spin) : identity
      materials.append(Appearance(transform: transform, color: color, flags: flags))
    }
    visibleGroups = animationGroups.compactMap { group in
      let visible = group.indices.filter { materials[$0].flags.x >= 0 }
      guard !visible.isEmpty else { return nil }
      visibleInputs.formUnion(group.inputs)
      return Animation(inputs: group.inputs, indices: visible)
    }
    return true
  }

  private func updateTransforms(_ parts: [Part], motion: [String: Float], playing: Bool) -> Bool {
    let oldSpin = spin
    spin = playing ? motion["spin"] ?? 0 : 0
    defer { previousMotion = motion }
    var changed = false
    for group in visibleGroups {
      guard let first = group.indices.first,
        group.inputs.contains(where: { key in
          key == "spin" ? oldSpin != spin : previousMotion[key] != motion[key]
        })
      else { continue }
      changed = true
      let transform = parts[first].transform(motion, spin: spin)
      for i in group.indices {
        let part = parts[i]
        materials[i].transform = transform
        if part.role == "c5" {
          if part.name == "Flap" { materials[i].flags.w = motion["flap"] ?? 0 }
          if part.name == "Slat" { materials[i].flags.w = motion["slat"] ?? 0 }
        }
      }
    }
    return changed
  }

  override func draw(_ rect: CGRect) {
    guard !materials.isEmpty, let descriptor = currentRenderPassDescriptor,
      let drawable = currentDrawable
    else {
      return
    }
    guard let command = render(descriptor) else {
      requestFrame()
      return
    }
    command.present(drawable)
    command.commit()
  }

  // The test target drives the very same passes into a readable offscreen texture.
  func render(_ descriptor: MTLRenderPassDescriptor, pick point: CGPoint? = nil, includeGrid: Bool = true)
    -> MTLCommandBuffer?
  {
    guard !materials.isEmpty, let device, let command = queue?.makeCommandBuffer(),
      let pipeline, let pickPipeline, let vertices, let indices, tables.count == 3,
      available.wait(timeout: .now()) == .success
    else { return nil }
    let table = tables[tableIndex]
    tableIndex = (tableIndex + 1) % tables.count
    materials.withUnsafeBytes {
      table.contents().copyMemory(from: $0.baseAddress!, byteCount: $0.count)
    }
    command.label = "Study model"
    command.addCompletedHandler { [available] _ in available.signal() }
    let camera = presentedOrbit
    let projection = camera.projection
    func encode(_ descriptor: MTLRenderPassDescriptor, passes: [SIMD4<Float>]) {
      guard let encoder = command.makeRenderCommandEncoder(descriptor: descriptor) else { return }
      encoder.setRenderPipelineState(passes[0].x >= 2 ? pickPipeline : pipeline)
      encoder.setFragmentTexture(paint, index: 0)
      encoder.setFragmentTexture(panels[.displays] ?? paint, index: 1)
      encoder.setFragmentTexture(panels[.faces] ?? paint, index: 2)
      encoder.setVertexBuffer(vertices, offset: 0, index: 0)
      encoder.setVertexBuffer(table, offset: 0, index: 1)
      encoder.setVertexBuffer(morph ?? vertices, offset: 0, index: 3)
      for pass in passes {
        if pass.x >= 2 && passes.count > 1 {
          // Keep clip planes and depth ordering within each group. A visible
          // internal part always wins over the X-ray shell along the same ray.
          let near = pass.x == 3 ? 0.5 : 0.0
          encoder.setViewport(
            MTLViewport(
              originX: 0, originY: 0, width: 1, height: 1,
              znear: near, zfar: near + 0.5))
        }
        var frame = Uniforms(projection: projection, eye: SIMD4(camera.eye, 1), pass: pass)
        encoder.setVertexBytes(&frame, length: MemoryLayout<Uniforms>.stride, index: 2)
        encoder.setDepthStencilState(pass.x == 1 ? transparentDepth : opaqueDepth)
        encoder.drawIndexedPrimitives(
          type: .triangle, indexCount: indices.length / 4, indexType: .uint32, indexBuffer: indices,
          indexBufferOffset: 0)
        if pass.x == 0, includeGrid, let groundY, let gridPipeline, let style {
          let spacing: Float = engine ? 0.2 : 1
          let close = simd_smoothstep(Float(2), Float(8), camera.distance / spacing)
          let spotlight = style.focusing || style.step != nil
          let strength: Float =
            spotlight ? 0.08 : style.system == "overview" ? 1 : style.xray ? 0.16 : 0.4
          let opacity = strength * (style.dark ? 0.8 : 1) * (0.2 + 0.8 * close)
          var grid = GridUniforms(
            projection: projection, color: rgba(style.dark ? 0x344956 : 0xB9C4CB, alpha: opacity),
            plane: [groundY, spacing, 0, 0])
          encoder.setRenderPipelineState(gridPipeline)
          encoder.setDepthStencilState(transparentDepth)
          encoder.setVertexBytes(&grid, length: MemoryLayout<GridUniforms>.stride, index: 2)
          encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
          encoder.setRenderPipelineState(pipeline)
        }
      }
      encoder.endEncoding()
    }
    if let point = point ?? pickAt, bounds.width > 0, bounds.height > 0 {
      pickAt = nil
      // Render exactly the tapped ray to a 1×1 ID target, without reading the screen back.
      let x = Float(2 * point.x / bounds.width - 1)
      let y = Float(1 - 2 * point.y / bounds.height)
      if let target = pickTarget(device) {
        let scale = Float(drawableSize.width)
        let pick = SIMD4<Float>(2, x, y, scale)
        encode(target, passes: translucent ? [pick, [3, x, y, scale]] : [pick])
        readPick(target, command: command, device: device)
      }
    }
    encode(descriptor, passes: translucent ? [[0, 0, 0, 0], [1, 0, 0, 0]] : [[0, 0, 0, 0]])
    return command
  }

  private func pickTarget(_ device: MTLDevice) -> MTLRenderPassDescriptor? {
    let target = MTLRenderPassDescriptor()
    let spec = MTLTextureDescriptor.texture2DDescriptor(
      pixelFormat: colorPixelFormat, width: 1, height: 1, mipmapped: false)
    spec.usage = .renderTarget
    spec.storageMode = .private
    guard let color = device.makeTexture(descriptor: spec) else { return nil }
    spec.pixelFormat = depthStencilPixelFormat
    guard let depth = device.makeTexture(descriptor: spec) else { return nil }
    target.colorAttachments[0].texture = color
    target.colorAttachments[0].loadAction = .clear
    target.colorAttachments[0].storeAction = .store
    target.depthAttachment.texture = depth
    target.depthAttachment.loadAction = .clear
    return target
  }

  private func readPick(
    _ target: MTLRenderPassDescriptor, command: MTLCommandBuffer, device: MTLDevice
  ) {
    guard let texture = target.colorAttachments[0].texture,
      let buffer = device.makeBuffer(length: 256, options: .storageModeShared),
      let blit = command.makeBlitCommandEncoder()
    else { return }
    blit.copy(
      from: texture, sourceSlice: 0, sourceLevel: 0, sourceOrigin: MTLOrigin(x: 0, y: 0, z: 0),
      sourceSize: MTLSize(width: 1, height: 1, depth: 1), to: buffer, destinationOffset: 0,
      destinationBytesPerRow: 256, destinationBytesPerImage: 256)
    blit.endEncoding()
    command.addCompletedHandler { [weak self] _ in
      let bgra = buffer.contents().assumingMemoryBound(to: UInt8.self)
      let index = Int(bgra[2]) + 256 * Int(bgra[1]) - 1
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        self.onPick?(self.materials.indices.contains(index) ? index : nil)
      }
    }
  }
}
