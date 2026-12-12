import CoreGraphics
import CoreText
import Foundation
import Observation

/// Each study window owns one pair of displays. The inspector and the 3D
/// cockpit use the same image, including when the display buses are dead.
@MainActor @Observable final class CockpitDisplays {
  private(set) var image: CGImage?
  var expanded = false
  var mfd = false
  private(set) var singleDisplay = false
  @ObservationIgnored private var power: [Bool]?
  @ObservationIgnored private var previous: [[UInt32]]?
  @ObservationIgnored private let painter = DisplayPainter()
  static let width = 1024
  static let height = 768

  func update(_ flight: FlightInstruments?) {
    guard let flight, let json = flight.gdu else {
      if previous != nil {
        expanded = false
        power = nil
        mfd = false
        previous = nil
        image = nil
      }
      return
    }
    let single = flight.singleDisplay == true
    if singleDisplay != single { singleDisplay = single }
    let nextPower = [flight.pfd == true, flight.mfd == true]
    if power != nextPower {
      // Follow automatic reversion once on a bus transition. Afterwards
      // users can still deliberately inspect the failed, black screen.
      if nextPower[0] != nextPower[1] { mfd = nextPower[1] }
      power = nextPower
    }
    let data = Data(json.utf8)
    let lists = nextPower.enumerated().map { index, powered in
      powered ? displayList(data, mfd: index == 1) : []
    }
    // Timers, position and engine values can change without changing a
    // single pixel. Do not rasterize or upload the same picture again.
    guard lists != previous else { return }
    let (w, h) = (Self.width, Self.height)
    guard
      let ctx = CGContext(
        data: nil, width: w * 2, height: h, bitsPerComponent: 8,
        bytesPerRow: 0, space: painter.space,
        bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue
          | CGImageAlphaInfo.premultipliedFirst.rawValue)
    else { return }
    ctx.setFillColor(gray: 0, alpha: 1)
    ctx.fill(CGRect(x: 0, y: 0, width: w * 2, height: h))
    ctx.translateBy(x: 0, y: CGFloat(h))
    ctx.scaleBy(x: CGFloat(w) / 640, y: -CGFloat(h) / 480)
    ctx.setLineJoin(.round)
    // In display backup both screens show the same combined page. Paint
    // it just once to avoid duplicate text layout and subpixel differences.
    let mirrored = lists[0] == lists[1]
    for commands in lists.prefix(mirrored ? 1 : 2) {
      ctx.saveGState()
      ctx.clip(to: CGRect(x: 0, y: 0, width: 640, height: 480))
      painter.draw(commands, in: ctx)
      ctx.restoreGState()
      ctx.translateBy(x: 640, y: 0)
    }
    if mirrored, let buffer = ctx.data {
      ctx.flush()
      for row in 0..<h {
        let start = buffer.advanced(by: row * ctx.bytesPerRow)
        start.advanced(by: w * 4).copyMemory(from: start, byteCount: w * 4)
      }
    }
    guard let next = ctx.makeImage() else { return }
    previous = lists
    image = next
  }

  func screen(mfd: Bool) -> CGImage? {
    image?.cropping(
      to: CGRect(x: mfd ? Self.width : 0, y: 0, width: Self.width, height: Self.height))
  }
}

/// Core Graphics player for the private display list in simulation/src/gdu.rs.
/// Coordinates are points on the original web design grid, with Y down.
private final class DisplayPainter {
  let space = CGColorSpace(name: CGColorSpace.sRGB)!
  private var palette = [UInt32: CGColor]()
  private struct Label: Hashable {
    let text: String
    let size: CGFloat
    let bold: Bool
  }
  private struct Glyphs {
    let line: CTLine
    let width: CGFloat
    let baseline: CGFloat
  }
  private var labels = [Label: Glyphs]()

  private func color(_ value: UInt32) -> CGColor {
    if let cached = palette[value] { return cached }
    let components = [24, 16, 8, 0].map { CGFloat((value >> $0) & 255) / 255 }
    let result = CGColor(colorSpace: space, components: components)!
    palette[value] = result
    return result
  }

  private func glyphs(_ label: Label) -> Glyphs {
    if let cached = labels[label] { return cached }
    let font = CTFontCreateWithName(
      (label.bold ? "Arial-BoldMT" : "ArialMT") as CFString, label.size, nil)
    let line = CTLineCreateWithAttributedString(
      NSAttributedString(
        string: label.text,
        attributes: [
          NSAttributedString.Key(kCTFontAttributeName as String): font,
          NSAttributedString.Key(kCTForegroundColorFromContextAttributeName as String): true,
        ]))
    let glyphs = Glyphs(
      line: line, width: CTLineGetTypographicBounds(line, nil, nil, nil),
      baseline: (CTFontGetAscent(font) - CTFontGetDescent(font)) / 2)
    // Headings, clock and engine values can keep changing all day.
    if labels.count >= 768 { labels.removeAll(keepingCapacity: true) }
    labels[label] = glyphs
    return glyphs
  }

