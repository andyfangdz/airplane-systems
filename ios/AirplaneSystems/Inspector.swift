import SwiftUI

// The same symbol identifies a system in the overview and in the toolbar.
extension StudySystem {
  var symbol: String {
    switch id {
    case "overview": "square.grid.2x2"
    case "airframe", "installation": "airplane"
    case "controls": "slider.horizontal.3"
    case "flaps": "airplane.arrival"
    case "gear": "tire"
    case "doors": "door.left.hand.open"
    case "engine", "case": "engine.combustion"
    case "propeller": "fanblades"
    case "fuel": "fuelpump"
    case "electrical", "ignition": "bolt"
    case "lighting": "lightbulb"
    case "environment", "induction": "wind"
    case "pitot": "gauge.with.dots.needle.67percent"
    case "avionics": "rectangle.split.2x1"
    case "autopilot": "location.north.line"
    case "cabin": "chair"
    case "brs", "caps": "shield"
    case "ice": "snowflake"
    case "oxygen": "lungs"
    case "vacuum": "dial.low"
    case "cylinders": "cylinder.split.1x2"
    case "rotating": "arrow.triangle.2.circlepath"
    case "drives", "valvetrain": "gearshape.2"
    case "oil": "drop"
    case "exhaust": "smoke"
    case "turbo": "hurricane"
    default: "cube"
    }
  }
}

enum InspectorPage: String {
  case study, controls, notes
}

struct Inspector: View {
  let session: StudySession
  let model: StudyModel
  let system: StudySystem
  @Binding var page: InspectorPage
  @Environment(\.dynamicTypeSize) private var typeSize
  @ScaledMetric(relativeTo: .body) private var systemColumnWidth = 340.0
  @State private var breakersOpen = false
  @Binding var group: String?
  #if os(iOS)
    @Environment(\.studyBarEdge) private var barEdge
  #endif
  private var panel: InspectorValues { session.panel }
  private var showsSystems: Bool { system.id == "overview" && model.systems.count > 1 }
  private var sections: [String] {
    panel.controls.reduce(into: []) { result, control in
      if !result.contains(control.section) { result.append(control.section) }
    }
  }

  // Keep the inputs next to short instrument lists. Give bus diagrams and
  // flight displays their own space, even when a display is powered off.
  private var inlineSystem: Bool {
    !showsSystems && !panel.hasDisplay
      && (model.category == "Airplanes" || model.category == "Engines")
  }

  private var studyTitle: String {
    if showsSystems { return "Systems" }
    return inlineSystem ? "Controls" : "Live"
  }

  private var pages: [InspectorPage] {
    var result = [InspectorPage.study]
    if inlineSystem && panel.controls.isEmpty { return result }
    if !inlineSystem && !panel.controls.isEmpty { result.append(.controls) }
    if !(system.lead ?? system.blurb ?? "").isEmpty || system.pg != nil || system.ref != nil
      || system.notes?.isEmpty == false || system.facts?.isEmpty == false
    {
      result.append(.notes)
    }
    return result
  }

  private var current: InspectorPage { pages.contains(page) ? page : .study }

