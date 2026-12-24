import SwiftUI

@main
struct AirplaneSystemsApp: App {
  var body: some Scene {
    WindowGroup { StudyWindow() }
      #if os(macOS)
        .defaultSize(width: 1280, height: 820)
        .commands {
          SidebarCommands()
          StudyCommands()
        }
      #endif
  }
}

struct StudyWindow: View {
  @State private var session = StudySession()
  #if os(iOS)
    @State private var columns = NavigationSplitViewVisibility.detailOnly
    @State private var compact = NavigationSplitViewColumn.detail
  #endif
  @State private var search = ""
  @State private var sheet: StudySheet?
  @Environment(\.scenePhase) private var phase
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private var librarySelection: Binding<String?>? {
    #if os(macOS)
      Binding(
        get: { session.model?.id },
        set: { id in
          if let model = session.models.first(where: { $0.id == id }), model.id != session.model?.id
          {
            session.choose(model)
          }
        })
    #else
      nil
    #endif
  }

  private var library: some View {
    let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
    let matches = session.models.filter {
      query.isEmpty || ($0.name + " " + $0.sub + " " + $0.category).localizedStandardContains(query)
    }
    return List(selection: librarySelection) {
      ForEach(["Airplanes", "Engines", "Components", "Flight data", "Maneuvers"], id: \.self) {
        category in
        let models = matches.filter { $0.category == category }
        if !models.isEmpty {
          Section(category) {
            ForEach(models) { item in
              #if os(macOS)
                ModelRow(item: item).tag(item.id).accessibilityIdentifier("model." + item.id)
              #else
                let selected = item.id == session.model?.id
                Button {
                  if !selected { session.choose(item) }
                  if sheet == .library { sheet = nil }
                  compact = .detail
                  columns = .detailOnly
                } label: {
                  HStack(spacing: 8) {
                    ModelRow(item: item)
                    if selected {
                      Image(systemName: "checkmark").font(.body.bold())
                        .foregroundStyle(.tint).accessibilityHidden(true)
                    }
                  }.contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("model." + item.id)
                .accessibilityAddTraits(selected ? .isSelected : [])
              #endif
            }
          }
        }
      }
    }
    .overlay {
      if matches.isEmpty && !query.isEmpty {
        ContentUnavailableView.search(text: query)
          .accessibilityElement(children: .combine)
          .accessibilityIdentifier("emptyLibraryResults")
      }
    }
    .navigationTitle("Study library")
    #if os(macOS)
      .searchable(text: $search, placement: .sidebar, prompt: "Search models")
    #else
      .searchable(text: $search, placement: .studySheet, prompt: "Search models")
    #endif
  }

  @ViewBuilder private var detail: some View {
    if let model = session.model, let system = session.system {
      Workspace(session: session, model: model, system: system, sheet: $sheet)
    } else {
      ProgressView("Opening library…")
    }
  }

  var body: some View {
    Group {
      #if os(macOS)
        // Install the sidebar with its initial selection in one update.
        if session.models.isEmpty {
          ProgressView("Opening library…")
        } else {
          NavigationSplitView {
            library.navigationSplitViewColumnWidth(min: 224, ideal: 272, max: 360)
          } detail: {
            detail
          }
          .focusedSceneValue(\.studyActions, StudyActions(session: session, sheet: $sheet))
        }
      #else
        // Keep one phone navigation stack as the Duo changes displays. A split
        // view may automatically present its sidebar on a compact-to-regular
        // transition, covering a selected part even with detailOnly requested.
        if UIDevice.current.userInterfaceIdiom == .phone {
          NavigationStack {
            detail.toolbar {
              ToolbarItem(placement: .topBarLeading) {
                Button("Study library", systemImage: "books.vertical") { sheet = .library }
                  .accessibilityIdentifier("studyLibrary")
              }
            }
          }
        } else {
          NavigationSplitView(columnVisibility: $columns, preferredCompactColumn: $compact) {
            library.navigationSplitViewColumnWidth(min: 264, ideal: 332, max: 400)
          } detail: {
            detail
          }
          .navigationSplitViewStyle(.prominentDetail)
        }
      #endif
    }
    #if os(macOS)
      .frame(minWidth: 780, minHeight: 480)
    #endif
    .task { if session.models.isEmpty { session.openLibrary() } }
    .task(id: session.model?.id) { await session.loadModel() }
    #if os(iOS)
      .onChange(of: compact) { _, column in
        if column == .detail { columns = .detailOnly }
      }
    #endif
    .task(id: running) {
      guard running else { return }
      let clock = ContinuousClock()
      let interval: Duration = .seconds(StudySession.tickSeconds)
      var last = clock.now
      var deadline = last + interval
      while !Task.isCancelled {
        do { try await clock.sleep(until: deadline, tolerance: .milliseconds(1)) } catch { return }
        let now = clock.now
        let dt = last.duration(to: now).components
        last = now
        session.update(min(0.15, Double(dt.seconds) + Double(dt.attoseconds) / 1e18))
        // Keep a steady cadence during camera input. Skip missed deadlines
        // after a stall instead of running a burst of catch-up frames.
        deadline += interval
        let finished = clock.now
        if deadline <= finished { deadline = finished + interval }
      }
    }
    .onChange(of: session.model?.id) { _, _ in
      if reduceMotion { session.paused = true }
    }
    .onChange(of: reduceMotion) { _, enabled in
      if enabled { session.paused = true }
    }
    .sheet(item: $sheet) { sheet in
      NavigationStack {
        switch sheet {
        case .library:
          library.onDisappear { search = "" }.toolbar {
            ToolbarItem(placement: .confirmationAction) { Button("Done") { self.sheet = nil } }
          }
        case .parts: PartIndex(session: session)
        case .guide: Guide()
        }
      }
      #if os(macOS)
        .frame(minWidth: 480, idealWidth: 580, minHeight: 380, idealHeight: 540)
        .onExitCommand { self.sheet = nil }
      #endif
    }
    .alert(
      "Couldn’t open study",
      isPresented: Binding(get: { session.error != nil }, set: { if !$0 { session.error = nil } })
    ) {
      Button("Retry") {
        session.error = nil
        session.openLibrary()
        Task { await session.loadModel() }
      }
    } message: {
      Text(session.error ?? "")
    }
  }

  private var running: Bool {
    phase == .active && session.windowVisible && session.assets != nil && !session.paused
      && session.walkIndex == nil
      && sheet == nil && session.error == nil && session.model?.id != "falcon6x"
  }
}

private struct ModelRow: View {
  let item: StudyModel
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(\.colorScheme) private var colors

