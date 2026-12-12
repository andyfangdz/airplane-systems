import SwiftUI

@main
struct AirplaneSystemsApp: App {
  var body: some Scene {
    WindowGroup { StudyWindow() }
  }
}

struct StudyWindow: View {
  @State private var session = StudySession()
  @State private var columns = NavigationSplitViewVisibility.automatic
  @State private var compact = NavigationSplitViewColumn.detail
  @State private var search = ""
  @State private var sheet: StudySheet?
  @Environment(\.scenePhase) private var phase
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    NavigationSplitView(columnVisibility: $columns, preferredCompactColumn: $compact) {
      List {
        ForEach(["Airplanes", "Engines", "Components", "Flight data", "Maneuvers"], id: \.self) {
          category in
          Section(category) {
            ForEach(
              session.models.filter {
                $0.category == category
                  && (search.isEmpty || ($0.name + " " + $0.sub).localizedStandardContains(search))
              }
            ) { item in
              Button {
                if session.model?.id != item.id { session.choose(item) }
                compact = .detail
              } label: {
                HStack {
                  VStack(alignment: .leading, spacing: 3) {
                    Text(item.name).font(.headline)
                    Text(item.sub).font(.subheadline).foregroundStyle(.secondary)
                  }
                  Spacer()
                  if item.id == session.model?.id {
                    Image(systemName: "checkmark").foregroundStyle(.tint)
                  }
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
              }
              .buttonStyle(.plain)
              .accessibilityAddTraits(item.id == session.model?.id ? .isSelected : [])
            }
          }
        }
      }
      .navigationTitle("Study library")
      .searchable(text: $search, prompt: "Search models")
      .navigationSplitViewColumnWidth(min: 250, ideal: 295, max: 360)
    } detail: {
      if let model = session.model, let system = session.system {
        Workspace(session: session, model: model, system: system, sheet: $sheet)
      } else {
        ProgressView("Opening library…")
      }
    }
    .navigationSplitViewStyle(.prominentDetail)
    .task { if session.models.isEmpty { session.openLibrary() } }
    .task(id: session.model?.id) { await session.loadModel() }
    .task(id: running) {
      guard running else { return }
      var last = ContinuousClock.now
      while !Task.isCancelled {
        do { try await Task.sleep(for: .milliseconds(50)) } catch { return }
        let now = ContinuousClock.now
        let dt = last.duration(to: now).components
        last = now
        session.update(min(0.15, Double(dt.seconds) + Double(dt.attoseconds) / 1e18))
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
        case .parts: PartIndex(session: session)
        case .guide: Guide()
        }
      }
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
    phase == .active && session.assets != nil && !session.paused && session.walkIndex == nil
      && session.error == nil && session.model?.id != "falcon6x"
  }
}

enum StudySheet: Int, Identifiable {
  case parts, guide
  var id: Int { rawValue }
}

private struct Workspace: View {
  let session: StudySession
  let model: StudyModel
  let system: StudySystem
  @Binding var sheet: StudySheet?
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    GeometryReader { geometry in
      let size = geometry.size
      let layout = PanelLayout(
        width: size.width, height: size.height, accessibility: typeSize.isAccessibilitySize,
        visible: session.inspector)
      let stack =
        layout.sideBySide
        ? AnyLayout(HStackLayout(spacing: 0)) : AnyLayout(VStackLayout(spacing: 0))
      stack {
        stage
          .frame(width: layout.stageWidth, height: layout.stageHeight)
          .clipped()
        if session.inspector {
          Inspector(session: session, model: model, system: system, sheet: $sheet)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
      }
    }
    .navigationTitle(model.short)
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .principal) {
        if model.systems.count > 1 {
          Menu {
            ForEach(model.systems) { entry in
              Button {
                session.select(entry)
              } label: {
                if entry.id == system.id && session.step == nil {
                  Label(entry.name, systemImage: "checkmark")
                } else {
                  Text(entry.name)
                }
              }
            }
          } label: {
            HStack(spacing: 5) {
              VStack(spacing: 0) {
                Text(model.short).font(.caption).foregroundStyle(.secondary)
                Text(session.step == nil ? system.name : "Preflight").font(.headline)
              }
              Image(systemName: "chevron.down.circle.fill").font(.caption).foregroundStyle(
                .secondary)
            }.foregroundStyle(.primary).lineLimit(1).frame(minHeight: 44)
          }
          .accessibilityLabel("Choose system, " + system.name)
        } else {
          Text(model.name).font(.headline).lineLimit(1)
        }
      }
      ToolbarItemGroup(placement: .topBarTrailing) {
        Button {
          session.inspector.toggle()
        } label: {
          Label(
            session.inspector ? "Hide inspector" : "Show inspector", systemImage: "sidebar.right")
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
          }
        } label: {
          Label("Study options", systemImage: "ellipsis.circle")
        }
      }
    }
  }

  private var stage: some View {
    VStack(spacing: 0) {
      if let assets = session.assets {
        MetalScene(session: session, assets: assets)
          .id(assets.id)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
      } else {
        ProgressView("Loading model…").frame(maxWidth: .infinity, maxHeight: .infinity)
      }
      HStack(spacing: 0) {
        if session.step != nil {
          Button("End walk", systemImage: "xmark") { session.walk(to: nil) }
        } else if model.id != "falcon6x" {
          Button(
            session.paused ? "Play" : "Pause",
            systemImage: session.paused ? "play.fill" : "pause.fill"
          ) {
            session.paused.toggle()
          }.keyboardShortcut(.space, modifiers: [])
        }
        Spacer()
        if model.category != "Flight data" && model.category != "Maneuvers" {
          Button(
            "X-ray", systemImage: session.xray ? "square.stack.3d.up.fill" : "square.stack.3d.up"
          ) {
            session.xray.toggle()
          }.accessibilityValue(session.xray ? "On" : "Off")
            .accessibilityAddTraits(session.xray ? .isSelected : [])
          Spacer()
        }
        Button("Inspect parts", systemImage: "scope") { sheet = .parts }.disabled(
          session.assets == nil)
        Spacer()
        Button("Reset view", systemImage: "viewfinder") { session.orient(.original) }
          .keyboardShortcut("0")
        Spacer()
        Menu {
          ForEach(CameraMode.allCases) { mode in Button(mode.rawValue) { session.orient(mode) } }
        } label: {
          Label("Camera angle", systemImage: "camera.rotate")
            .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
      }
      .labelStyle(.iconOnly)
      .buttonStyle(StudyButtonStyle())
      .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
      .padding(.horizontal, 10)
      .frame(minHeight: 48)
      .background(.bar)
    }
  }
}

private struct StudyButtonStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.font(.body).foregroundStyle(.tint)
      .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
      .opacity(configuration.isPressed ? 0.45 : 1)
  }
}
