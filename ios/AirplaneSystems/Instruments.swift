import SwiftUI

#if os(macOS)
  private typealias DisplayColor = NSColor
  private typealias DisplayFont = NSFont
#else
  private typealias DisplayColor = UIColor
  private typealias DisplayFont = UIFont
#endif

extension FlightInstruments {
  // Match pad3 in lib/avionics/g1000/draw.ts, including 360 for north.
  var headingText: String? {
    guard let heading else { return nil }
    let degrees = (Int(heading.rounded()) % 360 + 360) % 360
    return String(format: "%03d", degrees == 0 ? 360 : degrees)
  }
}

/// An abbreviated instrument view. The bridge supplies indicated values, including
/// unavailable channels, from the same aircraft runtime driving the scene.
struct FlightPanel: View {
  let flight: FlightInstruments
  @ScaledMetric(relativeTo: .callout) private var readoutWidth = 240.0

  var body: some View {
    if flight.powered {
      ViewThatFits(in: .horizontal) {
        HStack(spacing: 24) {
          attitude.frame(minWidth: 200, maxWidth: 360)
          readouts.frame(minWidth: readoutWidth)
        }
        VStack(spacing: 16) {
          attitude
          readouts
        }
      }
      .padding(.vertical, 4)
    } else {
      Label("Displays off", systemImage: "power")
    }
  }

  @ViewBuilder private var attitude: some View {
    if let bank = flight.bank, let pitch = flight.pitch {
      Canvas { context, size in
        let half = CGPoint(x: size.width / 2, y: size.height / 2)
        context.translateBy(x: half.x, y: half.y)
        var horizon = context
        horizon.rotate(by: .degrees(-bank))
        horizon.translateBy(x: 0, y: pitch * size.height / 45)
        let span = max(size.width, size.height) * 3
        horizon.fill(
          Path(CGRect(x: -span, y: -span, width: span * 2, height: span)),
          with: .color(Color(red: 0.06, green: 0.38, blue: 0.72)))
        horizon.fill(
          Path(CGRect(x: -span, y: 0, width: span * 2, height: span)),
          with: .color(Color(red: 0.47, green: 0.29, blue: 0.14)))
        for level in stride(from: -30, through: 30, by: 5) {
          let width: CGFloat = level == 0 ? span : level.isMultiple(of: 10) ? 28 : 14
          let y = CGFloat(level) * size.height / 45
          horizon.fill(
            Path(CGRect(x: -width, y: y - 1, width: width * 2, height: 2)), with: .color(.white))
        }
        var marker = Path()
        marker.move(to: CGPoint(x: -48, y: 0))
        marker.addLine(to: CGPoint(x: -14, y: 0))
        marker.addLine(to: CGPoint(x: 0, y: 7))
        marker.addLine(to: CGPoint(x: 14, y: 0))
        marker.addLine(to: CGPoint(x: 48, y: 0))
        context.stroke(marker, with: .color(.black), lineWidth: 6)
        context.stroke(marker, with: .color(.yellow), lineWidth: 3)
      }
      .frame(height: 132)
      .clipShape(.rect(cornerRadius: 12))
      .accessibilityElement()
      .accessibilityLabel("Attitude")
      .accessibilityValue(
        "Pitch \(pitch, specifier: "%.1f") degrees, bank \(bank, specifier: "%.1f") degrees")
    } else {
      Label("Attitude unavailable", systemImage: "exclamationmark.triangle")
    }
  }

