import SwiftUI

struct Inspector: View {
  let session: StudySession
  let model: StudyModel
  let system: StudySystem
  @State private var breakersOpen = false
  private var panel: InspectorValues { session.panel }
  private var sections: [String] {
    panel.controls.reduce(into: []) { result, control in
      if !result.contains(control.section) { result.append(control.section) }
    }
  }

  var body: some View {
    ScrollViewReader { proxy in
      Form {
        if let step = session.step {
          WalkPanel(session: session, steps: session.walkSteps, step: step)
        } else {
          if let part = session.part {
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
              Button("Focus on part", systemImage: "scope") {
                session.orient(.original, focus: session.selected)
              }
            }
          }
          if system.id == "overview" {
            modelHeader
          } else if model.category == "Engines" {
            Text(system.name).font(.title3.bold()).accessibilityAddTraits(.isHeader)
              .listRowBackground(Color.clear)
          }
          FlightSections(panel: panel, cirrus: model.id == "sr20" || model.id == "sr22t")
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
          ReadingSection(panel: panel)
          if system.id == "overview" { summary }
          ForEach(sections, id: \.self) { title in
            Section {
              if title == "Start from" {
                Menu {
                  controls(title)
                } label: {
                  Label("Start from", systemImage: "play.circle")
                }
              } else if title == "GFC 700" || title == "KAP 140" {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 72))]) {
                  controls(title)
                }.buttonStyle(.bordered)
              } else if title == "Pulled breakers" {
                DisclosureGroup(title, isExpanded: $breakersOpen) { controls(title) }
              } else {
                controls(title)
              }
            } header: {
              if title != "Pulled breakers" && title != "Start from" { Text(title) }
            } footer: {
              if title == "Pulled breakers" { Text("Turn a switch on to pull that breaker.") }
            }
          }
          if system.id != "overview" { summary }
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
      }
      #if os(iOS)
        .contentMargins(.top, 12, for: .scrollContent)
        .listSectionSpacing(16)
      #endif
      .onChange(of: session.selected) { _, index in
        if index != nil { proxy.scrollTo("part", anchor: .top) }
      }
      .id("\(model.id)/\(system.id)/\(session.walkIndex ?? -1)")
    }
  }

  private var modelHeader: some View {
    let identity = VStack(alignment: .leading, spacing: 4) {
      Text(model.name).font(.title2.bold()).accessibilityAddTraits(.isHeader)
      Text(model.sub).font(.subheadline).foregroundStyle(.secondary)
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
      .listRowInsets(EdgeInsets(top: 8, leading: 8, bottom: 4, trailing: 8))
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
      if system.id != "overview" && model.category != "Engines" { Text(system.name) }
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

private struct FlightSections: View {
  let panel: InspectorValues
  let cirrus: Bool
  var body: some View {
    if let flight = panel.flight {
      Section(cirrus ? "Perspective+" : "G1000") {
        FlightPanel(flight: flight, displays: panel.displays)
      }
    }
    if let buses = panel.buses, !buses.isEmpty {
      Section("Power distribution") { BusPanel(buses: buses) }
    }
  }
}

private struct ReadingSection: View {
  let panel: InspectorValues
  @State private var showReadings = true
  @State private var capacity = 2
  @ScaledMetric(relativeTo: .subheadline) private var columnWidth = 124.0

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
      Section {
        DisclosureGroup(isExpanded: $showReadings) {
          LazyVGrid(columns: columns, alignment: .leading, spacing: 16) {
            // A recycled row can outlive the snapshot that supplied its index.
            ForEach(Array(panel.readings.enumerated()), id: \.offset) { _, pair in
              VStack(alignment: .leading, spacing: 4) {
                Text(pair[0]).font(.subheadline).foregroundStyle(.secondary)
                Text(pair[1]).font(.headline).monospacedDigit()
              }
              .fixedSize(horizontal: false, vertical: true)
              .accessibilityElement(children: .combine)
            }
          }
          .padding(.vertical, 8)
          .onGeometryChange(for: Int.self) { geometry in
            max(1, Int((geometry.size.width + 12) / (columnWidth + 12)))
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
      Toggle(control.label, isOn: Binding(get: { control.value == 1 }, set: { send($0 ? 1 : 0) }))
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
        Slider(value: Binding(get: { value }, set: send), in: (control.min ?? 0)...maximum)
          .accessibilityLabel(control.label).accessibilityValue(formatted)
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
          x: half, y: 0, width: half, height: slider.intrinsicContentSize.height)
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
  var body: some View {
    Section {
      Picker(
        "Station",
        selection: Binding(
          get: { step.title },
          set: { title in
            session.walk(to: steps.firstIndex { $0.title == title })
          })
      ) {
        ForEach(
          steps.indices.filter { $0 == 0 || steps[$0 - 1].title != steps[$0].title }, id: \.self
        ) { i in
          Text(steps[i].title).tag(steps[i].title)
        }
      }
      VStack(alignment: .leading, spacing: 8) {
        Text(step.text).font(.title3.bold()).accessibilityAddTraits(.isHeader)
        Text(step.standard)
      }
      .padding(.vertical, 4)
      .textSelection(.enabled)
      if let warning = step.warning { Label(warning, systemImage: "exclamationmark.triangle") }
      if let note = step.stationNote { Text(note) }
      if let detail = step.steps { ForEach(detail.indices, id: \.self) { Text(detail[$0]) } }
      if let note = step.note { Text(note) }
      if let why = step.why { Text(why).foregroundStyle(.secondary) }
    } header: {
      Text(step.technique == true ? "Technique" : "Study walk")
    } footer: {
      VStack(alignment: .leading, spacing: 8) {
        Text(step.ref)
        Text(
          "For study only. The walk uses a separate ramp pose. Your simulation resumes when you leave."
        )
      }
    }
  }
}

struct PartIndex: View {
  let session: StudySession
  @Environment(\.dismiss) private var dismiss
  @State private var search = ""
  private var matches: [Int] {
    guard let parts = session.assets?.assembly.parts, let system = session.system else { return [] }
    var seen = Set<String>()
    return parts.indices.filter { i in
      let p = parts[i]
      guard p.visible(equipped: session.equipped), !p.name.isEmpty else { return false }
      let matches =
        search.isEmpty
        ? system.id == "overview" || p.sys.contains(system.id)
        : p.name.localizedStandardContains(search) || p.note.localizedStandardContains(search)
      return matches && seen.insert(p.name).inserted
    }.sorted { parts[$0].name.localizedStandardCompare(parts[$1].name) == .orderedAscending }
  }
  var body: some View {
    let indices = matches
    List(indices, id: \.self) { i in
      if let part = session.assets?.assembly.parts[i] {
        Button {
          if session.step != nil { session.walk(to: nil) }
          session.inspect(i, focus: true)
          dismiss()
        } label: {
          VStack(alignment: .leading, spacing: 4) {
            Text(part.name).font(.headline)
            if !part.note.isEmpty {
              Text(part.note).font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
            }
          }
          .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
          .contentShape(Rectangle())
        }.buttonStyle(.plain)
      }
    }
    .overlay { if indices.isEmpty { ContentUnavailableView.search(text: search) } }
    .searchable(text: $search, prompt: "Search all parts and notes")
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
}

struct Guide: View {
  @Environment(\.dismiss) private var dismiss
  var body: some View {
    List {
      Section("Study in 3D") {
        #if os(macOS)
          Label(
            "Choose a model in the sidebar and a system in the toolbar.", systemImage: "airplane")
          Label(
            "Drag to orbit. Shift-drag or scroll with two fingers to pan. Pinch or use the mouse wheel to zoom. Double-click to reset.",
            systemImage: "hand.draw")
          Label(
            "Click a part for its note. Press ⌘F to search parts and notes.",
            systemImage: "magnifyingglass")
        #else
          Label(
            "Choose a model in the library. Tap its title to switch systems.",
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
