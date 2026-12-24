import SwiftUI

extension FlightInstruments {
  // Match pad3 in simulation/src/gdu.rs, including 360 for north.
  var headingText: String? {
    guard let heading else { return nil }
    let degrees = (Int(heading.rounded()) % 360 + 360) % 360
    return String(format: "%03d", degrees == 0 ? 360 : degrees)
  }
}

extension EnvironmentValues {
  @Entry var instrumentPanelSize: CGSize?
}

/// The same display image is available at full size on a phone or iPad
/// and in the inspector on a Mac. Keep numeric values available to VoiceOver.
struct FlightPanel: View {
  let flight: FlightInstruments
  let displays: CockpitDisplays
  let family: String

  @Environment(\.instrumentPanelSize) private var size
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    // In a wide bottom inspector, let the controls and readings share a
    // column so the entire compass and softkey row stay in view.
    if let size, size.width >= 680, !typeSize.isAccessibilitySize, flight.gdu != nil {
      HStack(spacing: 24) {
        face.frame(width: min(size.width - 360, max(280, (size.height - 62) * 4 / 3)))
        VStack(spacing: 16) {
          controls
          powerStatus
          if flight.powered { readouts }
        }
      }
      .padding(.vertical, 4)
    } else {
      if flight.gdu != nil {
        VStack(spacing: 10) {
          controls
          face.frame(maxWidth: size.map { max(208, ($0.height - 88) * 4 / 3) })
          powerStatus
        }
        .padding(.vertical, 4)
      }
      if flight.powered {
        DisclosureGroup("Flight readings") { readouts }
      } else if flight.gdu == nil {
        Label("Displays off", systemImage: "power")
      }
    }
  }

  private var controls: some View {
    HStack {
      if flight.singleDisplay != true {
        if !typeSize.isAccessibilitySize {
          Text(family).font(.subheadline.weight(.semibold)).lineLimit(1)
            .minimumScaleFactor(0.8).layoutPriority(1)
        }
        DisplayPicker(displays: displays).frame(minWidth: 112)
      } else {
        Text("Primary flight display").font(.subheadline)
        Spacer()
      }
      Button("Enlarge display", systemImage: "arrow.up.left.and.arrow.down.right") {
        displays.expanded = true
      }.labelStyle(.iconOnly).buttonStyle(.borderless)
        .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle()).help("Enlarge display")
    }
  }

  private var face: some View {
    Button {
      displays.expanded = true
    } label: {
      DisplayFace(displays: displays)
        .clipShape(.rect(cornerRadius: 6))
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(
      displays.mfd ? "Enlarge multifunction display" : "Enlarge primary flight display"
    )
    .accessibilityIdentifier("enlargeDisplay")
    .help("Enlarge display")
  }

  @ViewBuilder private var powerStatus: some View {
    if (displays.mfd ? flight.mfd : flight.pfd) != true {
      Label(displays.mfd ? "MFD off" : "PFD off", systemImage: "power").foregroundStyle(.secondary)
    }
  }

  private var readouts: some View {
    VStack(spacing: 12) {
      instrument("Pitch", flight.pitch, "°")
      instrument("Bank", flight.bank, "°")
      LabeledContent("Heading", value: flight.headingText.map { $0 + "°" } ?? "Unavailable")
        .monospacedDigit()
      instrument("Airspeed", flight.airspeed, " kt")
      instrument("Altitude", flight.altitude, " ft")
      instrument("Vertical speed", flight.verticalSpeed, " ft/min")
    }
    .font(.callout)
  }

  private func instrument(_ name: String, _ value: Double?, _ unit: String) -> some View {
    LabeledContent(name, value: value.map { String(Int($0.rounded())) + unit } ?? "Unavailable")
      .monospacedDigit()
  }
}

/// A source-to-bus diagram, with independent branches instead of invented inter-bus links.
struct BusPanel: View {
  let buses: [BusReading]
  var body: some View {
    ForEach(buses, id: \.name) { bus in
      VStack(alignment: .leading, spacing: 6) {
        Text(bus.source).font(.subheadline).foregroundStyle(.secondary)
        HStack(alignment: .firstTextBaseline) {
          Image(systemName: bus.volts > 0 ? "arrow.down.circle.fill" : "minus.circle")
            .foregroundStyle(bus.volts > 0 ? Color.accentColor : .secondary)
            .accessibilityHidden(true)
          LabeledContent(bus.name) {
            Text(bus.volts.formatted(.number.precision(.fractionLength(1...2))) + " V")
              .monospacedDigit().fixedSize(horizontal: true, vertical: false)
          }.font(.subheadline.bold())
        }
        Capsule().fill(bus.volts > 0 ? Color.accentColor : .secondary).frame(height: 3)
      }
      .accessibilityElement(children: .combine)
    }
  }
}

private struct DisplayPicker: View {
  private enum Page { case pfd, mfd, both }
  let displays: CockpitDisplays
  var both: Binding<Bool>?

  var body: some View {
    let selected = Binding<Page>(
      get: { both?.wrappedValue == true ? .both : displays.mfd ? .mfd : .pfd },
      set: { page in
        if page != .both { displays.mfd = page == .mfd }
        both?.wrappedValue = page == .both
      })
    Picker("Display", selection: selected) {
      Text("PFD").tag(Page.pfd)
      Text("MFD").tag(Page.mfd)
      if both != nil { Text("Both").tag(Page.both) }
    }
    .labelsHidden().pickerStyle(.segmented)
    .accessibilityIdentifier("displayPicker")
  }
}

struct DisplayViewer: View {
  let displays: CockpitDisplays
  @State private var both = false