  @ViewBuilder private var backToSystems: some View {
    if system.id != "overview", let overview = model.systems.first(where: { $0.id == "overview" }) {
      Button {
        session.select(overview)
      } label: {
        Label("Systems", systemImage: "chevron.backward")
          .labelStyle(.iconOnly)
          .font(.body.weight(.semibold))
          #if os(iOS)
            .frame(width: 44, height: 44)
          #else
            .frame(width: 24, height: 24)
          #endif
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel("All systems")
      .help("All systems")
    }
  }

  var body: some View {
    VStack(spacing: 0) {
      if session.step == nil, pages.count > 1 {
        let picker = Picker("Inspector", selection: Binding(get: { current }, set: { page = $0 })) {
          Text(studyTitle).tag(InspectorPage.study)
          if pages.contains(.controls) { Text("Controls").tag(InspectorPage.controls) }
          if pages.contains(.notes) { Text("Notes").tag(InspectorPage.notes) }
        }
        .labelsHidden()
        .accessibilityIdentifier("inspectorPages")
        HStack(spacing: 8) {
          backToSystems
          if typeSize.isAccessibilitySize {
            picker.pickerStyle(.menu).frame(minHeight: 44)
          } else {
            picker.pickerStyle(.segmented)
          }
        }
        .frame(maxWidth: 440)
        #if os(iOS)
          .padding(.leading, showsSystems || model.systems.count == 1 ? 20 : 8)
          .padding(.trailing, 20)
          .padding(.top, 10).padding(.bottom, 2)
        #else
          .padding(.horizontal, 16).padding(.vertical, 10)
        #endif
      }
      #if os(iOS)
        GeometryReader { area in
          content(paired: area.size.width >= 2 * systemColumnWidth, short: area.size.height < 240)
            .environment(\.instrumentPanelSize, area.size)
        }
      #else
        content(paired: false, short: false)
      #endif
    }
  }

  private func content(paired: Bool, short: Bool) -> some View {
    ScrollViewReader { proxy in
      Form {
        if let step = session.step {
          WalkPanel(session: session, steps: session.walkSteps, step: step)
        } else {
          if let part = session.part { partDetails(part) }
          if current == .study, system.id == "overview" { modelHeader(short: short) }
          if current != .notes { AlertSection(panel: panel) }
          switch current {
          case .study:
            if showsSystems {
              systemList(paired: paired)
              if panel.controls.isEmpty { ReadingSection(panel: panel) }
            } else {
              if pages.count == 1 && system.id != "overview" {
                HStack(spacing: 4) {
                  backToSystems
                  Text(system.name).font(.headline).accessibilityAddTraits(.isHeader)
                    .fixedSize(horizontal: false, vertical: true)
                }
                .listRowBackground(Color.clear)
                #if os(iOS)
                  .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 0, trailing: 12))
                #endif
              }
              FlightSections(panel: panel, cirrus: model.id == "sr20" || model.id == "sr22t")
              ReadingSection(
                panel: panel, showReadings: !(short && inlineSystem && !panel.controls.isEmpty))
              if inlineSystem && panel.controls.isEmpty {
                notes
              } else {
                if let note = panel.note { Section { Text(note).textSelection(.enabled) } }
                if inlineSystem { controlGroups }
              }
            }
          case .controls:
            if showsSystems {
              ReadingSection(panel: panel, showReadings: model.category == "Engines")
            }
            controlGroups
          case .notes:
            notes
          }
        }
      }
      #if os(iOS)
        .contentMargins(.top, 8, for: .scrollContent)
        .contentMargins(.horizontal, barEdge == nil ? nil : 14, for: .scrollContent)
        .listSectionSpacing(short ? 8 : 16)
      #endif
      .onChange(of: session.selected) { _, index in
        if index != nil { proxy.scrollTo("part", anchor: .top) }
      }
      .id("\(model.id)/\(system.id)/\(session.walkIndex ?? -1)/\(current.rawValue)")
    }
  }

  // Pair adjacent entries on wide bottom inspectors without changing the
  // authored reading order. Each half remains an independent button.
  private func systemList(paired: Bool) -> some View {
    let entries = model.systems.filter { $0.id != "overview" }
    let starts = stride(from: 0, to: entries.count, by: paired ? 2 : 1)
    return Section {
      ForEach(Array(starts), id: \.self) { index in
        HStack(spacing: 16) {
          systemButton(entries[index])
          if paired {
            Divider().padding(.vertical, 4)
            if index + 1 < entries.count {
              systemButton(entries[index + 1])
            } else {
              Color.clear.frame(maxWidth: .infinity)
            }
          }
        }
        #if os(iOS)
          .listRowInsets(EdgeInsets(top: 5, leading: 16, bottom: 5, trailing: 16))
        #endif
      }
    }
  }

  private func systemButton(_ entry: StudySystem) -> some View {
    Button {
      session.select(entry)
    } label: {
      HStack(spacing: 12) {
        Image(systemName: entry.symbol)
          .foregroundStyle(.tint).frame(width: 24).accessibilityHidden(true)
        Text(entry.name).fixedSize(horizontal: false, vertical: true)
        Spacer(minLength: 0)
        if let page = entry.pg, !page.isEmpty, !typeSize.isAccessibilitySize {
          Text(page).font(.subheadline).monospacedDigit().foregroundStyle(.secondary)
            .fixedSize()
            .accessibilityLabel("Page " + page)
        }
        Image(systemName: "chevron.forward").font(.caption.bold())
          .foregroundStyle(.tertiary).accessibilityHidden(true)
      }
      .multilineTextAlignment(.leading)
      #if os(iOS)
        .frame(minHeight: 44)
      #else
        .frame(minHeight: 28)
      #endif
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityIdentifier("system." + entry.id)
  }

  private func partDetails(_ part: Part) -> some View {
    Section {
      VStack(alignment: .leading, spacing: 4) {
        HStack {
          Text(part.name).font(.title3.bold()).accessibilityAddTraits(.isHeader)
          Spacer(minLength: 4)
          Button {
            session.inspect(nil)
          } label: {
            Label("Deselect", systemImage: "xmark.circle.fill")
              .labelStyle(.iconOnly).symbolRenderingMode(.hierarchical)
              .font(.title2).frame(width: 44, height: 44).contentShape(Rectangle())
          }.buttonStyle(.plain).help("Deselect")
        }
        if !part.note.isEmpty { Text(part.note).textSelection(.enabled) }
      }
      .id("part")
      if let screen = part.screen, part.opensDisplay, system.id == "avionics" {
        Button("Open " + screen.uppercased(), systemImage: "arrow.up.left.and.arrow.down.right") {
          panel.displays.mfd = screen == "mfd"
          panel.displays.expanded = true
        }
      } else {
        Button("Focus on part", systemImage: "scope") {
          session.orient(.original, focus: session.selected)
        }
      }
      if let destination = model.systems.first(where: {
        $0.id != system.id && $0.id != "overview" && part.sys.contains($0.id)
      }) {
        Button("Show " + destination.name, systemImage: destination.symbol) {
          session.select(destination)
        }
      }
    }
  }

  @ViewBuilder private var controlGroups: some View {
    let groups = sections
    let canFilter = groups.count >= 3 && panel.controls.count >= 12
    let active = canFilter ? group.flatMap { groups.contains($0) ? $0 : nil } : nil
    if canFilter {
      Picker("Show", selection: Binding(get: { active }, set: { group = $0 })) {
        Text("All controls").tag(String?.none)
        ForEach(groups, id: \.self) { Text($0).tag(Optional($0)) }
      }
      .pickerStyle(.menu)
      .accessibilityIdentifier("controlGroup")
    }
    ForEach(groups.filter { active == nil || active == $0 }, id: \.self) { title in
      Section {
        if title == "Start from" {
          Menu {
            controls(title)
          } label: {
            Label("Start from", systemImage: "play.circle")
          }
        } else if title == "GFC 700" || title == "KAP 140" {
          LazyVGrid(columns: [GridItem(.adaptive(minimum: 76))]) {
            controls(title)
          }.buttonStyle(.bordered)
        } else if title == "Pulled breakers" && active == nil {
          DisclosureGroup(title, isExpanded: $breakersOpen) { controls(title) }
        } else {
          controls(title)
        }
      } header: {
        if active == nil && title != "Pulled breakers" && title != "Start from"
          && title != "Controls"
        {
          Text(title)
        }
      } footer: {
        if title == "Pulled breakers" { Text("Turn a switch on to pull that breaker.") }
      }
    }
  }

  @ViewBuilder private var notes: some View {
    summary
    if let facts = system.facts, !facts.isEmpty {
      Section("Key figures") {
        ForEach(facts.indices, id: \.self) { i in
          LabeledContent(facts[i][0], value: facts[i][1])
        }
      }
    }
    if let notes = system.notes, !notes.isEmpty {
      Section("Reference notes") {
        ForEach(notes.indices, id: \.self) { i in Text(notes[i]).textSelection(.enabled) }
      }
    }
    Section {
      EmptyView()
    } footer: {
      Text("Unofficial study aid. Use the POH or AFM and supplements for your aircraft.")
    }
  }

  private func modelHeader(short: Bool) -> some View {
    let identity = VStack(alignment: .leading, spacing: 4) {
      Text(model.name).font(.title2.bold()).accessibilityAddTraits(.isHeader)
      if !short || session.walkSteps.isEmpty {
        Text(model.sub).font(.subheadline).foregroundStyle(.secondary)
      }
    }
    .fixedSize(horizontal: false, vertical: true)
    let walk = Button {
      session.resumeWalk()
    } label: {
      HStack(spacing: 4) {
        Image(systemName: "figure.walk")
        Text("Preflight")
      }
      #if os(iOS)
        .frame(minHeight: 32)
      #endif
    }
    .accessibilityLabel("Preflight walk-around")
    .font(.subheadline.weight(.semibold))
    .buttonStyle(.borderedProminent).buttonBorderShape(.capsule)
    .fixedSize()

    return Group {
      if !session.walkSteps.isEmpty {
        ViewThatFits(in: .horizontal) {
          HStack(spacing: 8) {
            identity.fixedSize()
            Spacer(minLength: 0)
            walk
          }
          VStack(alignment: .leading, spacing: 12) {
            identity
            walk
          }
        }
      } else {
        identity
      }
    }
    .listRowBackground(Color.clear)
    #if os(iOS)
      .listRowInsets(EdgeInsets(top: short ? 0 : 8, leading: 8, bottom: short ? 0 : 4, trailing: 8))
    #endif
  }

  private var summary: some View {
    Section {
      if let blurb = system.lead ?? system.blurb, !blurb.isEmpty {
        Text(blurb).textSelection(.enabled)
      }
      if let note = panel.note { Text(note).textSelection(.enabled) }
      if model.id == "c182t" && system.id == "brs" && !session.equipped {
        Label("The optional BRS is not fitted to this model.", systemImage: "info.circle")
          .font(.callout)
      }
    } header: {
      if pages.count > 1 { Text(system.id == "overview" ? model.name : system.name) }
    } footer: {
      if let ref = system.ref {
        Text(ref)
      } else if let page = system.pg, !page.isEmpty {
        Text(model.doc + " · " + page)
      }
    }
  }

  private func controls(_ title: String) -> some View {
    ForEach(panel.controls.filter { $0.section == title }) { control in
      ControlRow(row: control) { value in
        session.update(key: control.id, value: value)
      }.accessibilityIdentifier(control.id)
    }
  }
}