  var body: some View {
    HStack(spacing: 12) {
      if !typeSize.isAccessibilitySize {
        Image("preview-" + item.id)
          .resizable().scaledToFit()
          #if os(macOS)
            .frame(width: 48, height: 36)
          #else
            .frame(width: 64, height: 48)
          #endif
          .padding(4)
          .background(StudyBackdrop(colors).color, in: .rect(cornerRadius: 12))
          .accessibilityHidden(true)
      }
      VStack(alignment: .leading, spacing: 4) {
        Text(item.name).font(.headline)
        Text(item.sub).font(.subheadline).foregroundStyle(.secondary)
      }
      #if os(macOS)
        .lineLimit(2)
      #endif
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(.vertical, 4)
  }
}

enum StudySheet: Int, Identifiable {
  case library, parts, guide
  var id: Int { rawValue }
}

private struct Workspace: View {
  let session: StudySession
  let model: StudyModel
  let system: StudySystem
  @Binding var sheet: StudySheet?
  @State private var page: InspectorPage = .study
  @State private var controlGroup: String?
  @Environment(\.colorScheme) private var colors
  #if os(iOS)
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.horizontalSizeClass) private var sizeClass

    @Environment(\.studyBarEdge) private var barEdge
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @State private var tallShare: CGFloat?
    @State private var wideShare: CGFloat?
    @GestureState private var dragStart: CGFloat?

    private var sideTools: Bool {
      barEdge != nil && verticalSizeClass != .compact && session.step == nil
    }