  var body: some View {
    NavigationStack {
      GeometryReader { proxy in
        let fold = proxy.studyFold
        let pair = DisplayPair(displays: displays, size: proxy.size, fold: fold, both: $both)
        let canPair = !displays.singleDisplay && pair.width >= 250
        let focused = fold?.first ?? CGRect(origin: .zero, size: proxy.size)
        ZStack(alignment: .topLeading) {
          if both && canPair {
            pair
          } else {
            ExpandedDisplay(displays: displays)
              .frame(width: focused.width, height: focused.height)
            if let fold, canPair {
              pair.screen(mfd: !displays.mfd)
                .position(x: fold.second.midX, y: fold.second.midY)
            }
          }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .toolbar {
          if !displays.singleDisplay {
            ToolbarItem(placement: .principal) {
              DisplayPicker(displays: displays, both: canPair ? $both : nil)
                .frame(idealWidth: 180)
                .padding(.trailing, fold?.vertical == true ? proxy.size.width - focused.width : 0)
            }
          }
          ToolbarItem(placement: .confirmationAction) {
            Button("Done") { displays.expanded = false }
          }
        }
      }
      .background(Color.black.ignoresSafeArea())
      #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
      #endif
    }
    #if os(macOS)
      .frame(minWidth: 640, idealWidth: 965, minHeight: 530, idealHeight: 785)
      .onExitCommand { displays.expanded = false }
    #else
      .preferredColorScheme(.dark)
    #endif
  }
}

private struct DisplayFace: View {
  let displays: CockpitDisplays
  var mfd: Bool?
  var body: some View {
    Color.black.aspectRatio(4 / 3, contentMode: .fit)
      .overlay {
        if let image = displays.screen(mfd: mfd ?? displays.mfd) {
          Image(decorative: image, scale: 1).resizable().interpolation(.high)
        }
      }
  }
}

/// Keep both images at the same scale. The taller layout makes use of the
/// space above and below a single 4:3 display on a portrait phone.
private struct DisplayPair: View {
  let displays: CockpitDisplays
  let size: CGSize
  let fold: StudyFold?
  @Binding var both: Bool

  private let gap: CGFloat = 12
  private let caption: CGFloat = 26
  private var across: CGFloat { min((size.width - gap) / 2, (size.height - caption) * 4 / 3) }
  private var stacked: CGFloat { min(size.width, ((size.height - gap) / 2 - caption) * 4 / 3) }
  var width: CGFloat {
    guard let fold else { return max(across, stacked) }
    let height = min(fold.first.height, fold.second.height) - caption
    return min(fold.first.width, fold.second.width, height * 4 / 3)
  }

  var body: some View {
    if let fold {
      ZStack {
        screen(mfd: false).position(x: fold.first.midX, y: fold.first.midY)
        screen(mfd: true).position(x: fold.second.midX, y: fold.second.midY)
      }
    } else {
      let layout =
        across > stacked
        ? AnyLayout(HStackLayout(spacing: gap)) : AnyLayout(VStackLayout(spacing: gap))
      layout {
        screen(mfd: false)
        screen(mfd: true)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }

  func screen(mfd: Bool) -> some View {
    Button {
      displays.mfd = mfd
      both = false
    } label: {
      VStack(spacing: 0) {
        DisplayFace(displays: displays, mfd: mfd)
          .frame(width: width, height: width * 3 / 4)
          .overlay(Rectangle().strokeBorder(.white.opacity(0.25)))
        Label(mfd ? "MFD" : "PFD", systemImage: "arrow.up.left.and.arrow.down.right")
          .font(.caption.weight(.semibold)).foregroundStyle(.white)
          .frame(height: caption)
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityIdentifier(mfd ? "pairedMFD" : "pairedPFD")
  }
}

private struct ExpandedDisplay: View {
  let displays: CockpitDisplays
  @State private var zoom = 1.0
  @GestureState private var pinch = 1.0

  var body: some View {
    GeometryReader { proxy in
      let size = proxy.size
      let width = min(size.width, size.height * 4 / 3) * max(1, min(4, zoom * pinch))
      ScrollView([.horizontal, .vertical]) {
        DisplayFace(displays: displays)
          .frame(width: width, height: width * 3 / 4)
          .frame(minWidth: size.width, minHeight: size.height)
          .onTapGesture(count: 2) { zoom = zoom > 1 ? 1 : 2 }
      }
      .defaultScrollAnchor(.center)
      .simultaneousGesture(
        MagnifyGesture().updating($pinch) { value, state, _ in state = value.magnification }
          .onEnded { zoom = max(1, min(4, zoom * $0.magnification)) }
      )
      .accessibilityElement(children: .ignore)
      .accessibilityIdentifier("expandedDisplay")
      .accessibilityLabel(displays.mfd ? "Multifunction display" : "Primary flight display")
      .accessibilityValue(zoom.formatted(.percent.precision(.fractionLength(0))))
      .accessibilityAdjustableAction { direction in
        zoom = max(1, min(4, zoom + (direction == .increment ? 0.5 : -0.5)))
      }
    }
    .toolbar {
      if zoom > 1 {
        ToolbarItem(placement: .navigation) {
          Button("Fit display", systemImage: "arrow.down.right.and.arrow.up.left") { zoom = 1 }
            .help("Fit display")
        }
      }
      ToolbarItemGroup(placement: .automatic) {
        Button("Zoom out", systemImage: "minus.magnifyingglass") { zoom = max(1, zoom - 0.5) }
          .disabled(zoom <= 1).keyboardShortcut("-")
        Button("Zoom in", systemImage: "plus.magnifyingglass") { zoom = min(4, zoom + 0.5) }
          .disabled(zoom >= 4).keyboardShortcut("+")
      }
    }
  }
}