private struct AlertSection: View {
  let panel: InspectorValues
  var body: some View {
    if !panel.alerts.isEmpty {
      Section("Alerts") {
        ForEach(Array(panel.alerts.enumerated()), id: \.offset) { _, alert in
          Label(
            alert[1],
            systemImage: alert[0] == "a" ? "info.circle" : "exclamationmark.triangle.fill"
          )
          .font(.callout.bold())
          .foregroundStyle(
            alert[0] == "w" ? Color.red : alert[0] == "c" ? Color.orange : Color.primary)
        }
      }
    }
  }
}

private struct FlightSections: View {
  let panel: InspectorValues
  let cirrus: Bool
  var body: some View {
    if let flight = panel.flight {
      Section {
        FlightPanel(
          flight: flight, displays: panel.displays, family: cirrus ? "Perspective+" : "G1000")
      }
    }
    if let buses = panel.buses, !buses.isEmpty {
      Section("Power distribution") { BusPanel(buses: buses) }
    }
  }
}

private struct ReadingSection: View {
  let panel: InspectorValues
  @State private var showReadings: Bool
  init(panel: InspectorValues, showReadings: Bool = true) {
    self.panel = panel
    _showReadings = State(initialValue: showReadings)
  }
  @State private var capacity = 2
  @ScaledMetric(relativeTo: .subheadline) private var columnWidth = 124.0
  @ScaledMetric(relativeTo: .subheadline) private var compactWidth = 88.0

