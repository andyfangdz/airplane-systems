import MetalKit
import XCTest

#if os(macOS)
  @testable import AirplaneSystemsMac
#else
  @testable import AirplaneSystems
#endif

@MainActor
final class StudyTests: XCTestCase {
  private func session() throws -> StudySession {
    let suite = UUID().uuidString
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    addTeardownBlock { UserDefaults.standard.removePersistentDomain(forName: suite) }
    let session = StudySession(defaults: defaults)
    session.openLibrary()
    XCTAssertNil(session.error)
    return session
  }

  private final class DisplayProbe: StudyDisplay {
    var cycles: [Float] = []
    var elapsedTimes: [Double] = []
    func refresh(_ session: StudySession, elapsed: Double) {
      elapsedTimes.append(elapsed)
      if let cycle = session.motion["cycle"] { cycles.append(cycle) }
    }
  }

  func testLiveMotionAndInspectorUseIndependentUpdates() throws {
    let study = try session()
    study.choose(try XCTUnwrap(study.models.first { $0.id == "io390" }))
    let display = DisplayProbe()
    study.display = display
    let crank = try XCTUnwrap(study.panel.controls.first { $0.id == "cycle" })
    let original = crank.control
    for _ in 0..<3 { study.update(0.05) }
    XCTAssertEqual(Set(display.cycles).count, 3)
    XCTAssertEqual(display.elapsedTimes, Array(repeating: StudySession.tickSeconds, count: 3))
    XCTAssertEqual(display.cycles.last, study.motion["cycle"])
    XCTAssertEqual(crank.control, original)
    study.update(0.05)
    XCTAssertNotEqual(crank.control, original)
    XCTAssertTrue(study.panel.controls.first { $0.id == "cycle" } === crank)
    XCTAssertEqual(study.panel.controls.map(\.control), study.snapshot.controls)
    study.inspector = false
    let hidden = crank.control
    for _ in 0..<6 { study.update(0.05) }
    XCTAssertEqual(display.cycles.count, 10)
    XCTAssertEqual(crank.control, hidden)
    study.inspector = true
    XCTAssertEqual(study.panel.controls.map(\.control), study.snapshot.controls)
    study.update(0.05)
    study.update(key: "throttle", value: 0.85)
    XCTAssertEqual(display.elapsedTimes.last, 0)
    XCTAssertEqual(study.panel.controls.map(\.control), study.snapshot.controls)
    study.update(0.05)
    study.paused = true
    XCTAssertEqual(display.elapsedTimes.last, 0)
    XCTAssertEqual(display.cycles.last, study.motion["cycle"])
    XCTAssertEqual(study.panel.controls.map(\.control), study.snapshot.controls)
    study.choose(try XCTUnwrap(study.models.first { $0.id == "sr20" }))
    XCTAssertNil(study.display)
    XCTAssertEqual(study.panel.readings, study.snapshot.readings)
    XCTAssertFalse(study.panel.controls.contains { $0 === crank })
  }

  func testDisplaySamplesThreeDistinctCrankPosesPerTickAcrossWrap() throws {
    let study = try session()
    study.choose(try XCTUnwrap(study.models.first { $0.id == "io390" }))
    study.update(key: "cycle", value: 718)
    var playback = MotionPlayback()
    for tick in 1...4 {
      let before = study.motion
      study.update(StudySession.tickSeconds)
      let end = Double(tick) * StudySession.tickSeconds
      playback.append(study.motion, from: before, at: end, elapsed: StudySession.tickSeconds)
      for frame in (tick * 3 - 2)...(tick * 3) {
        let pose = try XCTUnwrap(playback.pose(at: Double(frame) / 60))
        let turns = try XCTUnwrap(pose["completedCycles"])
        let fraction = try XCTUnwrap(pose["cycle"])
        XCTAssertEqual((turns + fraction) * 720, 718 + Float(frame) * 1.2, accuracy: 0.001)
      }
    }
    XCTAssertEqual(playback.pose(at: 1), study.motion)
  }

