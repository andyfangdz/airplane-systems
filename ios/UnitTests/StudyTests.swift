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

  func testGDUDisplaysAndElectricalReversion() async throws {
    let study = try session()
    let displays = study.panel.displays
    func halves() async throws -> (Data, Data) {
      await displays.finishDrawing()
      let image = try XCTUnwrap(displays.image)
      XCTAssertEqual(image.width, 2048)
      XCTAssertEqual(image.height, 768)
      let pixels = try XCTUnwrap(image.dataProvider?.data) as Data
      var left = Data()
      var right = Data()
      // Sample both halves of the atlas, independently of row padding.
      pixels.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) in
        for y in stride(from: 2, to: image.height, by: 8) {
          for x in stride(from: 2, to: image.width / 2, by: 8) {
            let index = y * image.bytesPerRow + x * 4
            left.append(contentsOf: bytes[index..<(index + 3)])
            right.append(contentsOf: bytes[(index + 4096)..<(index + 4099)])
          }
        }
      }
      return (left, right)
    }
    for id in ["c172s", "c182t", "da40", "sr20", "sr22t"] {
      let model = try XCTUnwrap(study.models.first { $0.id == id })
      study.choose(model)
      study.select(try XCTUnwrap(model.systems.first { $0.id == "avionics" }))
      study.paused = true
      let normal = try await halves()
      XCTAssertNotEqual(normal.0, normal.1, id)
      XCTAssertTrue(
        normal.0.contains(where: { $0 > 0 }) && normal.1.contains(where: { $0 > 0 }), id)
      let atlas = try XCTUnwrap(displays.image)
      displays.update(study.snapshot.flight)
      await displays.finishDrawing()
      XCTAssertTrue(displays.image === atlas, "Unchanged display should reuse the atlas")
      #if os(macOS)
        let attachment = XCTAttachment(
          image: NSImage(cgImage: atlas, size: NSSize(width: atlas.width, height: atlas.height)))
      #else
        let attachment = XCTAttachment(image: UIImage(cgImage: atlas))
      #endif
      attachment.name = id + "-GDU"
      attachment.lifetime = .keepAlways
      add(attachment)
      study.update(key: "avx.backup", value: 1)
      let backup = try await halves()
      XCTAssertTrue(backup.0 == backup.1 && backup.0 != normal.0, id)
      study.update(key: "avx.backup", value: 0)
      study.inspector = false
      study.update(key: "avx.pfdFail", value: 1)
      let reverted = try await halves()
      XCTAssertFalse(reverted.0.contains(where: { $0 != 0 }), id)
      XCTAssertTrue(reverted.1.contains(where: { $0 != 0 }), id)
      XCTAssertTrue(displays.mfd)
      study.inspector = true
      if id.hasPrefix("sr") {
        // Cirrus has two MFD feeds and no independent MFD failure switch.
        study.select(try XCTUnwrap(model.systems.first { $0.id == "electrical" }))
        study.update(key: "cb:MFD A", value: 1)
        study.update(key: "cb:MFD B", value: 1)
        study.select(try XCTUnwrap(model.systems.first { $0.id == "avionics" }))
      } else {
        study.update(key: "avx.mfdFail", value: 1)
      }
      let dark = try await halves()
      XCTAssertFalse(dark.0.contains(where: { $0 != 0 }) || dark.1.contains(where: { $0 != 0 }), id)
      XCTAssertNil(study.error)
    }
  }

  func testEveryCockpitFaceIsDrawnWithXrayOff() async throws {
    let study = try session()
    for id in ["sr20", "sr22t", "c172s", "c182t", "da40", "m20c", "falcon6x"] {
      study.choose(try XCTUnwrap(study.models.first { $0.id == id }))
      await study.loadModel()
      study.paused = true
      study.xray = false
      await study.faces.finishDrawing()
      let atlas = try XCTUnwrap(study.assets?.assembly.faces, id)
      let image = try XCTUnwrap(study.faces.image, id)
      XCTAssertEqual([image.width, image.height], [atlas.width, atlas.height], id)
      let pixels = try XCTUnwrap(image.dataProvider?.data) as Data
      for face in atlas.items {
        var colors = Set<[UInt8]>()
        for y in stride(from: Int(face.y), to: Int(face.y + face.h), by: 3) {
          for x in stride(from: Int(face.x), to: Int(face.x + face.w), by: 3) {
            let i = pixels.startIndex + y * image.bytesPerRow + x * 4
            colors.insert(Array(pixels[i..<(i + 3)]))
          }
        }
        XCTAssertGreaterThan(colors.count, 3, "\(id) \(face.key) is blank")
      }
      // Turning X-ray on and off keeps the same instruments.
      study.xray = true
      study.xray = false
      await study.faces.finishDrawing()
      XCTAssertNotNil(study.faces.image, id)
    }
    XCTAssertNil(study.error)
  }

  func testGDUAutopilotAndPitotStudy() async throws {
    let study = try session()
    let plane = try XCTUnwrap(study.models.first { $0.id == "c172s" })
    study.choose(plane)
    study.select(try XCTUnwrap(plane.systems.first { $0.id == "autopilot" }))
    let screens = study.panel.displays
    await screens.finishDrawing()
    let autopilot = try XCTUnwrap(screens.image)
    study.update(key: "fs:hdgBug", value: 230)
    await screens.finishDrawing()
    XCTAssertFalse(screens.image === autopilot)
    study.choose(try XCTUnwrap(study.models.first { $0.id == "pitot-static" }))
    XCTAssertNil(screens.image)
    study.update(key: "avionics", value: 1)
    XCTAssertTrue(screens.singleDisplay)
    XCTAssertFalse(screens.mfd)
    await screens.finishDrawing()
    let working = try XCTUnwrap(screens.image)
    study.update(key: "adc", value: 1)
    await screens.finishDrawing()
    XCTAssertNil(study.snapshot.flight?.airspeed)
    XCTAssertFalse(screens.image === working)
    // Pull the power while the painter is still busy with the last page.
    study.update(key: "adc", value: 0)
    study.update(key: "avionics", value: 0)
    await screens.finishDrawing()
    XCTAssertNil(screens.image)
    XCTAssertNil(study.error)
  }

  private final class DisplayProbe: StudyDisplay {
    var cycles: [Float] = []
    var elapsedTimes: [Double] = []
    var pictures = 0
    func refreshDisplays(_ session: StudySession) { pictures += 1 }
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

  func testEngineCameraFramesTheIsolatedAndExplodedGroup() async throws {
    let study = try session()
    let engine = try XCTUnwrap(study.models.first { $0.id == "io390" })
    study.choose(engine)
    await study.loadModel()
    let assets = try XCTUnwrap(study.assets)
    let drives = try XCTUnwrap(engine.systems.first { $0.id == "drives" })
    study.select(drives)
    let parts = assets.assembly.parts
    let index = try XCTUnwrap(parts.firstIndex { $0.sys.contains(drives.id) })
    let shift = Point3(point: try XCTUnwrap(parts[index].motion["explode"]?.last))
    var orbit = Orbit()
    orbit.aspect = 1.4
    orbit.reset(for: study, system: drives, assets: assets)
    let isolated = orbit
    let revision = study.cameraRevision
    orbit.zoom(by: 2)
    orbit.pan(8, 5, height: 300)
    let panned = orbit.target
    orbit.aspect = 0.65
    XCTAssertEqual(orbit.target, panned)
    XCTAssertEqual(orbit.zoomScale, 0.5)
    study.xray = false
    study.update(0.05)
    XCTAssertEqual(study.cameraRevision, revision)
    orbit.aspect = isolated.aspect
    orbit.reset(for: study, system: drives, assets: assets)
    XCTAssertEqual(orbit.target, Point3(point: drives.cam[1]))
    XCTAssertGreaterThan(orbit.distance, 1.5 * isolated.distance)

    study.xray = true
    study.update(key: "explode", value: 1)
    XCTAssertEqual(study.cameraRevision, revision + 1)
    orbit.reset(for: study, system: drives, assets: assets)
    XCTAssertLessThan(simd_length(orbit.target - isolated.target - shift), 0.0001)
    XCTAssertEqual(orbit.distance, isolated.distance, accuracy: 0.0001)
    study.viewState.orbit = orbit
    study.viewState.revision = study.cameraRevision
    study.inspect(index, focus: true)
    orbit.reset(for: study, system: drives, assets: assets)
    XCTAssertEqual(orbit.target, Point3(point: parts[index].center) + shift)
    study.update(key: "explode", value: 0)
    XCTAssertEqual(study.focused, index)
    orbit.reset(for: study, system: drives, assets: assets)
    XCTAssertEqual(orbit.target, Point3(point: parts[index].center))
    study.inspect(nil)
    // The group moved back during focus. Metal needs to reframe it rather
    // than restore the stale exploded view.
    XCTAssertNotEqual(study.viewState.revision, study.cameraRevision)
  }

  func testAirplaneSystemsFitEveryStageShape() async throws {
    let study = try session()
    for model in study.models where model.category == "Airplanes" {
      study.choose(model)
      await study.loadModel()
      let assets = try XCTUnwrap(study.assets)
      let parts = assets.assembly.parts
      for system in model.systems where !["overview", "avionics"].contains(system.id) {
        study.select(system)
        let name = model.id + " " + system.id
        let framing = Orbit.framing(system, parts: parts, equipped: study.equipped)
        var orbit = Orbit()
        // A phone with and without the inspector, then a desktop window.
        for aspect: Float in [1.4, 0.6, 1] {
          orbit.aspect = aspect
          orbit.reset(for: study, system: system, assets: assets)
          for part in framing.parts {
            let center = Point3(point: part.center)
            let e = Point3(point: part.extent)
            for i in 0..<8 {
              let corner =
                center
                + Point3(i & 1 == 0 ? e.x : -e.x, i & 2 == 0 ? e.y : -e.y, i & 4 == 0 ? e.z : -e.z)
              let p = orbit.projection * SIMD4(corner, 1)
              XCTAssertGreaterThan(p.w, 0, name)
              XCTAssertLessThan(max(abs(p.x), abs(p.y)) / p.w, 1, "\(name) \(part.name) \(aspect)")
            }
          }
        }
        // Wings and tail stay in every view that shows the whole airplane.
        if ["airframe", "controls", "fuel", "lighting"].contains(system.id) {
          XCTAssertFalse(framing.closeUp, name)
        }
        if ["engine", "propeller"].contains(system.id) { XCTAssertTrue(framing.closeUp, name) }
      }
    }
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
    func testFullScreenInstrumentsStayLiveWithoutUpdatingTheCoveredCockpit() async throws {
      let study = try session()
      let plane = try XCTUnwrap(study.models.first { $0.id == "c172s" })
      study.choose(plane)
      study.select(try XCTUnwrap(plane.systems.first { $0.id == "avionics" }))
      let probe = DisplayProbe()
      study.display = probe
      let displays = study.panel.displays
      await displays.finishDrawing()
      let before = try XCTUnwrap(displays.image)
      probe.pictures = 0
      displays.expanded = true
      study.update(key: "fs:hdgBug", value: 230)
      for _ in 0..<6 { study.update(StudySession.tickSeconds) }
      await displays.finishDrawing()
      XCTAssertNotNil(displays.image)
      XCTAssertFalse(before === displays.image)
      XCTAssertEqual(probe.pictures, 0)
      XCTAssertTrue(probe.elapsedTimes.isEmpty)
      displays.expanded = false
      study.update(key: "fs:hdgBug", value: 231)
      XCTAssertEqual(probe.elapsedTimes, [0])
      await displays.finishDrawing()
      XCTAssertEqual(probe.pictures, 1)
    }

    func testExplodeAndReassembleWhilePaused() async throws {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      let scene = try XCTUnwrap(scenes.first { $0.activationState == .foregroundActive } ?? scenes.first)
      let window = try XCTUnwrap(scene.keyWindow ?? scene.windows.first)
      let study = try session()
      let model = try XCTUnwrap(study.models.first { $0.id == "io390" })
      study.choose(model)
      await study.loadModel()
      study.select(try XCTUnwrap(model.systems.first { $0.id == "overview" }))
      study.paused = true
      let assets = try XCTUnwrap(study.assets)
      let view = StudyView(
        frame: CGRect(x: 0, y: 0, width: 240, height: 180), device: MTLCreateSystemDefaultDevice())
      try view.prepare(assets, engine: true)
      window.addSubview(view)
      defer { view.removeFromSuperview() }
      study.display = view
      view.refresh(study)
      view.orbit.yaw += 0.2
      view.orbit.zoom(by: 1.2)
      let installed = view.orbit
      let cycle = study.motion["cycle"]
      let start = CACurrentMediaTime()
      study.update(key: "explode", value: 1)
      let destination = view.orbit
      XCTAssertGreaterThan(destination.distance, installed.distance)
      XCTAssertEqual(destination.yaw, installed.yaw)
      XCTAssertEqual(destination.zoomScale, installed.zoomScale)
      XCTAssertEqual(view.assemblySeparation, 0)
      XCTAssertEqual(view.presentedOrbit.distance, installed.distance, accuracy: 0.0001)
      view.displayFrame(at: start + 0.175)
      XCTAssertEqual(try XCTUnwrap(view.assemblySeparation), 0.0625, accuracy: 0.02)
      view.displayFrame(at: start + 0.35)
      let halfway = try XCTUnwrap(view.assemblySeparation)
      XCTAssertEqual(halfway, 0.5, accuracy: 0.03)
      let midway = view.presentedOrbit.distance
      XCTAssertEqual(
        midway, installed.distance + (destination.distance - installed.distance) * halfway,
        accuracy: 0.0001)

      // Reverse between frames and refresh the inspector during the return.
      let turn = CACurrentMediaTime()
      study.update(key: "explode", value: 0)
      view.refresh(study)
      XCTAssertEqual(view.assemblySeparation, halfway)
      XCTAssertEqual(view.presentedOrbit.distance, midway, accuracy: 0.0001)
      view.displayFrame(at: turn + 0.35)
      XCTAssertEqual(try XCTUnwrap(view.assemblySeparation), halfway / 2, accuracy: 0.03)
      view.displayFrame(at: turn + 1)
      XCTAssertEqual(view.assemblySeparation, 0)
      XCTAssertEqual(study.motion["cycle"], cycle)

      view.reduceMotion = true
      study.update(key: "explode", value: 1)
      XCTAssertEqual(view.assemblySeparation, 1)
      XCTAssertEqual(view.presentedOrbit.distance, destination.distance, accuracy: 0.0001)
    }

    func testCameraFliesBetweenViewsAndCoasts() async throws {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      let scene = try XCTUnwrap(scenes.first { $0.activationState == .foregroundActive } ?? scenes.first)
      let window = try XCTUnwrap(scene.keyWindow ?? scene.windows.first)
      let study = try session()
      let model = try XCTUnwrap(study.models.first { $0.id == "sr20" })
      study.choose(model)
      await study.loadModel()
      study.paused = true
      let assets = try XCTUnwrap(study.assets)
      let view = StudyView(
        frame: CGRect(x: 0, y: 0, width: 240, height: 180), device: MTLCreateSystemDefaultDevice())
      view.cameraState = study.viewState
      try view.prepare(assets, engine: false)
      window.addSubview(view)
      defer { view.removeFromSuperview() }
      study.display = view
      view.refresh(study)
      // The first view of a model appears in place.
      XCTAssertFalse(view.cameraState.moving)

      let overview = view.presentedOrbit
      var start = CACurrentMediaTime()
      study.select(try XCTUnwrap(model.systems.first { $0.id == "engine" }))
      view.refresh(study)
      XCTAssertTrue(view.cameraState.moving)
      XCTAssertEqual(view.presentedOrbit.target, overview.target)
      XCTAssertEqual(view.presentedOrbit.distance, overview.distance, accuracy: 0.0001)
      let engine = view.orbit
      XCTAssertNotEqual(engine.target, overview.target)
      view.displayFrame(at: start + 0.5)
      let middle = view.presentedOrbit
      XCTAssertEqual(middle.distance, (overview.distance + engine.distance) / 2, accuracy: 0.3)
      // A new sample of the paused study must not end the flight.
      view.refresh(study)
      XCTAssertTrue(view.cameraState.moving)
      view.displayFrame(at: start + 1.1)
      XCTAssertFalse(view.cameraState.moving)
      XCTAssertEqual(view.presentedOrbit.target, engine.target)

      // Focus on a part and return to the saved view, both in flight.
      let part = try XCTUnwrap(assets.assembly.parts.firstIndex { $0.name == "GSU 75 ADAHRS 1" })
      start = CACurrentMediaTime()
      study.inspect(part, focus: true)
      view.refresh(study)
      XCTAssertTrue(view.cameraState.moving)
      view.displayFrame(at: start + 1.1)
      let focus = view.presentedOrbit
      start = CACurrentMediaTime()
      study.inspect(nil)
      view.refresh(study)
      XCTAssertTrue(view.cameraState.moving)
      XCTAssertEqual(view.presentedOrbit.target, focus.target)
      view.displayFrame(at: start + 1.1)
      XCTAssertEqual(view.presentedOrbit.target, engine.target)
      XCTAssertEqual(view.presentedOrbit.distance, engine.distance, accuracy: 0.0001)

      // A touch stops the camera where it is.
      start = CACurrentMediaTime()
      study.orient(.top)
      view.refresh(study)
      view.displayFrame(at: start + 0.4)
      let caught = view.presentedOrbit
      view.holdCamera()
      XCTAssertFalse(view.cameraState.moving)
      XCTAssertEqual(view.presentedOrbit.pitch, caught.pitch, accuracy: 0.0001)
      XCTAssertEqual(view.presentedOrbit.distance, caught.distance, accuracy: 0.0001)

      // A slow release stays put. A flick keeps turning, then settles.
      view.release(CGPoint(x: 20, y: 0), pan: false)
      XCTAssertNil(view.coast)
      let yaw = view.orbit.yaw
      start = CACurrentMediaTime()
      view.release(CGPoint(x: 600, y: 0), pan: false)
      XCTAssertNotNil(view.coast)
      for frame in 1...240 { view.displayFrame(at: start + Double(frame) / 60) }
      XCTAssertNil(view.coast)
      XCTAssertEqual(yaw - view.orbit.yaw, 600 / 5.003 * 0.009, accuracy: 0.03)

      // The walk moves between stations, and Reduce Motion cuts.
      study.walk(to: 0)
      view.refresh(study)
      XCTAssertTrue(view.cameraState.moving)
      view.reduceMotion = true
      study.walk(to: 1)
      view.refresh(study)
      XCTAssertFalse(view.cameraState.moving)
      XCTAssertEqual(view.presentedOrbit.target, view.orbit.target)
      view.release(CGPoint(x: 600, y: 0), pan: false)
      XCTAssertNil(view.coast)
    }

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

  func testStudyPanesRespectTheFoldAndRestoreTheUserSplit() {
    // Measured detail bounds on Duo in Device Hub. Only the safe content
    // area belongs to the app. The hinge is centered on the entire display.
    let vertical = CGRect(x: 435.5, y: -82, width: 80, height: 669)
    let horizontal = CGRect(x: 0, y: 353.5, width: 669, height: 80)
    func panel(_ width: CGFloat, _ height: CGFloat, _ division: CGRect? = nil) -> PanelLayout {
      PanelLayout(
        width: width, height: height, accessibility: false, visible: true,
        fold: StudyFold(size: CGSize(width: width, height: height), division: division),
        wideShare: 0.55, tallShare: 0.6)
    }
    let book = panel(867, 553, vertical)
    XCTAssertTrue(book.sideBySide)
    XCTAssertEqual(book.stageWidth, vertical.minX)
    XCTAssertEqual(book.stageWidth + book.gap, vertical.maxX)
    XCTAssertNil(book.limits)

    let desk = panel(669, 835, horizontal)
    XCTAssertFalse(desk.sideBySide)
    XCTAssertEqual(desk.stageHeight, horizontal.minY)
    XCTAssertEqual(desk.stageHeight + desk.gap, horizontal.maxY)
    XCTAssertNil(desk.limits)

    XCTAssertEqual(panel(867, 553).stageWidth, 867 * 0.55, accuracy: 0.01)
    XCTAssertEqual(panel(669, 835).stageHeight, 835 * 0.6, accuracy: 0.01)
    XCTAssertEqual(panel(382, 562).stageHeight, 562 * 0.6, accuracy: 0.01)
    XCTAssertEqual(panel(382, 562, vertical).gap, 0)
    XCTAssertEqual(panel(585, 835, vertical).gap, 0)
    XCTAssertNil(panel(594, 350).limits)
    let large = PanelLayout(
      width: 382, height: 562, accessibility: false, visible: true, tallShare: 0.95)
    XCTAssertGreaterThanOrEqual(562 - large.stageHeight, 180)
    let full = PanelLayout(
      width: 867, height: 553, accessibility: false, visible: false, wideShare: 0.65)
    XCTAssertEqual(full.stageWidth, 867)
    XCTAssertNil(full.limits)
  }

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
    let state = study.viewState
    func applyCamera() {
      state.orbit.reset(for: study, system: electrical, assets: assets)
      state.revision = study.cameraRevision
    }
    study.orient(.side)
    applyCamera()
    state.orbit.zoom(by: 1.5)
    state.orbit.pan(-16, 12, height: 400)
    let systemView = state.orbit
    // A manual close-up followed by a search should retain one return view.
    let other = try XCTUnwrap(assets.assembly.parts.lastIndex { !$0.name.isEmpty })
    study.inspect(other)
    study.orient(.original, focus: other)
    applyCamera()
    study.inspect(part, focus: true)
    applyCamera()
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
    study.inspector = false
    study.resumeWalk()
    XCTAssertTrue(study.inspector)
    study.inspector = false
    study.walk(to: 1)
    XCTAssertFalse(study.inspector)
    study.walk(to: 0)
    XCTAssertFalse(study.inspector)
    study.inspector = true
    study.walk(to: 3)
    state.orbit.zoom(by: 3)
    study.walk(to: nil)
    XCTAssertFalse(study.inspector)
    XCTAssertEqual(state.orbit.zoomScale, before.zoomScale)
    XCTAssertEqual(study.selected, part)
    XCTAssertEqual(study.focused, part)
    XCTAssertEqual(state.orbit.target, before.target)
    let aspect = state.orbit.aspect
    study.inspect(nil)
    XCTAssertNil(study.focused)
    XCTAssertEqual(study.camera, .side)
    XCTAssertEqual(state.revision, study.cameraRevision)
    XCTAssertEqual(state.orbit.aspect, aspect)
    XCTAssertEqual(state.orbit.target, systemView.target)
    XCTAssertEqual(state.orbit.zoomScale, systemView.zoomScale)
    XCTAssertEqual(state.orbit.yaw, systemView.yaw)
    // An explicit reset while focused discards the return point.
    study.inspect(part, focus: true)
    applyCamera()
    study.orient(.original)
    applyCamera()
    let reset = state.orbit
    study.inspect(nil)
    XCTAssertEqual(study.camera, .original)
    XCTAssertEqual(state.orbit.target, reset.target)
    XCTAssertEqual(state.orbit.zoomScale, reset.zoomScale)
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

  #if os(macOS) && EXPORT_LIBRARY_PREVIEWS
    // Write a new catalog fragment in the test sandbox. Never modify the checkout
    // while Xcode is using it, or load additional meshes while browsing the app.
    private func writePreview(
      _ id: String, image: CGImage, pixels: [UInt32], to directory: URL
    ) throws {
      // The offscreen pass is premultiplied BGRA on a transparent background.
      var left = image.width
      var right = -1
      var top = image.height
      var bottom = -1
      for index in pixels.indices where pixels[index] >> 24 != 0 {
        let x = index % image.width
        let y = index / image.width
        left = min(left, x)
        right = max(right, x)
        top = min(top, y)
        bottom = max(bottom, y)
      }
      let crop = CGRect(x: left, y: top, width: right - left + 1, height: bottom - top + 1)
      let subject = try XCTUnwrap(image.cropping(to: crop))
      let scale = min(192 / crop.width, 144 / crop.height, 1)
      let width = Int((crop.width * scale).rounded())
      let height = Int((crop.height * scale).rounded())
      let context = try XCTUnwrap(
        CGContext(
          data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
          space: CGColorSpaceCreateDeviceRGB(),
          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
      context.interpolationQuality = .high
      context.draw(subject, in: CGRect(x: 0, y: 0, width: width, height: height))
      let preview = try XCTUnwrap(context.makeImage())
      let png = try XCTUnwrap(
        NSBitmapImageRep(cgImage: preview).representation(using: .png, properties: [:]))
      let set = directory.appending(path: "preview-\(id).imageset")
      try FileManager.default.createDirectory(at: set, withIntermediateDirectories: true)
      try png.write(to: set.appending(path: "preview.png"))
      let metadata = """
        {
          "images": [{ "filename": "preview.png", "idiom": "universal", "scale": "1x" }],
          "info": { "author": "xcode", "version": 1 }
        }

        """
      try metadata.write(
        to: set.appending(path: "Contents.json"), atomically: true, encoding: .utf8)
    }
  #endif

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
      // Resolve the same four samples per pixel as the view on screen.
      target.colorAttachments[0].resolveTexture = try XCTUnwrap(device.makeTexture(descriptor: spec))
      spec.textureType = .type2DMultisample
      spec.sampleCount = StudyView.samples
      spec.storageMode = .private
      target.colorAttachments[0].texture = try XCTUnwrap(device.makeTexture(descriptor: spec))
      target.colorAttachments[0].loadAction = .clear
      target.colorAttachments[0].storeAction = .multisampleResolve
      target.colorAttachments[0].clearColor = StudyBackdrop(.light).clear
      spec.pixelFormat = .depth32Float
      target.depthAttachment.texture = try XCTUnwrap(device.makeTexture(descriptor: spec))
      target.depthAttachment.loadAction = .clear
      return target
    }
    func capture(
      _ view: StudyView, in target: MTLRenderPassDescriptor, name: String, includeGrid: Bool = true
    ) async throws -> (CGImage, [UInt32])
    {
      let color = try XCTUnwrap(target.colorAttachments[0].resolveTexture)
      let width = color.width
      let height = color.height
      let command = try XCTUnwrap(view.render(target, includeGrid: includeGrid))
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
      return (image, pixels)
    }
    let target = try makeTarget(width: width, height: height)
    #if os(macOS) && EXPORT_LIBRARY_PREVIEWS
      let previews = URL.temporaryDirectory.appending(path: "LibraryPreviews-\(UUID().uuidString)")
      print("Library previews: \(previews.path)")
      let previewTarget = try makeTarget(width: width * 2, height: height * 2)
      previewTarget.colorAttachments[0].clearColor = MTLClearColorMake(0, 0, 0, 0)
    #endif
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
        view.orbit.reset(for: study, system: system, assets: assets)
        if system.id == "avionics" {
          if model.id == "sr20" { XCTAssertEqual(study.snapshot.flight?.headingText, "360") }
          await study.panel.displays.finishDrawing()
          view.refreshDisplays(study)
          await view.finishUpload()
        }
        #if os(macOS) && EXPORT_LIBRARY_PREVIEWS
          if system.id == "overview" {
            view.updateAppearance(
              parts, system: system, xray: false, dark: false, selected: nil, step: nil,
              motion: study.motion, walkIndex: nil, playing: true)
            let (image, pixels) = try await capture(view, in: previewTarget, name: name, includeGrid: false)
            try writePreview(model.id, image: image, pixels: pixels, to: previews)
          }
        #endif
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
        let (image, pixels) = try await capture(view, in: target, name: name)
        if assets.assembly.groundY != nil || model.category == "Engines" {
          // Verify the model itself still renders independently of the floor.
          let (_, isolated) = try await capture(view, in: target, name: name, includeGrid: false)
          if system.id == "overview" && ["sr20", "io390"].contains(model.id) {
            let background = isolated[0]
            let lines = pixels.indices.filter { isolated[$0] == background && pixels[$0] != background }
            XCTAssertGreaterThan(lines.count, width, name)
            // Antialiasing blends the outline with whatever is behind it. The
            // floor must not show through anywhere inside the outline.
            let solid = pixels.indices.filter { i in
              [0, -1, 1, -width, width].allSatisfy {
                pixels.indices.contains(i + $0) && isolated[i + $0] != background
              }
            }
            let unobscured = solid.filter { pixels[$0] == isolated[$0] }
            XCTAssertGreaterThan(unobscured.count, solid.count * 99 / 100, name)
          }
        }
        autoreleasepool {
          #if os(macOS)
            let attachment = XCTAttachment(image: NSImage(cgImage: image, size: rect.size))
          #else
            let attachment = XCTAttachment(image: UIImage(cgImage: image))
          #endif
          attachment.name = name
          attachment.lifetime = .keepAlways
          add(attachment)
        }
        if model.id == "sr20" && system.id == "overview" {
          // The unit sits behind the PFD. A focus operation must show and
          // pick the unit even with the normal exterior view selected.
          let unit = try XCTUnwrap(parts.firstIndex { $0.name == "GSU 75 ADAHRS 1" })
          study.inspect(unit, focus: true)
          view.orbit.reset(for: study, system: system, assets: assets)
          view.refresh(study)
          let focus = expectation(description: "Pick the focused ADAHRS")
          view.onPick = { index in
            XCTAssertEqual(index, unit)
            focus.fulfill()
          }
          let hit = try XCTUnwrap(view.render(target, pick: CGPoint(x: rect.midX, y: rect.midY)))
          hit.commit()
          await fulfillment(of: [focus], timeout: 5)
          view.onPick = nil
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