    // Keep the full authored name in the menu when the compact title is abbreviated.
    private var systemTitle: String {
      if session.step != nil { return "Preflight" }
      let name = system.name.components(separatedBy: " (")[0]
      if model.category == "Engines" {
        switch system.id {
        case "case": return "Crankcase"
        case "cylinders": return "Cylinders"
        case "valvetrain": return "Valve train"
        case "rotating": return "Rotating parts"
        case "ignition": return "Ignition"
        case "induction": return name.contains("exhaust") ? "Intake & exhaust" : "Induction"
        case "exhaust": return "Exhaust"
        case "turbo": return "Turbochargers"
        case "drives": return typeSize >= .xLarge ? "Drives" : "Accessory drives"
        case "installation": return "Installation"
        default: break
        }
      }
      guard name.count > 16 else { return name }
      switch system.id {
      case "gear": return "Landing gear"
      case "pitot": return "Pitot-static"
      case "vacuum": return "Vacuum"
      case "controls": return "Flight controls"
      case "environment": return "Ventilation"
      case "cabin": return "Cabin & safety"
      default: return name
      }
    }
  #endif

  var body: some View {
    #if os(macOS)
      @Bindable var session = session
      stage
        .frame(minWidth: 340, minHeight: 360)
        .navigationTitle(model.name)
        .inspector(isPresented: $session.inspector) {
          Inspector(
            session: session, model: model, system: system, page: $page, group: $controlGroup
          )
          .formStyle(.grouped)
          .inspectorColumnWidth(min: 280, ideal: 340, max: 520)
        }
        .toolbar {
          if model.systems.count > 1 {
            ToolbarItem(placement: .principal) {
              Picker(
                "System",
                selection: Binding(
                  get: { system.id },
                  set: { id in
                    if let entry = model.systems.first(where: { $0.id == id }) {
                      session.select(entry)
                    }
                  })
              ) {
                ForEach(model.systems) { Text($0.name).tag($0.id) }
              }.pickerStyle(.menu).labelsHidden().fixedSize().accessibilityIdentifier("systemMenu")
            }
          }
          ToolbarItemGroup(placement: .primaryAction) {
            if !session.walkSteps.isEmpty && session.step == nil {
              Button("Preflight walk-around", systemImage: "figure.walk") { session.resumeWalk() }
                .help("Preflight walk-around")
            }
            Button("Study guide", systemImage: "questionmark.circle") { sheet = .guide }
              .help("Study guide")
            Button(
              session.inspector ? "Hide inspector" : "Show inspector", systemImage: "sidebar.right"
            ) {
              session.inspector.toggle()
            }.help("Toggle inspector (⌥⌘I)")
          }
        }
    #else
      GeometryReader { geometry in
        let size = geometry.size
        let fold = geometry.studyFold
        let layout = PanelLayout(
          width: size.width, height: size.height, accessibility: typeSize.isAccessibilitySize,
          visible: session.inspector, fold: fold,
          wideShare: wideShare, tallShare: tallShare, verticalTools: sideTools)
        let stack =
          layout.sideBySide
          ? AnyLayout(HStackLayout(spacing: layout.gap))
          : AnyLayout(VStackLayout(spacing: layout.gap))
        stack {
          stage
            .frame(width: layout.stageWidth, height: layout.stageHeight)
            .clipped()
          if session.inspector {
            Inspector(
              session: session, model: model, system: system, page: $page, group: $controlGroup
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .scrollContentBackground(.hidden)
            .background {
              UnevenRoundedRectangle(
                topLeadingRadius: 24, bottomLeadingRadius: layout.sideBySide ? 24 : 0,
                topTrailingRadius: layout.sideBySide ? 0 : 24
              )
              .fill(Color(uiColor: .systemGroupedBackground))
              .ignoresSafeArea(.container, edges: [.horizontal, .bottom])
            }
          }
        }
        .toolbar {
          ToolbarItem(placement: .principal) {
            // Center the title over the aircraft when a vertical fold would
            // otherwise run through the system menu.
            let leadingPane = fold.flatMap { $0.vertical ? $0.first.width : nil }
            systemSelector
              .padding(.trailing, leadingPane.map { max(0, size.width - $0) } ?? 0)
          }
        }
        .overlay(alignment: layout.sideBySide ? .leading : .top) {
          if let limits = layout.limits {
            divider(layout: layout, size: size, limits: limits)
          }
        }
      }
      .background(StudyBackdrop(colors).color.ignoresSafeArea())
      .navigationTitle(model.short)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        if sideTools {
          ToolbarItemGroup(placement: .bottomBar) {
            if model.id != "falcon6x" { playback }
            modelTools
            angles
          }
        }
        ToolbarItemGroup(placement: .topBarTrailing) {
          Button {
            session.inspector.toggle()
          } label: {
            Label(
              session.inspector ? "Hide inspector" : "Show inspector",
              systemImage: session.inspector
                ? "arrow.up.left.and.arrow.down.right" : "arrow.down.right.and.arrow.up.left")
          }.keyboardShortcut("i", modifiers: [.command, .option])
          Menu {
            Button("Find a part", systemImage: "magnifyingglass") { sheet = .parts }
              .keyboardShortcut("f").disabled(session.assets == nil)
            if let assets = session.assets, !assets.assembly.walk.isEmpty {
              Button("Preflight walk-around", systemImage: "figure.walk") {
                session.resumeWalk()
              }
            }
            Button("Study guide", systemImage: "questionmark.circle") { sheet = .guide }
            Divider()
            Button("Reset simulation", systemImage: "arrow.counterclockwise") {
              session.walk(to: nil)
              session.update(key: "$reset")
              session.orient(.original)
            }
          } label: {
            Label("Study options", systemImage: "ellipsis")
          }
        }
      }
    #endif
  }