  // Balance short rows on wide inspectors. Only a change of width or type
  // size should alter the column count as live readings change.
  private var columns: [GridItem] {
    let count = panel.readings.count
    let rows = max(1, (count + capacity - 1) / capacity)
    return Array(
      repeating: GridItem(.flexible(), spacing: 12, alignment: .topLeading),
      count: max(1, (count + rows - 1) / rows))
  }

  var body: some View {
    if !panel.readings.isEmpty {
      let minimum = panel.readings.count == 3 ? compactWidth : columnWidth
      Section {
        DisclosureGroup(isExpanded: $showReadings) {
          LazyVGrid(columns: columns, alignment: .leading, spacing: 16) {
            // A recycled row can outlive the snapshot that supplied its index.
            ForEach(Array(panel.readings.enumerated()), id: \.offset) { _, pair in
              VStack(alignment: .leading, spacing: 4) {
                Text(pair[0]).font(.subheadline).foregroundStyle(.secondary)
                Text(pair[1]).font(.body.weight(.semibold)).monospacedDigit()
              }
              .fixedSize(horizontal: false, vertical: true)
              .accessibilityElement(children: .combine)
            }
          }
          .padding(.vertical, 8)
          .onGeometryChange(for: Int.self) { geometry in
            max(1, Int((geometry.size.width + 12) / (minimum + 12)))
          } action: {
            capacity = $0
          }
        } label: {
          Text("Instruments").font(.headline)
        }
      }
    }
  }
}