  func testDisplayTakesShortPathAtRotationSeamsAndHonorsUnevenTicks() throws {
    var playback = MotionPlayback()
    let a: MotionPlayback.Motion = [
      "spin": -6, "governor": 0.99, "yaw": 3, "pitch1": 0.1, "flap": 0,
    ]
    let b: MotionPlayback.Motion = [
      "spin": -0.2, "governor": 0.01, "yaw": -3, "pitch-1": 0.1, "flap": 0.6,
    ]
    playback.append(b, from: a, at: 0.06, elapsed: 0.06)
    playback.append(["flap": 1], from: b, at: 0.1, elapsed: 0.04)
    let pose = try XCTUnwrap(playback.pose(at: 0.03))
    XCTAssertEqual(try XCTUnwrap(pose["spin"]), -3.1 - .pi, accuracy: 0.0001)
    XCTAssertEqual(try XCTUnwrap(pose["governor"]), 0, accuracy: 0.0001)
    XCTAssertEqual(try XCTUnwrap(pose["yaw"]), .pi, accuracy: 0.0001)
    XCTAssertEqual(try XCTUnwrap(pose["pitch1"]), 0.05, accuracy: 0.0001)
    XCTAssertEqual(try XCTUnwrap(pose["pitch-1"]), 0.05, accuracy: 0.0001)
    XCTAssertEqual(try XCTUnwrap(playback.pose(at: 0.08)?["flap"]), 0.8, accuracy: 0.0001)
  }

  func testHiddenEngineMotionDoesNotRequestFrames() async throws {
    let study = try session()
    study.choose(try XCTUnwrap(study.models.first { $0.id == "io390" }))
    await study.loadModel()
    let assets = try XCTUnwrap(study.assets)
    let view = StudyView(frame: .zero, device: MTLCreateSystemDefaultDevice())
    try view.prepare(assets, engine: true)
    for systemID in ["case", "drives"] {
      let system = try XCTUnwrap(study.model?.systems.first { $0.id == systemID })
      func changed() -> Bool {
        view.updateAppearance(
          assets.assembly.parts, system: system, xray: true, dark: false, selected: nil,
          step: nil, motion: study.motion, walkIndex: nil, playing: true)
      }
      XCTAssertTrue(changed())
      XCTAssertFalse(changed())
      study.update(0.05)
      XCTAssertEqual(changed(), systemID == "drives")
    }
  }

  // Frozen Apple panel values from 952a4cc after one second at throttle 0.9.
  func testRustEngineResponsesAndBeltContinuity() throws {
    let session = try session()
    let expected = [
      "io390": ["1608", "29.6 inHg", "125.4 hp", "59.6 lb/h"],
      "o360": ["1899", "29.0 inHg", "131.4 hp", "67.0 lb/h"],
      "tsio550k": ["1747", "30.0 inHg", "182.4 hp", "108.6 lb/h"],
      "io360-l2a": ["1391", "29.5 inHg", "94.3 hp", "46.4 lb/h"],
      "io360-m1a": ["1635", "29.5 inHg", "108.5 hp", "52.4 lb/h"],
    ]
    for (id, values) in expected {
      session.choose(try XCTUnwrap(session.models.first { $0.id == id }))
      session.update(key: "$reset")
      let idle = session.snapshot
      session.update(key: "throttle", value: 0.9)
      for _ in 0..<20 { session.update(0.05) }
      XCTAssertNil(session.error)
      XCTAssertEqual(session.snapshot.readings.map { $0[1] }, values, id)
      session.update(key: "idle")
      XCTAssertEqual(session.snapshot.readings, idle.readings)
      session.update(key: "cycle", value: 720)
      XCTAssertEqual(session.motion["cycle"], 1)
      session.update(0.05)
      XCTAssertEqual(session.motion["completedCycles"], 1)
      XCTAssertLessThan(try XCTUnwrap(session.motion["cycle"]), 0.01)
      session.update(key: "$reset")
      XCTAssertEqual(session.snapshot, idle)
      XCTAssertEqual(session.motion["completedCycles"], 0)
    }
  }

