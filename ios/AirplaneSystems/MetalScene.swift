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
  @MainActor mutating func reset(for study: StudySession, system: StudySystem, assets: StudyAssets)
  {
    let parts = assets.assembly.parts
    let engine = study.model?.category == "Engines"
    let group = engine && system.id != "overview" && study.step == nil
    let isolated = group && study.xray ? parts.filter { $0.sys.contains(system.id) } : []
    var overview: [Part] = []
    if study.step == nil && (system.id == "overview" || engine) {
      overview = isolated.isEmpty ? parts : isolated
      if assets.id == "eights-on-pylons" {
        // Fit the maneuver paths, excluding the surrounding farmland.
        overview = parts.filter { $0.role == "wind0" || $0.role == "wind15" }
      }
    }
    reset(
      study.step?.cam ?? system.cam, mode: study.camera,
      focus: study.focused.map { parts[$0] }, overview: overview,
      centerGroup: !isolated.isEmpty, exploded: group && study.motion["explode"] == 1)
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
      view.study = session
      try view.prepare(assets, engine: session.model?.category == "Engines")
    } catch {
      Task { @MainActor in session.error = error.localizedDescription }
    }
    return view
  }

  private func update(_ view: StudyView) {
    guard let system = session.system, assets.id == session.assets?.id else { return }
    if view.cameraState.revision != session.cameraRevision {
      view.orbit.reset(for: session, system: system, assets: assets)
      view.cameraState.revision = session.cameraRevision
    }
    view.describeZoom(
      "\(session.part?.name ?? system.name), \(Int((100 / view.orbit.zoomScale).rounded())) percent"
    )
    let dark = colors == .dark
    view.clearColor = StudyBackdrop(colors).clear
    view.dark = dark
    view.reduceMotion = reduceMotion
    session.display = view
    view.refresh(session)
    let id = assets.id
    view.onPick = { index in
      guard session.assets?.id == id, session.step == nil else { return }
      if let index, let screen = session.assets?.assembly.parts[index].screen,
        session.system?.id == "avionics", session.panel.displays.image != nil
      {
        session.panel.displays.mfd = screen == "mfd"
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

private func rgba(_ rgb: Int, alpha: Float = 1) -> SIMD4<Float> {
  SIMD4(
    Float((rgb >> 16) & 255) / 255, Float((rgb >> 8) & 255) / 255, Float(rgb & 255) / 255, alpha)
}

final class StudyView: MTKView, StudyDisplay {
  fileprivate var dark = false
  fileprivate var reduceMotion = false

  fileprivate weak var study: StudySession?
  private var playback = MotionPlayback()
  private var link: CADisplayLink?
  private var pendingDraw = false

  func requestFrame() {
    // While animating, submit camera changes and the new pose together.
    if link != nil { pendingDraw = true } else { invalidateSurface() }
  }

  private var visibleInputs = Set<String>()

  fileprivate func stopPlayback() {
    link?.invalidate()
    link = nil
    if pendingDraw {
      pendingDraw = false
      invalidateSurface()
    }
    playback = MotionPlayback()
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
    guard let session = study, session.display === self, let end = playback.end,
      window != nil, session.windowVisible, !session.paused, session.step == nil
    else {
      stopPlayback()
      return
    }
    // Display one solver interval behind real time. Sample on the refresh
    // timeline so main-thread scheduling jitter doesn't modulate shaft speed.
    let time = clock.targetTimestamp - 1.0 / 60 - StudySession.tickSeconds
    if let motion = playback.pose(at: time), motion != previousMotion,
      let parts = session.assets?.assembly.parts,
      updateTransforms(parts, motion: motion, playing: true)
    {
      pendingDraw = true
    }
    if pendingDraw {
      pendingDraw = false
      draw()
    }
    // Allow a late solver tick without tearing down the link every third frame.
    if time > end + StudySession.tickSeconds / 2 { stopPlayback() }
  }

  func refresh(_ session: StudySession, elapsed: Double = 0) {
    guard let assets = session.assets, let system = session.system else { return }
    let step = session.step
    var motion = step?.motion ?? session.motion
    motion["equipment"] = session.equipped ? 1 : 0
    let screenChanged = system.id == "avionics" && updateDisplays(session.panel.displays)
    if elapsed > 0, !session.paused, !reduceMotion, step == nil, window != nil,
      session.windowVisible, style?.system == system.id, style?.equipment == motion["equipment"],
      style?.wind == motion["wind"]
    {
      let last = playback.target ?? previousMotion
      if visibleInputs.contains(where: { last[$0] != motion[$0] }) {
        playback.append(motion, from: previousMotion, at: CACurrentMediaTime(), elapsed: elapsed)
        animate()
      }
      if screenChanged { requestFrame() }
      return
    }
    stopPlayback()
    let moved = updateAppearance(
      assets.assembly.parts, system: system, xray: session.xray, dark: dark,
      selected: session.selected, step: step, motion: motion,
      walkIndex: session.walkIndex, playing: !reduceMotion && step == nil,
      focusing: session.focused != nil && session.focused == session.selected)
    if screenChanged || moved { requestFrame() }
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
  private var pipeline: MTLRenderPipelineState?
  private var opaqueDepth, transparentDepth: MTLDepthStencilState?
  private var vertices, indices, morph: MTLBuffer?
  private var materials = [Appearance]()
  private var paint, cockpit: MTLTexture?
  private var lastImage: CGImage?
  @discardableResult func updateDisplays(_ displays: CockpitDisplays) -> Bool {
    guard let device, let image = displays.image, image !== lastImage else { return false }
    // Each command buffer retains its immutable texture until GPU completion.
    guard
      let texture = try? MTKTextureLoader(device: device).newTexture(
        cgImage: image, options: [.SRGB: false, .generateMipmaps: true])
    else { return false }
    cockpit = texture
    lastImage = image
    return true
  }

  private var pickAt: CGPoint?
  private var spin: Float = 0

  private var engine = false

  func prepare(_ assets: StudyAssets, engine: Bool) throws {
    self.engine = engine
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
    let attachment = descriptor.colorAttachments[0]!
    attachment.pixelFormat = colorPixelFormat
    attachment.isBlendingEnabled = true
    attachment.sourceAlphaBlendFactor = .one
    attachment.destinationAlphaBlendFactor = .oneMinusSourceAlpha
    attachment.sourceRGBBlendFactor = .sourceAlpha
    attachment.destinationRGBBlendFactor = .oneMinusSourceAlpha
    pipeline = try device.makeRenderPipelineState(descriptor: descriptor)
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
      moveCamera(delta, pan: gesture.minimumNumberOfTouches == 2)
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
    orbit.zoom(by: factor)
    describeZoom("\(Int((100 / orbit.zoomScale).rounded())) percent")
    requestFrame()
  }

  private func moveCamera(_ delta: CGPoint, pan: Bool) {
    if pan {
      orbit.pan(Float(delta.x), Float(delta.y), height: Float(max(1, bounds.height)))
    } else {
      orbit.yaw -= Float(delta.x) * 0.009
      orbit.pitch = min(1.569, max(-1.569, orbit.pitch + Float(delta.y) * 0.009))
    }
    requestFrame()
  }

  private func resizeStage(scale: CGFloat) {
    let size = CGSize(
      width: (bounds.width * scale).rounded(), height: (bounds.height * scale).rounded())
    if size.width > 0 && size.height > 0 {
      autoResizeDrawable = false
      let aspect = Float(size.width / size.height)
      if drawableSize != size || orbit.aspect != aspect {
        drawableSize = size
        orbit.aspect = aspect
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
      equipment: motion["equipment"], wind: motion["wind"])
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
        (part.screen != nil && (system.id != "avionics" || step != nil) && !lit)
        || (part.spotlightOnly == true && !lit)
        || (isolated && !active && !lit)
        || !part.visible(equipped: motion["equipment"] != 0)
        || (part.role == "wind0" && motion["wind"] != 0)
        || (part.role == "wind15" && motion["wind"] != 15)
      let morph: Float =
        part.role == "c5"
        ? (part.name == "Flap"
          ? motion["flap"] ?? 0 : part.name == "Slat" ? motion["slat"] ?? 0 : 0) : 0
      let transparent = faded || ghost
      if transparent && !hidden { translucent = true }
      let pickable = !part.name.isEmpty && !hidden && (!transparent || ghost)
      let painted = part.painted == true && !xray && !lit && !transparent
      let display: Float = part.screen == "pfd" ? -2 : -3
      let surface =
        part.screen != nil && !lit && !faded && cockpit != nil ? display : painted ? -1 : morph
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
      } else if dark {
        color += [0.08, 0.08, 0.08, 0]
      }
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
  func render(_ descriptor: MTLRenderPassDescriptor, pick point: CGPoint? = nil)
    -> MTLCommandBuffer?
  {
    guard !materials.isEmpty, let device, let command = queue?.makeCommandBuffer(),
      let pipeline, let vertices, let indices, tables.count == 3,
      available.wait(timeout: .now()) == .success
    else { return nil }
    let table = tables[tableIndex]
    tableIndex = (tableIndex + 1) % tables.count
    materials.withUnsafeBytes {
      table.contents().copyMemory(from: $0.baseAddress!, byteCount: $0.count)
    }
    command.label = "Study model"
    command.addCompletedHandler { [available] _ in available.signal() }
    func encode(_ descriptor: MTLRenderPassDescriptor, passes: [SIMD4<Float>]) {
      guard let encoder = command.makeRenderCommandEncoder(descriptor: descriptor) else { return }
      encoder.setRenderPipelineState(pipeline)
      encoder.setFragmentTexture(paint, index: 0)
      encoder.setFragmentTexture(cockpit ?? paint, index: 1)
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
        var frame = Uniforms(projection: orbit.projection, eye: SIMD4(orbit.eye, 1), pass: pass)
        encoder.setVertexBytes(&frame, length: MemoryLayout<Uniforms>.stride, index: 2)
        encoder.setDepthStencilState(pass.x == 1 ? transparentDepth : opaqueDepth)
        encoder.drawIndexedPrimitives(
          type: .triangle, indexCount: indices.length / 4, indexType: .uint32, indexBuffer: indices,
          indexBufferOffset: 0)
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
