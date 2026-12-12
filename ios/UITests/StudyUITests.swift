import XCTest

@MainActor
final class StudyUITests: XCTestCase {
  private func start(_ model: String, _ system: String, arguments: [String] = []) -> XCUIApplication
  {
    continueAfterFailure = false
    let app = XCUIApplication()
    app.launchArguments = ["-model", model, "-system." + model, system] + arguments
    app.launch()
    XCTAssertTrue(app.buttons["Find a part"].waitForExistence(timeout: 40))
    return app
  }

  func testInspectorAndPartSelectionSurviveRotation() {
    let app = start("sr20", "overview")
    app.buttons["Find a part"].tap()
    let search = app.searchFields.firstMatch
    XCTAssertTrue(search.waitForExistence(timeout: 10))
    search.tap()
    search.typeText("ZZZ999")
    let clear = app.buttons["Clear search"]
    XCTAssertTrue(clear.waitForExistence(timeout: 5))
    clear.tap()
    search.tap()
    search.typeText("GSU 75 ADAHRS 1")
    let part = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "GSU 75 ADAHRS 1"))
      .firstMatch
    XCTAssertTrue(part.waitForExistence(timeout: 10))
    part.tap()
    XCTAssertTrue(app.buttons["Deselect"].waitForExistence(timeout: 10))
    XCUIDevice.shared.orientation = .landscapeLeft
    defer { XCUIDevice.shared.orientation = .portrait }
    app.buttons["Hide inspector"].tap()
    app.buttons["Show inspector"].tap()
    XCTAssertTrue(app.buttons["Deselect"].waitForExistence(timeout: 10))
    XCTAssertTrue(app.staticTexts["GSU 75 ADAHRS 1"].exists)
  }

  func testOverviewSystemAndInspectorPages() {
    let app = start("sr20", "overview")
    app.buttons["Pause"].tap()
    let pages = app.segmentedControls["inspectorPages"]
    let controls = app.buttons["system.controls"]
    XCTAssertTrue(controls.waitForExistence(timeout: 10))
    controls.tap()
    XCTAssertTrue(pages.buttons["Controls"].waitForExistence(timeout: 5))
    XCTAssertTrue(pages.buttons["Controls"].isSelected)
    let pitch = app.sliders.firstMatch
    XCTAssertTrue(pitch.waitForExistence(timeout: 5))
    pitch.adjust(toNormalizedSliderPosition: 0.75)
    let position = pitch.normalizedSliderPosition
    pages.buttons["Notes"].tap()
    XCTAssertTrue(app.staticTexts["Flight controls"].firstMatch.waitForExistence(timeout: 5))
    app.buttons["Hide inspector"].tap()
    app.buttons["Show inspector"].tap()
    XCTAssertTrue(pages.buttons["Notes"].isSelected)
    pages.buttons["Controls"].tap()
    XCTAssertEqual(pitch.normalizedSliderPosition, position, accuracy: 0.02)
    XCTAssertTrue(app.buttons["Play"].exists)
    app.buttons["All systems"].tap()
    XCTAssertTrue(controls.waitForExistence(timeout: 5))
  }

  func testAvionicsControlGroupsAndFineAdjustment() throws {
    let app = start("c172s", "avionics")
    app.buttons["Pause"].tap()
    let pages = app.segmentedControls["inspectorPages"]
    pages.buttons["Controls"].tap()
    let heading = app.sliders["fs:hdgBug"]
    XCTAssertTrue(heading.waitForExistence(timeout: 5))
    let initial = try XCTUnwrap(Int(heading.value as? String ?? ""))
    let increase = app.buttons["fs:hdgBug-Increment"]
    XCTAssertTrue(increase.waitForExistence(timeout: 5))
    increase.tap()
    let changed = Int(heading.value as? String ?? "")
    XCTAssertEqual(changed, initial + 1)
    let group = app.descendants(matching: .any).matching(identifier: "controlGroup").firstMatch
    group.tap()
    app.buttons["Power"].firstMatch.tap()
    XCTAssertTrue(app.switches.firstMatch.waitForExistence(timeout: 5))
    XCTAssertFalse(heading.exists)
    group.tap()
    app.buttons["Flight instruments"].firstMatch.tap()
    XCTAssertTrue(heading.waitForExistence(timeout: 5))
    XCTAssertEqual(Int(heading.value as? String ?? ""), changed)
  }

  func testGlassCockpitAndEnlargedDisplay() {
    let app = start("c172s", "avionics")
    let face = app.buttons["enlargeDisplay"]
    XCTAssertTrue(face.waitForExistence(timeout: 10))
    XCTAssertLessThanOrEqual(face.frame.maxY, app.windows.firstMatch.frame.maxY + 1)
    let picker = app.segmentedControls["displayPicker"].firstMatch
    let mfd = picker.buttons["MFD"]
    XCTAssertTrue(mfd.waitForExistence(timeout: 5))
    mfd.tap()
    let selected = NSPredicate(format: "label CONTAINS %@", "multifunction")
    let changed = XCTNSPredicateExpectation(predicate: selected, object: face)
    XCTAssertEqual(XCTWaiter.wait(for: [changed], timeout: 5), .completed)
    face.tap()
    let expanded = app.descendants(matching: .any).matching(identifier: "expandedDisplay")
      .firstMatch
    XCTAssertTrue(expanded.waitForExistence(timeout: 10))
    XCTAssertEqual(expanded.label, "Multifunction display")
    let screen = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    screen.name = "Enlarged MFD"
    screen.lifetime = .keepAlways
    add(screen)
    picker.buttons["PFD"].tap()
    XCTAssertEqual(expanded.label, "Primary flight display")
    app.buttons["Zoom in"].tap()
    XCTAssertEqual(expanded.value as? String, "150%")
    app.buttons["Done"].tap()
    XCTAssertTrue(face.waitForExistence(timeout: 5))
    XCTAssertTrue(face.label.contains("primary"))
  }

  func testPreflightAndSystemMenu() {
    let app = start("c172s", "overview", arguments: ["-walk.c172s", "0"])
    let walk = app.buttons["Preflight walk-around"].firstMatch
    XCTAssertTrue(walk.waitForExistence(timeout: 10))
    walk.tap()
    let next = app.buttons["Next"]
    XCTAssertTrue(next.waitForExistence(timeout: 8))
    XCTAssertTrue(next.isHittable)
    XCTAssertFalse(app.buttons["Previous"].isEnabled)
    let station = app.buttons["walkStation"]
    XCTAssertTrue(station.waitForExistence(timeout: 5))
    station.tap()
    app.buttons["Empennage"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Previous"].isEnabled)
    station.tap()
    app.buttons["Cabin"].firstMatch.tap()
    XCTAssertFalse(app.buttons["Previous"].isEnabled)
    next.tap()
    XCTAssertTrue(app.buttons["Previous"].isEnabled)
    app.buttons["Hide inspector"].tap()
    app.buttons["Previous"].tap()
    XCTAssertFalse(app.buttons["Previous"].isEnabled)
    XCTAssertTrue(app.buttons["Show inspector"].exists)
    app.buttons["End walk"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Hide inspector"].waitForExistence(timeout: 5))
    app.buttons["systemMenu"].tap()
    let electrical = app.buttons["Electrical"].firstMatch
    XCTAssertTrue(electrical.waitForExistence(timeout: 8))
    electrical.tap()
    XCTAssertTrue(app.staticTexts["ELECTRICAL BUS 1"].waitForExistence(timeout: 8))
  }

  func testPhoneStudyLibrary() throws {
    try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Uses the phone library sheet")
    // The model subtitle belongs to Overview. A previous run may have
    // left this engine on any one of its individual systems.
    let app = start("sr20", "overview", arguments: ["-system.io390", "overview"])
    let library = app.buttons["studyLibrary"]
    XCTAssertTrue(library.waitForExistence(timeout: 10))
    library.tap()
    let search = app.searchFields.firstMatch
    XCTAssertTrue(search.waitForExistence(timeout: 10))
    search.tap()
    search.typeText("IO-390")
    let engine = app.buttons["model.io390"]
    XCTAssertTrue(engine.waitForExistence(timeout: 10))
    engine.tap()
    XCTAssertTrue(app.staticTexts["Lycoming IO-390-C3B6 · 215 hp"].waitForExistence(timeout: 20))
    XCTAssertTrue(library.isHittable)
    app.buttons["systemMenu"].tap()
    let drives = app.buttons["Starter, alternator and governor"].firstMatch
    XCTAssertTrue(drives.waitForExistence(timeout: 10))
    drives.tap()
    XCTAssertTrue(
      app.staticTexts["Starter, alternator and governor"].waitForExistence(timeout: 10))
    let idle = app.descendants(matching: .any).matching(
      NSPredicate(
        format:
          "label == '671' OR (label BEGINSWITH 'RPM' AND (value == '671' OR label CONTAINS '671'))")
    ).firstMatch
    XCTAssertTrue(idle.waitForExistence(timeout: 10))
  }

  func testRecoverFromEmptySearchWithoutRestartingStudy() throws {
    try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Uses the phone library sheet")
    let app = start("io390", "overview")
    app.buttons["Pause"].tap()
    app.buttons["studyLibrary"].tap()
    let search = app.searchFields.firstMatch
    XCTAssertTrue(search.waitForExistence(timeout: 10))
    search.tap()
    search.typeText("ZZZ999")
    let empty = app.descendants(matching: .any).matching(identifier: "emptyLibraryResults")
      .firstMatch
    XCTAssertTrue(empty.waitForExistence(timeout: 8))
    XCTAssertFalse(app.buttons["model.io390"].exists)
    search.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 6) + "IO-390")
    let current = app.buttons["model.io390"]
    XCTAssertTrue(current.waitForExistence(timeout: 8))
    current.tap()
    XCTAssertTrue(app.buttons["Play"].waitForExistence(timeout: 8))
    XCTAssertTrue(app.staticTexts["Lycoming IO-390-C3B6 · 215 hp"].exists)
  }

  func testIPadWindowResize() async throws {
    try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "Requires iPad window controls")
    let app = start("sr20", "overview")
    app.buttons["Pause"].tap()
    let stage = app.descendants(matching: .any).matching(identifier: "studyScene").firstMatch
    XCTAssertTrue(stage.waitForExistence(timeout: 20))
    stage.pinch(withScale: 1.25, velocity: 1)
    stage.tap()
    let selected = app.buttons["Deselect"]
    XCTAssertTrue(selected.waitForExistence(timeout: 10))
    let before = try XCTUnwrap(stage.value as? String)
    let window = app.windows.firstMatch
    let size = window.frame.size
    let origin = window.coordinate(withNormalizedOffset: .zero)
    let corner = origin.withOffset(CGVector(dx: size.width - 10, dy: size.height - 10))
    // iPadOS restores the size left by the previous run. A narrow window may
    // already be at its minimum width, so drag outwards on the next run.
    let grow = size.width < 560 && window.frame.minX > 90
    let target = origin.withOffset(
      grow
        ? CGVector(dx: size.width + min(180, window.frame.minX - 10), dy: size.height + 60)
        : CGVector(dx: size.width * 0.40, dy: size.height * 0.38))
    corner.press(
      forDuration: 0.25, thenDragTo: target, withVelocity: .slow, thenHoldForDuration: 0.4)
    for _ in 0..<12 where abs(window.frame.width - size.width) < 30 {
      try await Task.sleep(for: .milliseconds(250))
    }
    let image = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    image.name = "Windowed study"
    image.lifetime = .keepAlways
    add(image)
    try XCTSkipUnless(
      abs(window.frame.width - size.width) >= 30,
      "Enable Windowed Apps on the simulator to test resizing"
    )
    XCTAssertEqual(stage.value as? String, before)
    XCTAssertTrue(selected.exists)
    XCTAssertTrue(app.buttons["Play"].exists)
    selected.tap()
    let controls = app.buttons["system.controls"]
    XCTAssertTrue(controls.waitForExistence(timeout: 5))
    XCTAssertTrue(controls.isHittable)
    let overview = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    overview.name = "Resized overview"
    overview.lifetime = .keepAlways
    add(overview)
    controls.tap()
    XCTAssertTrue(app.sliders["ctrl.pitch"].waitForExistence(timeout: 5))
  }
}