private struct ControlRow: View {
  let row: InspectorControl
  private var control: StudyControl { row.control }
  let send: (Double) -> Void
  var body: some View {
    #if os(macOS)
      if row.id == "cycle" || row.id == "angle" || row.id == "time" {
        PlaybackSlider(row: row, send: send).frame(maxWidth: .infinity)
      } else {
        standardControl
      }
    #else
      standardControl
    #endif
  }

  // Preserve the coarse slider while allowing precise instrument settings.
  private var increment: Double? {
    switch control.id {
    case "fs:hdgBug", "fs:crs": 1
    case "fs:selAlt": 100
    case "baro", "kollsman": 0.01
    default: nil
    }
  }

  @ViewBuilder private var standardControl: some View {
    switch control.kind {
    case .button:
      Button {
        send(0)
      } label: {
        Text(control.label).frame(minHeight: 32).frame(
          maxWidth: .infinity, alignment: control.id.hasPrefix("ap:") ? .center : .leading)
      }
    case .switch:
      let isOn = Binding(get: { control.value == 1 }, set: { send($0 ? 1 : 0) })
      Toggle(isOn: isOn) {
        #if os(iOS)
          // A Form row otherwise responds only on the switch itself.
          Text(control.label)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
            .onTapGesture { isOn.wrappedValue.toggle() }
        #else
          Text(control.label)
        #endif
      }
    case .choice:
      let options = control.options ?? []
      Picker(
        control.label,
        selection: Binding(get: { Int(control.value ?? 0) }, set: { send(Double($0)) })
      ) {
        ForEach(options.indices, id: \.self) { i in Text(options[i]).tag(i) }
      }.pickerStyle(.menu)
    case .slider:
      let maximum = control.max ?? 1
      let value = control.value ?? 0
      let precision = control.id == "baro" || control.id == "kollsman" ? 2 : maximum > 100 ? 0 : 1
      let formatted =
        maximum == 1
        ? value.formatted(.percent.precision(.fractionLength(0)))
        : value.formatted(.number.precision(.fractionLength(precision)))
      VStack {
        LabeledContent(control.label, value: formatted).monospacedDigit()
        let range = (control.min ?? 0)...maximum
        let binding = Binding(get: { value }, set: send)
        HStack(spacing: 16) {
          Slider(value: binding, in: range)
            .accessibilityLabel(control.label).accessibilityValue(formatted)
          if let step = increment {
            Stepper(control.label, value: binding, in: range, step: step)
              .labelsHidden().fixedSize()
              .accessibilityValue(formatted)
          }
        }
      }
    }
  }
}