  func draw(_ words: [UInt32], in ctx: CGContext) {
    var i = 0
    func word() -> UInt32 {
      defer { i += 1 }
      return words[i]
    }
    func number() -> CGFloat { CGFloat(Float(bitPattern: word())) }
    func point() -> CGPoint { CGPoint(x: number(), y: number()) }
    func rect() -> CGRect { CGRect(x: number(), y: number(), width: number(), height: number()) }
    func brush() {
      let fill = word()
      let stroke = word()
      let width = number()
      if fill != 0 { ctx.setFillColor(color(fill)) }
      if stroke != 0 {
        ctx.setStrokeColor(color(stroke))
        ctx.setLineWidth(width)
      }
      ctx.drawPath(using: fill == 0 ? .stroke : stroke == 0 ? .fill : .fillStroke)
    }
    while i < words.count {
      let op = word()
      switch op {
      case 1: ctx.saveGState()
      case 2: ctx.restoreGState()
      case 3: ctx.clip(to: rect().standardized)
      case 4: ctx.translateBy(x: number(), y: number())
      case 5: ctx.rotate(by: number())
      case 6: ctx.scaleBy(x: number(), y: number())
      case 7: ctx.setLineDash(phase: 0, lengths: (0..<Int(word())).map { _ in number() })
      case 8:
        let box = rect().standardized
        let fill = word()
        let stroke = word()
        let lw = number()
        if fill != 0 {
          ctx.setFillColor(color(fill))
          ctx.fill(box)
        }
        if stroke != 0 {
          ctx.setStrokeColor(color(stroke))
          ctx.stroke(box.insetBy(dx: lw / 2, dy: lw / 2), width: lw)
        }
      case 9:
        let a = point()
        let b = point()
        let lw = number()
        ctx.setStrokeColor(color(word()))
        ctx.setLineWidth(lw)
        ctx.beginPath()
        ctx.move(to: a)
        ctx.addLine(to: b)
        ctx.strokePath()
      case 10:
        let count = Int(word()) / 2
        ctx.beginPath()
        ctx.move(to: point())
        for _ in 1..<count { ctx.addLine(to: point()) }
        ctx.closePath()
        brush()
      case 11:
        let center = point()
        let radius = number()
        let start = number()
        let end = number()
        ctx.beginPath()
        ctx.addArc(
          center: center, radius: radius, startAngle: start, endAngle: end, clockwise: word() != 0)
        brush()
      case 12:
        let anchor = point()
        let size = number()
        let ink = word()
        let align = word()
        let bold = word() >= 600
        let bytes = Int(word())
        let text = words.withUnsafeBytes {
          String(decoding: $0[i * 4..<(i * 4 + bytes)], as: UTF8.self)
        }
        i += (bytes + 3) / 4
        let run = glyphs(Label(text: text, size: size, bold: bold))
        ctx.setFillColor(color(ink))
        ctx.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
        ctx.textPosition = CGPoint(
          x: anchor.x - run.width * CGFloat(align) / 2, y: anchor.y + run.baseline)
        CTLineDraw(run.line, ctx)
      case 13, 14:
        let start = point()
        let end = op == 13 ? point() : start
        let radius = op == 14 ? number() : 0
        let area = op == 13 ? rect() : .zero
        var colors: [CGColor] = []
        var stops: [CGFloat] = []
        for _ in 0..<Int(word()) {
          stops.append(number())
          colors.append(color(word()))
        }
        guard
          let gradient = CGGradient(colorsSpace: space, colors: colors as CFArray, locations: stops)
        else { continue }
        if op == 13 {
          ctx.saveGState()
          ctx.clip(to: area)
          ctx.drawLinearGradient(
            gradient, start: start, end: end,
            options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
          ctx.restoreGState()
        } else {
          ctx.drawRadialGradient(
            gradient, startCenter: start, startRadius: 0, endCenter: end, endRadius: radius,
            options: [])
        }
      case 15:
        ctx.saveGState()
        ctx.setLineWidth(number())
        ctx.setStrokeColor(color(word()))
        ctx.setLineCap(.round)
        ctx.beginPath()
        for _ in 0..<Int(word()) {
          ctx.move(to: point())
          ctx.addLine(to: point())
        }
        ctx.strokePath()
        ctx.restoreGState()
      default:
        assertionFailure("Unexpected GDU operation")
        return
      }
    }
  }
}