  #if os(iOS)
    func testMetalDrawableMatchesActiveDisplay() async throws {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      let scene = try XCTUnwrap(
        scenes.first { $0.activationState == .foregroundActive } ?? scenes.first)
      let window = try XCTUnwrap(scene.keyWindow ?? scene.windows.first)
      let study = try session()
      study.choose(try XCTUnwrap(study.models.first { $0.id == "io390" }))
      await study.loadModel()
      let assets = try XCTUnwrap(study.assets)
      let overview = try XCTUnwrap(study.model?.systems.first { $0.id == "overview" })
      let view = StudyView(frame: .zero, device: MTLCreateSystemDefaultDevice())
      try view.prepare(assets, engine: true)
      view.orbit.reset(overview.cam, mode: .original, focus: nil, overview: assets.assembly.parts)
      view.updateAppearance(
        assets.assembly.parts, system: overview, xray: false, dark: false, selected: nil, step: nil,
        motion: study.motion, walkIndex: nil, playing: false)
      window.addSubview(view)
      defer { view.removeFromSuperview() }
      for size in [CGSize(width: 320, height: 180), CGSize(width: 180, height: 320)] {
        view.frame = CGRect(origin: .zero, size: size)
        view.layoutIfNeeded()
        view.draw()
        try await Task.sleep(for: .milliseconds(100))
        let scale = scene.screen.nativeScale
        let width = Int((size.width * scale).rounded())
        let height = Int((size.height * scale).rounded())
        // On displays with a fractional native scale MetalKit may report
        // contentScaleFactor as the rounded pixel width divided by points.
        XCTAssertEqual((view.contentScaleFactor * size.width).rounded(), CGFloat(width))
        XCTAssertEqual(view.drawableSize, CGSize(width: width, height: height))
        XCTAssertEqual(view.orbit.aspect, Float(width) / Float(height), accuracy: 0.0001)
        // MetalKit applies pending size changes when it creates the render
        // pass. Check the attachments that the renderer actually uses.
        try autoreleasepool {
          let pass = try XCTUnwrap(view.currentRenderPassDescriptor)
          let color = try XCTUnwrap(pass.colorAttachments[0].texture)
          let depth = try XCTUnwrap(pass.depthAttachment.texture)
          print("Metal viewport \(size) at \(scale)× uses \(color.width) × \(color.height) pixels")
          for texture in [color, depth] {
            XCTAssertEqual(texture.width, width)
            XCTAssertEqual(texture.height, height)
          }
          view.draw()
        }
      }
    }
  #endif

  func testWalkAndResizingPreserveStudy() async throws {
    let study = try session()
    let model = try XCTUnwrap(study.models.first { $0.id == "c172s" })
    study.choose(model)
    await study.loadModel()
    let assets = try XCTUnwrap(study.assets)
    let electrical = try XCTUnwrap(model.systems.first { $0.id == "electrical" })
    study.select(electrical)
    // C172S POH Fig. 7-7. The alternate feed keeps the PFD on.
    study.update(key: "cb:ESS:PFD", value: 1)
    XCTAssertEqual(study.snapshot.readings.first { $0[0] == "PFD" }?.last, "On")
    study.update(key: "cb:AV1:PFD", value: 1)
    XCTAssertEqual(study.snapshot.readings.first { $0[0] == "PFD" }?.last, "Off")
    let part = try XCTUnwrap(assets.assembly.parts.firstIndex { !$0.name.isEmpty })
    study.inspect(part)
    let state = study.viewState
    state.orbit.reset(electrical.cam, mode: .original, focus: nil, overview: [])
    state.orbit.zoom(by: 2)
    state.orbit.yaw += 0.3
    state.orbit.pan(12, -8, height: 400)
    let before = state.orbit
    let view = StudyView(frame: .zero, device: MTLCreateSystemDefaultDevice())
    view.cameraState = state
    let readings = study.snapshot
    for (w, h) in [(382, 580), (669, 900), (951, 585), (385, 609), (1366, 1024), (480, 320)] {
      let layout = PanelLayout(
        width: CGFloat(w), height: CGFloat(h), accessibility: false, visible: true)
      view.frame = CGRect(x: 0, y: 0, width: layout.stageWidth, height: layout.stageHeight)
      #if os(macOS)
        view.layoutSubtreeIfNeeded()
      #else
        view.layoutIfNeeded()
      #endif
      XCTAssertEqual(state.orbit.target, before.target)
      XCTAssertEqual(state.orbit.zoomScale, before.zoomScale)
      XCTAssertEqual(state.orbit.yaw, before.yaw)
      XCTAssertEqual(study.selected, part)
      XCTAssertEqual(study.model?.id, model.id)
      XCTAssertEqual(study.snapshot, readings)
    }
    study.resumeWalk()
    study.walk(to: 3)
    state.orbit.zoom(by: 3)
    study.walk(to: nil)
    XCTAssertEqual(state.orbit.zoomScale, before.zoomScale)
    XCTAssertEqual(study.selected, part)
    study.resumeWalk()
    XCTAssertEqual(study.walkIndex, 3)
    study.walk(to: nil)
    study.choose(try XCTUnwrap(study.models.first))
    study.choose(model)
    XCTAssertEqual(study.snapshot.controls.first { $0.id == "cb:ESS:PFD" }?.value, 1)
    study.update(key: "$reset")
    XCTAssertEqual(study.snapshot.controls.first { $0.id == "cb:ESS:PFD" }?.value, 0)
  }