#if os(macOS)
  // The simulation moves these sliders even when nobody is dragging them.
  // Keep the changing digits and thumb inside one stable Form cell.
  private struct PlaybackSlider: NSViewRepresentable {
    let row: InspectorControl
    let send: (Double) -> Void

    final class Bar: NSView {
      let title = NSTextField(labelWithString: "")
      let number = NSTextField(labelWithString: "")
      let slider = NSSlider()
      var send: ((Double) -> Void)?
      @objc func move() { send?(slider.doubleValue) }

      override var intrinsicContentSize: NSSize {
        NSSize(
          width: NSView.noIntrinsicMetric,
          height: title.intrinsicContentSize.height + 8 + slider.intrinsicContentSize.height)
      }

      override func layout() {
        super.layout()
        let height = title.intrinsicContentSize.height
        let half = bounds.width / 2
        title.frame = CGRect(x: 0, y: bounds.height - height, width: half, height: height)
        number.frame = CGRect(x: half, y: bounds.height - height, width: half, height: height)
        slider.frame = CGRect(
          x: 0, y: 0, width: bounds.width, height: slider.intrinsicContentSize.height)
      }
    }

    func makeNSView(context: Context) -> Bar {
      let view = Bar(frame: .zero)
      view.slider.target = view
      view.slider.action = #selector(Bar.move)
      view.slider.isContinuous = true
      view.number.alignment = .right
      view.number.textColor = .secondaryLabelColor
      view.number.font = .monospacedDigitSystemFont(ofSize: NSFont.systemFontSize, weight: .regular)
      view.title.setAccessibilityElement(false)
      view.number.setAccessibilityElement(false)
      view.addSubview(view.title)
      view.addSubview(view.number)
      view.addSubview(view.slider)
      return view
    }

    func updateNSView(_ view: Bar, context: Context) {
      let control = row.control
      view.send = send
      view.title.stringValue = control.label
      view.slider.setAccessibilityLabel(control.label)
      view.slider.setAccessibilityIdentifier(row.id)
      view.slider.minValue = control.min ?? 0
      view.slider.maxValue = control.max ?? 1
      view.slider.doubleValue = control.value ?? 0
      view.number.stringValue = view.slider.doubleValue.formatted(
        .number.precision(.fractionLength(view.slider.maxValue > 100 ? 0 : 1)))
    }
  }
#endif

private struct WalkPanel: View {
  let session: StudySession
  let steps: [WalkStep]
  let step: WalkStep

  private var stationMenu: some View {
    let starts = steps.indices.filter { $0 == 0 || steps[$0 - 1].title != steps[$0].title }
    let current = starts.last { $0 <= (session.walkIndex ?? 0) } ?? 0
    let position = (starts.firstIndex(of: current) ?? 0) + 1
    let selected = Binding<Int>(get: { current }, set: { session.walk(to: $0) })
    return Menu {
      Picker("Station", selection: selected) {
        ForEach(starts, id: \.self) { i in Text(steps[i].title).tag(i) }
      }
      .pickerStyle(.inline)
    } label: {
      HStack(spacing: 12) {
        Image(systemName: "mappin.and.ellipse")
        VStack(alignment: .leading, spacing: 2) {
          Text("Station \(position) of \(starts.count)").font(.caption).foregroundStyle(.secondary)
          Text(step.title).font(.headline).multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
        }
        Spacer(minLength: 0)
        Image(systemName: "chevron.up.chevron.down").font(.caption.weight(.semibold))
      }
      .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
      .contentShape(Rectangle())
    }
    #if os(macOS)
      .menuStyle(.borderlessButton)
    #endif
    .menuIndicator(.hidden)
    .accessibilityLabel("Station")
    .accessibilityValue("\(step.title), \(position) of \(starts.count)")
    .accessibilityIdentifier("walkStation")
  }