  #if os(iOS)
    @ViewBuilder private var systemSelector: some View {
      if model.systems.count > 1 {
        Menu {
          ForEach(model.systems) { entry in
            Button {
              session.select(entry)
            } label: {
              if entry.id == system.id && session.step == nil {
                Label(entry.name, systemImage: "checkmark")
              } else {
                Label(entry.name, systemImage: entry.symbol)
              }
            }
          }
        } label: {
          HStack(spacing: 4) {
            VStack(spacing: 0) {
              Text(model.short.components(separatedBy: " · ")[0]).font(.caption.weight(.medium))
              Text(systemTitle)
                .font(.headline).allowsTightening(true).minimumScaleFactor(0.72)
            }
            Image(systemName: "chevron.down.circle.fill").font(.caption).symbolRenderingMode(
              .hierarchical)
          }.foregroundStyle(.primary).lineLimit(1)
            .frame(maxWidth: sizeClass == .compact ? 148 : 270, minHeight: 44)
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
        }
        .accessibilityLabel("Choose system, " + system.name)
        .accessibilityIdentifier("systemMenu")
      } else {
        Text(model.name).font(.headline).lineLimit(2).minimumScaleFactor(0.8)
          .frame(maxWidth: sizeClass == .compact ? 148 : 270)
          .dynamicTypeSize(...DynamicTypeSize.xLarge)
      }
    }

    private func divider(layout: PanelLayout, size: CGSize, limits: ClosedRange<CGFloat>)
      -> some View
    {
      let wide = layout.sideBySide
      let extent = wide ? size.width : size.height
      let position = wide ? layout.stageWidth : layout.stageHeight
      let share = wide ? $wideShare : $tallShare
      return Capsule()
        .fill(.secondary.opacity(dragStart == nil ? 0.4 : 0.85))
        .frame(width: wide ? 4 : 38, height: wide ? 38 : 4)
        .frame(width: wide ? 24 : 80, height: wide ? 80 : 24)
        .contentShape(Rectangle())
        .gesture(
          DragGesture(minimumDistance: 3, coordinateSpace: .global)
            .updating($dragStart) { _, start, _ in
              if start == nil { start = position }
            }
            .onChanged { value in
              let delta = wide ? value.translation.width : value.translation.height
              let proposed = (dragStart ?? position) + delta
              share.wrappedValue = min(limits.upperBound, max(limits.lowerBound, proposed)) / extent
            }
        )
        .onTapGesture(count: 2) { share.wrappedValue = nil }
        .accessibilityElement()
        .accessibilityLabel("Resize inspector")
        .accessibilityIdentifier("resizeInspector")
        .offset(x: wide ? position - 12 : 0, y: wide ? 0 : position - 12)
    }
  #endif