  func testEquipmentAndAnimationTracks() async throws {
    let study = try session()
    study.choose(try XCTUnwrap(study.models.first { $0.id == "sr22t" }))
    await study.loadModel()
    let assembly = try XCTUnwrap(study.assets?.assembly)
    let ice = try XCTUnwrap(assembly.parts.firstIndex { $0.equipment == true })
    study.inspect(ice)
    // Both configurations have 95 checks. The instructions differ in place.
    let equippedSteps = study.walkSteps.map(\.standard)
    XCTAssertTrue(equippedSteps.contains { $0.contains("FIKI") })
    study.update(key: "equip.fiki", value: 0)
    XCTAssertNil(study.selected)
    XCTAssertFalse(study.equipped)
    XCTAssertFalse(study.walkSteps.contains { $0.standard.contains("FIKI") })
    XCTAssertEqual(study.walkSteps.map(\.standard), assembly.standardWalk?.map(\.standard))
    study.update(key: "equip.fiki", value: 1)
    XCTAssertEqual(study.walkSteps.map(\.standard), equippedSteps)

    study.choose(try XCTUnwrap(study.models.first { $0.id == "io390" }))
    await study.loadModel()
    let parts = try XCTUnwrap(study.assets?.assembly.parts)
    study.update(key: "cycle", value: 140)
    XCTAssertTrue(parts.contains { $0.transform(study.motion, spin: 0) != identity })
    study.update(key: "explode", value: 1)
    XCTAssertEqual(study.motion["explode"], 1)
    study.update(key: "takeoff")
    let throttle = study.snapshot.controls.first { $0.id == "throttle" }?.value
    study.update(key: "idle")
    XCTAssertNotEqual(throttle, study.snapshot.controls.first { $0.id == "throttle" }?.value)
    XCTAssertNil(study.error)
  }

  func testAlternatorsTurnOnTheirHousingAxes() async throws {
    let study = try session()
    // Ratios from engines/*/spec.ts and the illustrated TSIO-550-K belt
    // installation in engines/tsio550k/layout.ts. Its ALT 1 is transverse.
    let drives: [(String, String, Float)] = [
      ("io390", "ALT 1", 3.2), ("io390", "ALT 2", 3.2),
      ("io360-l2a", "Alternator", 3.2), ("io360-m1a", "Alternator", 3.2),
      ("o360", "Alternator", 3.2), ("tsio550k", "ALT 1", 3), ("tsio550k", "ALT 2", 2.4),
    ]
    for (id, name, ratio) in drives {
      study.choose(try XCTUnwrap(study.models.first { $0.id == id }))
      await study.loadModel()
      let parts = try XCTUnwrap(study.assets?.assembly.parts)
      let housing = try XCTUnwrap(parts.first { $0.name == name })
      let hub = Point3(point: housing.center)
      let transverse = id == "tsio550k" && name == "ALT 1"
      let axis: Point3 = transverse ? [0, 0, 1] : [1, 0, 0]
      // The simpler engine scenes use an unnamed pulley mesh. Identify it
      // by alignment with the stationary body, independent of animation data.
      let simple = id == "o360" || id == "tsio550k"
      let names =
        simple
        ? [transverse ? "ALT 1 drive pinion" : ""]
        : [name + " pulley", "Rotor shaft, " + name, "Alternator fan, " + name]
      for label in names {
        let part = try XCTUnwrap(
          parts.first {
            $0.name == label && $0.sys.contains("drives")
              && simd_length(simd_cross(Point3(point: $0.center) - hub, axis)) < 1e-6
          }, id + " " + name)
        XCTAssertTrue(part.isDynamic)
        let center = SIMD4(Point3(point: part.center), 1)
        let radial: SIMD4<Float> = [0, 1, 0, 0]
        for spread: Float in [0, 1] {
          let rest = part.transform(["explode": spread], spin: 0) * center
          // Sweep through the 15° export samples, their midpoints and the wrap.
          for step in 0...97 {
            let motion: [String: Float] = [
              "cycle": Float(step % 96) / 96, "completedCycles": Float(step / 96),
              "explode": spread,
            ]
            let transform = part.transform(motion, spin: 0)
            let expected = rotate(Float(step) * 7.5 * ratio * .pi / 180, axis) * radial
            XCTAssertLessThan(simd_length(transform * center - rest), 1e-6, id + " " + label)
            XCTAssertLessThan(simd_length(transform * radial - expected), 1e-5, id + " " + label)
          }
        }
      }
    }
  }