  var body: some View {
    Section {
      stationMenu
      VStack(alignment: .leading, spacing: 8) {
        if step.technique == true {
          Text("Technique").font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
        }
        Text(step.text).font(.title3.bold()).accessibilityAddTraits(.isHeader)
        Text(step.standard).font(.body.weight(.medium))
      }
      .padding(.vertical, 8)
      .textSelection(.enabled)
      if let warning = step.warning {
        VStack(alignment: .leading, spacing: 6) {
          HStack(spacing: 6) {
            Image(systemName: "exclamationmark.triangle.fill")
              .foregroundStyle(.orange).accessibilityHidden(true)
            Text("Warning").font(.headline)
          }
          Text(warning)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
      }
      if let note = step.stationNote { explanation("Station note", note) }
      if let detail = step.steps {
        ForEach(detail.indices, id: \.self) { i in
          HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("\(i + 1).").monospacedDigit().foregroundStyle(.secondary)
            Text(detail[i])
          }
          .accessibilityElement(children: .combine)
        }
      }
      if let note = step.note { explanation("Note", note) }
      if let why = step.why { explanation("Why it matters", why) }
    } footer: {
      VStack(alignment: .leading, spacing: 8) {
        Text(step.ref)
        Text(
          "For study only. The walk uses a separate ramp pose. Your simulation resumes when you leave."
        )
      }
    }
  }

  private func explanation(_ title: String, _ text: String) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
      Text(text).font(.callout)
    }
    .padding(.vertical, 4)
    .textSelection(.enabled)
  }
}

struct PartIndex: View {
  let session: StudySession
  @Environment(\.dismiss) private var dismiss
  @State private var search = ""

  private struct Entry: Hashable {
    let name, note: String
  }

  // Several meshes can describe one part. Keep separate entries for distinct
  // notes, e.g. individual wing stations and the IO-390's four crankpins.
  private func matches(_ parts: [Part], query: String, system: String) -> (
    first: [Int], more: [Int]
  ) {
    let browsing = query.isEmpty
    let selected = session.selected
    let equipped = session.equipped
    func local(_ i: Int) -> Bool { system == "overview" || parts[i].sys.contains(system) }
    func priority(_ i: Int) -> Int { i == selected ? 2 : local(i) ? 1 : 0 }
    var entries = [Entry: Int]()
    for i in parts.indices {
      let p = parts[i]
      guard p.visible(equipped: equipped), !p.name.isEmpty else { continue }
      let key = Entry(name: p.name, note: p.note)
      if let prior = entries[key], priority(prior) >= priority(i) { continue }
      entries[key] = i
    }
    var first = [Int]()
    var more = [Int]()
    for i in entries.values {
      let p = parts[i]
      if browsing ? local(i) : p.name.localizedStandardContains(query) {
        first.append(i)
      } else if browsing || p.note.localizedStandardContains(query) {
        more.append(i)
      }
    }
    func order(_ i: Int, _ j: Int) -> Bool {
      if local(i) != local(j) { return local(i) }
      let comparison = parts[i].name.localizedStandardCompare(parts[j].name)
      return comparison == .orderedSame ? i < j : comparison == .orderedAscending
    }
    return (first.sorted(by: order), more.sorted(by: order))
  }

  var body: some View {
    let parts = session.assets?.assembly.parts ?? []
    let system = session.system
    let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
    let results = matches(parts, query: query, system: system?.id ?? "overview")
    let title = system?.id == "overview" ? "All parts" : (system?.name ?? "Parts")
    List {
      if !results.first.isEmpty {
        Section(query.isEmpty ? title : "Part names") {
          ForEach(results.first, id: \.self) { i in
            row(parts[i], index: i, showSystem: !query.isEmpty || system?.id == "overview")
          }
        }
      }
      if !results.more.isEmpty {
        Section(query.isEmpty ? "Other systems" : "Notes") {
          ForEach(results.more, id: \.self) { i in
            row(parts[i], index: i, showSystem: true, noteMatch: query)
          }
        }
      }
    }
    .overlay {
      if results.first.isEmpty && results.more.isEmpty {
        if query.isEmpty {
          ContentUnavailableView("No parts to inspect", systemImage: "cube")
        } else {
          ContentUnavailableView {
            Label("No matching parts", systemImage: "magnifyingglass")
          } description: {
            Text("Try a different name or a word from the notes.")
          } actions: {
            Button("Clear search") { search = "" }.buttonStyle(.bordered)
          }
          .accessibilityIdentifier("emptyPartResults")
        }
      }
    }
    #if os(iOS)
      .searchable(text: $search, placement: .studySheet, prompt: "Search all parts and notes")
    #else
      .searchable(text: $search, prompt: "Search all parts and notes")
    #endif
    .navigationTitle("Find a part")
    #if os(iOS)
      .navigationBarTitleDisplayMode(.inline)
    #endif
    .toolbar {
      ToolbarItem(placement: .cancellationAction) {
        Button("Close") { dismiss() }.keyboardShortcut(.cancelAction)
      }
    }
  }

