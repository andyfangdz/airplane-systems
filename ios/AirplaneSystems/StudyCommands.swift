#if os(macOS)
  import SwiftUI

  struct StudyActions {
    let session: StudySession
    @Binding var sheet: StudySheet?
  }

  private struct StudyActionKey: FocusedValueKey {
    typealias Value = StudyActions
  }

  extension FocusedValues {
    var studyActions: StudyActions? {
      get { self[StudyActionKey.self] }
      set { self[StudyActionKey.self] = newValue }
    }
  }

  struct StudyCommands: Commands {
    @FocusedValue(\.studyActions) private var actions
    private var session: StudySession? { actions?.session }

    var body: some Commands {
      CommandMenu("Study") {
        Button("Find a Part…") { actions?.sheet = .parts }.keyboardShortcut("f")
          .disabled(session?.assets == nil)
        Button(session?.inspector == true ? "Hide Inspector" : "Show Inspector") {
          session?.inspector.toggle()
        }.keyboardShortcut("i", modifiers: [.command, .option]).disabled(session == nil)
        Divider()
        if session?.step != nil {
          Button("End Walk") { session?.walk(to: nil) }
        } else {
          Button(session?.paused == true ? "Play" : "Pause") { session?.togglePlayback() }
            .keyboardShortcut(.space, modifiers: [])
            .disabled(session?.assets == nil || session?.model?.id == "falcon6x")
          Button("Preflight Walk-Around") { session?.resumeWalk() }
            .disabled(session?.walkSteps.isEmpty != false)
        }
        if let model = session?.model,
          model.category != "Flight data" && model.category != "Maneuvers"
        {
          Toggle(
            model.category == "Engines" && session?.system?.id != "overview"
              ? "Isolate Group" : "X-ray",
            isOn: Binding(get: { session?.xray == true }, set: { session?.xray = $0 })
          )
          .keyboardShortcut("x", modifiers: [.command, .shift])
        }
        Divider()
        Button("Reset View") { session?.orient(.original) }.keyboardShortcut("0").disabled(
          session == nil)
        Menu("Camera Angle") {
          ForEach(CameraMode.allCases) { mode in
            Button(mode.rawValue) { session?.orient(mode) }
          }
        }.disabled(session == nil)
        Button("Reset Simulation") {
          session?.walk(to: nil)
          session?.update(key: "$reset")
          session?.orient(.original)
        }.disabled(session == nil)
        Divider()
        Button("Study Guide") { actions?.sheet = .guide }.disabled(actions == nil)
      }
    }
  }
#endif