  func testPlaybackScrubEndRestartAndWind() throws {
    let study = try session()
    study.choose(try XCTUnwrap(study.models.first { $0.id == "c5-diego-garcia" }))
    func time() throws -> StudyControl {
      try XCTUnwrap(study.snapshot.controls.first { $0.id == "time" })
    }
    XCTAssertTrue(study.paused)
    study.togglePlayback()
    let end = try XCTUnwrap(time().max)
    study.update(key: "time", value: end)
    XCTAssertTrue(study.paused)
    study.togglePlayback()
    XCTAssertFalse(study.paused)
    XCTAssertEqual(try time().value, try time().min)
    study.choose(try XCTUnwrap(study.models.first { $0.id == "eights-on-pylons" }))
    study.update(key: "phase2")
    XCTAssertGreaterThan(try XCTUnwrap(time().value), 0)
    study.update(key: "wind", value: 0)
    XCTAssertEqual(try time().value, 0)
    XCTAssertEqual(study.motion["wind"], 0)
    XCTAssertNil(study.error)
  }

  func testEveryBundledViewRendersInMetal() async throws {
    let study = try session()
    let device = try XCTUnwrap(MTLCreateSystemDefaultDevice())
    let width = 420
    let height = 320
    func makeTarget(width: Int, height: Int) throws -> MTLRenderPassDescriptor {
      let target = MTLRenderPassDescriptor()
      let spec = MTLTextureDescriptor.texture2DDescriptor(
        pixelFormat: .bgra8Unorm, width: width, height: height, mipmapped: false)
      spec.usage = .renderTarget
      spec.storageMode = .shared
      let color = try XCTUnwrap(device.makeTexture(descriptor: spec))
      target.colorAttachments[0].texture = color
      target.colorAttachments[0].loadAction = .clear
      target.colorAttachments[0].storeAction = .store
      target.colorAttachments[0].clearColor = MTLClearColorMake(0.95, 0.95, 0.97, 1)
      spec.pixelFormat = .depth32Float
      spec.storageMode = .private
      target.depthAttachment.texture = try XCTUnwrap(device.makeTexture(descriptor: spec))
      target.depthAttachment.loadAction = .clear
      return target
    }
    let target = try makeTarget(width: width, height: height)
    let color = try XCTUnwrap(target.colorAttachments[0].texture)
    let large = try makeTarget(width: 1280, height: 960)
    let rect = CGRect(x: 0, y: 0, width: width, height: height)
    var count = 0
    var steps = 0
    for model in study.models {
      let start = CACurrentMediaTime()
      study.choose(model)
      await study.loadModel()
      let assets = try XCTUnwrap(study.assets, model.id)
      steps += assets.assembly.walk.count
      let view = StudyView(frame: rect, device: device)
      try view.prepare(assets, engine: model.category == "Engines")
      view.orbit.aspect = Float(width) / Float(height)
      print(
        "Study load \(model.id) \(Int((CACurrentMediaTime()-start)*1000)) ms including GPU setup")
      for system in model.systems {
        study.select(system)
        study.update(0.05)
        let name = model.id + "-" + system.id
        XCTAssertNil(study.error, name)
        let parts = assets.assembly.parts
        let overview =
          model.id == "eights-on-pylons"
          ? parts.filter { $0.role?.hasPrefix("wind") == true } : parts
        view.orbit.reset(
          system.cam, mode: .original, focus: nil,
          overview: system.id == "overview" || model.category == "Engines" ? overview : [])
        if system.id == "avionics" {
          if model.id == "sr20" { XCTAssertEqual(study.snapshot.flight?.headingText, "360") }
          view.updateDisplays(study.snapshot.flight)
        }
        view.updateAppearance(
          parts, system: system, xray: study.xray, dark: false, selected: nil, step: nil,
          motion: study.motion, walkIndex: nil, playing: true)
        if model.id == "sr20" && ["overview", "engine"].contains(system.id) {
          let picked = expectation(description: "The ID pass picks a named part in " + name)
          view.onPick = { index in
            if let index {
              XCTAssertFalse(parts[index].name.isEmpty)
              XCTAssertNotEqual(parts[index].spotlightOnly, true)
              if system.id == "engine" {
                XCTAssertTrue(parts[index].sys.contains("engine"), parts[index].name)
                XCTAssertFalse(parts[index].skin, "The X-ray shell hid the engine")
              }
            } else {
              XCTFail("Expected a pick")
            }
            picked.fulfill()
          }
          let pick = try XCTUnwrap(view.render(target, pick: CGPoint(x: rect.midX, y: rect.midY)))
          pick.commit()
          await fulfillment(of: [picked], timeout: 5)
          view.onPick = nil
        }
        let command = try XCTUnwrap(view.render(target))
        command.commit()
        await command.completed()
        XCTAssertEqual(command.status, .completed, name)
        var pixels = [UInt32](repeating: 0, count: width * height)
        pixels.withUnsafeMutableBytes {
          color.getBytes(
            $0.baseAddress!, bytesPerRow: width * 4, from: MTLRegionMake2D(0, 0, width, height),
            mipmapLevel: 0)
        }
        XCTAssertTrue(pixels.contains { $0 != pixels[0] }, name)
        try autoreleasepool {
          let data = pixels.withUnsafeBytes { Data($0) }
          let provider = try XCTUnwrap(CGDataProvider(data: data as CFData))
          let image = try XCTUnwrap(
            CGImage(
              width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32,
              bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
              bitmapInfo: [
                .byteOrder32Little,
                CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedFirst.rawValue),
              ], provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent))
          #if os(macOS)
            let attachment = XCTAttachment(image: NSImage(cgImage: image, size: rect.size))
          #else
            let attachment = XCTAttachment(image: UIImage(cgImage: image))
          #endif
          attachment.name = name
          attachment.lifetime = .keepAlways
          add(attachment)
        }
        if system.id == "overview" && ["sr22t", "io390"].contains(model.id) {
          // Serialized offscreen times include CPU and GPU completion, not display FPS.
          view.orbit.aspect = 1280.0 / 960
          var intervals = [Double]()
          var gpu = [Double]()
          for _ in 0..<50 {
            let start = CACurrentMediaTime()
            view.orbit.yaw += 0.02
            let frame = try XCTUnwrap(view.render(large))
            frame.commit()
            await frame.completed()
            XCTAssertEqual(frame.status, .completed)
            intervals.append((CACurrentMediaTime() - start) * 1000)
            if frame.gpuEndTime > frame.gpuStartTime && frame.gpuStartTime > 0 {
              gpu.append((frame.gpuEndTime - frame.gpuStartTime) * 1000)
            }
          }
          view.orbit.aspect = Float(width) / Float(height)
          intervals.sort()
          print("Study orbit \(model.id) 1280x960 ms p50 \(intervals[25]) p95 \(intervals[47])")
          if gpu.count == 50 {
            gpu.sort()
            print("Study GPU \(model.id) ms p50 \(gpu[25]) p95 \(gpu[47])")
          }
        }
        count += 1
      }
    }
    XCTAssertEqual(study.models.count, 20)
    XCTAssertEqual(count, 165)
    XCTAssertEqual(steps, 453)
  }
}