  private func systemName(for part: Part) -> String? {
    if let current = session.system, part.sys.contains(current.id) { return current.name }
    return session.model?.systems.first { part.sys.contains($0.id) }?.name
  }

  private func row(_ part: Part, index: Int, showSystem: Bool, noteMatch: String = "") -> some View
  {
    let selected = session.selected == index
    return Button {
      if session.step != nil { session.walk(to: nil) }
      session.inspect(index, focus: true)
      dismiss()
    } label: {
      HStack(spacing: 12) {
        VStack(alignment: .leading, spacing: 4) {
          Text(part.name).font(.headline)
          if showSystem, let name = systemName(for: part) {
            Text(name).font(.caption.weight(.medium)).foregroundStyle(.tint)
          }
          if !part.note.isEmpty {
            note(part.note, matching: noteMatch)
              .font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
          }
        }
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        if selected {
          Image(systemName: "checkmark").foregroundStyle(.tint).accessibilityHidden(true)
        }
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(selected ? .isSelected : [])
    .accessibilityHint("Focus on this part in the model.")
  }

  // A hit can be far beyond the first two lines of the original note.
  private func note(_ text: String, matching query: String) -> Text {
    guard !query.isEmpty, let match = text.localizedStandardRange(of: query) else {
      return Text(text)
    }
    let start =
      text.index(match.lowerBound, offsetBy: -20, limitedBy: text.startIndex) ?? text.startIndex
    let prefix = (start == text.startIndex ? "" : "…") + String(text[start..<match.lowerBound])
    let hit = Text(String(text[match])).bold().foregroundStyle(.primary)
    return Text("\(prefix)\(hit)\(String(text[match.upperBound...]))")
  }
}

struct Guide: View {
  @Environment(\.dismiss) private var dismiss
  var body: some View {
    List {
      Section("Study in 3D") {
        #if os(macOS)
          Label(
            "Choose a model in the sidebar. Open a system from Overview or the toolbar.",
            systemImage: "airplane")
          Label(
            "Drag to orbit. Shift-drag or scroll with two fingers to pan. Pinch or use the mouse wheel to zoom. Double-click to reset.",
            systemImage: "hand.draw")
          Label(
            "Click a part for its note. Press ⌘F to search parts and notes.",
            systemImage: "magnifyingglass")
        #else
          Label(
            "Choose a model in the library. Open a system from Overview or tap the title to switch systems.",
            systemImage: "airplane"
          )
          Label(
            "Drag to orbit, pinch to zoom and use two fingers to pan. Double-tap to reset.",
            systemImage: "hand.draw")
          Label(
            "Tap a part for its note. Find a part also searches the notes.",
            systemImage: "magnifyingglass")
        #endif
        Label(
          "X-ray reveals internal parts. The selected system stays in color.",
          systemImage: "square.stack.3d.up")
        Label(
          "Hide the inspector for a larger view. Switch positions are retained while the window is open.",
          systemImage: "arrow.up.left.and.arrow.down.right")
      }
      Section("Inspector") {
        Label("Return to the systems list with the back arrow.", systemImage: "chevron.backward")
        Label(
          "Live shows the instruments. Tap a cockpit display to enlarge it.",
          systemImage: "gauge.with.dots.needle.67percent")
        Label(
          "Choose Controls to try a setting or a failure. Use Show to filter longer lists.",
          systemImage: "slider.horizontal.3")
        Label(
          "Open Notes for the system description, key figures and references.",
          systemImage: "book")
      }
      Section("About the models") {
        Text(
          "These diagrams and simulations are illustrative. Some positions, finishes and motions are approximate. The models run offline."
        )
        Text(
          "Unofficial study aid. Always use the POH or AFM and supplements for your serial number.")
      }
    }
    .navigationTitle("Study guide")
    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
  }
}