  private var readouts: some View {
    VStack(spacing: 12) {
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

/// A compact study aid on the two authored screen planes. Use numeric bus
/// readings in place of a navigation map. No synthetic route or terrain.
struct CockpitDisplays: Equatable {
  let pfd, mfd: Bool
  let pitch, bank: Double?
  let speed, heading, altitude: String
  let buses: [[String]]

  init(_ flight: FlightInstruments) {
    func reading(_ n: Double?) -> String {
      n.map { String(Int($0.rounded())) } ?? "—"
    }
    pfd = flight.pfd == true
    mfd = flight.mfd == true
    pitch = flight.pitch.map { ($0 * 10).rounded() / 10 }
    bank = flight.bank.map { ($0 * 10).rounded() / 10 }
    speed = reading(flight.airspeed)
    heading = flight.headingText ?? "—"
    altitude = reading(flight.altitude)
    buses = (flight.distribution ?? []).map { [$0.name, String(format: "%.1f V", $0.volts)] }
  }

  func image() -> CGImage? {
    #if os(macOS)
      guard
        let ctx = CGContext(
          data: nil, width: 768, height: 288, bitsPerComponent: 8,
          bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      else { return nil }
      ctx.translateBy(x: 0, y: 288)
      ctx.scaleBy(x: 1, y: -1)
      NSGraphicsContext.saveGraphicsState()
      defer { NSGraphicsContext.restoreGraphicsState() }
      NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: true)
      draw(in: ctx)
      return ctx.makeImage()
    #else
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1
      format.opaque = true
      return UIGraphicsImageRenderer(size: CGSize(width: 768, height: 288), format: format).image {
        draw(in: $0.cgContext)
      }.cgImage
    #endif
  }

  private func draw(in ctx: CGContext) {
    func fill(_ rect: CGRect, _ color: DisplayColor) {
      ctx.setFillColor(color.cgColor)
      ctx.fill(rect)
    }
    func text(
      _ string: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, _ color: DisplayColor = .white,
      width: CGFloat = 375
    ) {
      (string as NSString).draw(
        in: CGRect(x: x, y: y, width: width, height: size * 1.35),
        withAttributes: [
          .font: DisplayFont.monospacedDigitSystemFont(ofSize: size, weight: .semibold),
          .foregroundColor: color,
        ])
    }
    fill(CGRect(x: 0, y: 0, width: 768, height: 288), .black)
    if pfd {
      if let pitch, let bank {
        ctx.saveGState()
        ctx.clip(to: CGRect(x: 0, y: 0, width: 384, height: 288))
        ctx.translateBy(x: 192, y: 144)
        ctx.rotate(by: -bank * .pi / 180)
        ctx.translateBy(x: 0, y: pitch * 288 / 45)
        fill(
          CGRect(x: -1000, y: -1000, width: 2000, height: 1000),
          DisplayColor(red: 0.06, green: 0.38, blue: 0.72, alpha: 1))
        fill(
          CGRect(x: -1000, y: 0, width: 2000, height: 1000),
          DisplayColor(red: 0.47, green: 0.29, blue: 0.14, alpha: 1))
        fill(CGRect(x: -1000, y: -2, width: 2000, height: 4), .white)
        for level in [-10, -5, 5, 10] {
          let w: CGFloat = abs(level) == 10 ? 72 : 36
          fill(CGRect(x: -w / 2, y: CGFloat(level) * 288 / 45 - 1, width: w, height: 2), .white)
        }
        ctx.restoreGState()
        for x in [134, 204] { fill(CGRect(x: x, y: 141, width: 46, height: 6), .yellow) }
      } else {
        text("ATT", 168, 124, 25, .red)
      }
      fill(CGRect(x: 0, y: 0, width: 384, height: 44), .black)
      text("FLIGHT", 12, 7, 22, .cyan)
      text(heading + "°", 161, 5, 26)
      fill(CGRect(x: 0, y: 246, width: 384, height: 42), .black)
      text(speed + " kt", 12, 249, 26)
      text(altitude + " ft", 202, 249, 26)
    }
    if mfd {
      text("BUS VOLTAGE", 400, 10, 22, .cyan)
      let spacing = min(38, 234 / CGFloat(max(1, buses.count)))
      let font = min(17, spacing * 0.69)
      for (i, bus) in buses.enumerated() {
        let y = 47 + CGFloat(i) * spacing
        text(bus[0], 400, y, font, width: 270)
        text(bus[1], 675, y, font, .white, width: 90)
      }
    }
  }
}