  private var playback: some View {
    Button(
      session.paused ? "Play" : "Pause", systemImage: session.paused ? "play.fill" : "pause.fill"
    ) {
      session.togglePlayback()
    }
    .help(session.paused ? "Play" : "Pause")
    #if os(iOS)
      .keyboardShortcut(.space, modifiers: [])
    #endif
  }

  private var inlineTools: Bool {
    #if os(iOS)
      !sideTools
    #else
      true
    #endif
  }

  @ViewBuilder private var modelTools: some View {
    if model.category != "Flight data" && model.category != "Maneuvers" {
      let isolate = model.category == "Engines" && system.id != "overview"
      Button(
        isolate ? "Isolate" : "X-ray",
        systemImage: session.xray ? "square.stack.3d.up.fill" : "square.stack.3d.up"
      ) {
        session.xray.toggle()
      }
      .foregroundStyle(session.xray ? Color.accentColor : .primary)
      .accessibilityValue(session.xray ? "On" : "Off")
      .accessibilityIdentifier("xray")
      .accessibilityAddTraits(session.xray ? .isSelected : [])
      .accessibilityLabel(isolate ? "Isolate group" : "X-ray")
      .help(isolate ? "Isolate group" : "X-ray")
      if inlineTools { Spacer(minLength: 0) }
    }
    Button("Find", systemImage: "magnifyingglass") { sheet = .parts }
      .accessibilityLabel("Find a part").disabled(session.assets == nil).help("Find a part")
    if inlineTools { Spacer(minLength: 0) }
    Button("Reset", systemImage: "viewfinder") { session.orient(.original) }
      .accessibilityLabel("Reset view").help("Reset view")
      #if os(iOS)
        .keyboardShortcut("0")
      #endif
  }

  private func walkTools(_ index: Int) -> some View {
    let count = session.walkSteps.count
    let last = index + 1 == count
    return HStack(spacing: 0) {
      Button("Previous", systemImage: "chevron.backward") { session.walk(to: index - 1) }
        .accessibilityLabel("Previous").disabled(index == 0).help("Previous")
      VStack(spacing: 4) {
        Text("\(index + 1) of \(count)").font(.caption.weight(.semibold)).monospacedDigit()
          .lineLimit(1).minimumScaleFactor(0.75)
        ProgressView(value: Double(index + 1), total: Double(count))
          .accessibilityHidden(true)
      }
      .frame(maxWidth: 96)
      Button(last ? "Finish" : "Next", systemImage: last ? "checkmark" : "chevron.forward") {
        session.walk(to: index + 1)
      }
      .foregroundStyle(.tint)
      .accessibilityLabel(last ? "Finish" : "Next")
      .help(last ? "Finish" : "Next")
      Divider().frame(height: 20)
    }
  }

  private var angles: some View {
    Menu {
      if session.step != nil {
        Toggle(
          "X-ray", systemImage: "square.stack.3d.up",
          isOn: Binding(get: { session.xray }, set: { session.xray = $0 }))
        Divider()
      }
      ForEach(CameraMode.allCases) { mode in
        Button(mode.rawValue) { session.orient(mode) }
          #if os(iOS)
            .keyboardShortcut(
              session.step != nil && mode == .original ? KeyboardShortcut("0") : nil)
          #endif
      }
    } label: {
      Label("Views", systemImage: "rotate.3d")
        .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
    }.accessibilityLabel("Camera angle").help("Camera angle")
  }

  private var studyBar: some View {
    HStack(spacing: 12) {
      if session.step != nil || model.id != "falcon6x" {
        Group {
          if session.step != nil {
            Button("End walk", systemImage: "xmark") { session.walk(to: nil) }.help("End walk")
          } else {
            playback
          }
        }
        .frame(width: 48, height: 48)
        .modifier(StudyBar())
      }
      HStack(spacing: 0) {
        if let index = session.walkIndex {
          walkTools(index)
        } else {
          modelTools
        }
        Spacer(minLength: 0)
        angles
      }
      .padding(.horizontal, 8)
      .labelStyle(StudyToolLabel(walking: session.step != nil))
      .frame(maxWidth: session.step != nil ? 256 : 332, minHeight: 48)
      .modifier(StudyBar())
    }
    .labelStyle(.iconOnly)
    .buttonStyle(StudyButtonStyle())
    #if os(macOS)
      .menuStyle(.borderlessButton)
      .menuIndicator(.hidden)
    #endif
    .padding(.horizontal, 8)
    .padding(.bottom, 16)
  }

  private var stage: some View {
    @Bindable var displays = session.panel.displays
    // The walk uses authored close-ups. Float its navigation over the model,
    // and reserve the full control height when fitting a normal study.
    let layout =
      session.step == nil
      ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(ZStackLayout(alignment: .bottom))
    return layout {
      if let assets = session.assets {
        MetalScene(session: session, assets: assets)
          .id(assets.id)
          .accessibilityIdentifier("studyScene")
          .frame(maxWidth: .infinity, maxHeight: .infinity)
      } else {
        ProgressView("Loading model…").frame(maxWidth: .infinity, maxHeight: .infinity)
      }
      if inlineTools { studyBar }
    }
    .background(StudyBackdrop(colors).color)
    .onChange(of: model.id) { _, _ in
      page = .study
      controlGroup = nil
    }
    .onChange(of: system.id) { _, _ in
      page = .study
      controlGroup = nil
    }
    #if os(iOS)
      .fullScreenCover(
        isPresented: $displays.expanded,
        onDismiss: { session.display?.refresh(session, elapsed: 0) },
        content: { DisplayViewer(displays: displays) })
    #else
      .sheet(isPresented: $displays.expanded) { DisplayViewer(displays: displays) }
    #endif
  }
}

private struct StudyToolLabel: LabelStyle {
  let walking: Bool
  @Environment(\.dynamicTypeSize) private var size

  @ViewBuilder func makeBody(configuration: Configuration) -> some View {
    if walking || size.isAccessibilitySize {
      configuration.icon
    } else {
      #if os(macOS)
        HStack(spacing: 6) {
          configuration.icon
          configuration.title
        }
        .lineLimit(1)
      #else
        VStack(spacing: 2) {
          configuration.icon.font(.callout.weight(.medium))
          configuration.title.font(.caption2.weight(.semibold))
            .lineLimit(1).minimumScaleFactor(0.8)
        }
      #endif
    }
  }
}

private struct StudyBar: ViewModifier {
  func body(content: Content) -> some View {
    if #available(iOS 26, macOS 26, *) {
      content.glassEffect(.regular, in: .capsule)
    } else {
      content.background(.regularMaterial, in: Capsule())
    }
  }
}

private struct StudyButtonStyle: ButtonStyle {
  @Environment(\.isEnabled) private var enabled
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.font(.body.weight(.medium))
      .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
      #if os(iOS)
        .hoverEffect(.highlight)
      #endif
      .opacity(enabled ? (configuration.isPressed ? 0.45 : 1) : 0.35)
  }
}

#if os(iOS)
  extension SearchFieldPlacement {
    // A vertical toolbar can collapse the field into a second search button
    // just after someone has tapped Find. Keep the field in the phone sheet.
    @MainActor static var studySheet: Self {
      UIDevice.current.userInterfaceIdiom == .phone
        ? .navigationBarDrawer(displayMode: .always) : .automatic
    }
  }

  extension EnvironmentValues {
    var studyBarEdge: HorizontalEdge? {
      #if canImport(SwiftUI, _version: 8.1)
        if #available(iOS 27.1, *) { return toolbarVerticalEdge }
      #endif
      return nil
    }
  }
#endif

extension GeometryProxy {
  var studyFold: StudyFold? {
    #if os(iOS) && canImport(SwiftUI, _version: 8.1)
      guard #available(iOS 27.1, *), let region = reservedRegions(kind: .division).first else {
        return nil
      }
      let margins = region.margins
      let frame = region.frame
      let division = CGRect(
        x: frame.minX - margins.leading, y: frame.minY - margins.top,
        width: frame.width + margins.leading + margins.trailing,
        height: frame.height + margins.top + margins.bottom)
      return StudyFold(size: size, division: division)
    #else
      return nil
    #endif
  }
}
