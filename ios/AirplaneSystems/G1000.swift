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
  @ObservationIgnored private let painter = DisplayPainter()
  @ObservationIgnored private var pending: (json: String, power: [Bool])?
  @ObservationIgnored private var drawing: Task<Void, Never>?
  @ObservationIgnored private var session = 0
  /// The 3D cockpit takes each finished picture without waiting for a tick.
  @ObservationIgnored var onImage: (() -> Void)?
  nonisolated static let width = 1024
  nonisolated static let height = 768

  /// In other systems the 3D cockpit still shows its PFD and MFD, without the full-screen viewer.
  func update(_ flight: FlightInstruments?, viewer: Bool = true) {
    if !viewer {
      expanded = false
      mfd = false
    }
    guard let flight, let json = flight.gdu else {
      pending = nil
      if power != nil {
        expanded = false
        power = nil
        mfd = false
        image = nil
        session += 1
      }
      return
    }
    let single = flight.singleDisplay == true
    if singleDisplay != single { singleDisplay = single }
    let nextPower = [flight.pfd == true, flight.mfd == true]
    if power != nextPower {
      // Follow automatic reversion once on a bus transition. Afterwards
      // users can still deliberately inspect the failed, black screen.
      if viewer, nextPower[0] != nextPower[1] { mfd = nextPower[1] }
      power = nextPower
    }
    // Text layout takes longer than half a frame at 60 Hz. Paint off the main
    // actor and skip samples that a newer one has already replaced.
    pending = (json, nextPower)
    guard drawing == nil else { return }
    drawing = Task {
      while let next = pending {
        pending = nil
        let current = session
        let picture = await painter.paint(next.json, power: next.power)
        // The study can close its displays while the painter works.
        guard current == session, let picture, picture !== image else { continue }
        image = picture
        onImage?()
      }
      drawing = nil
    }
  }

  /// Wait until the pictures match the last sample.
  func finishDrawing() async { await drawing?.value }

  func screen(mfd: Bool) -> CGImage? {
    image?.cropping(
      to: CGRect(x: mfd ? Self.width : 0, y: 0, width: Self.width, height: Self.height))
  }
}

/// Paints the PFD and MFD side by side.
private actor DisplayPainter {
  private let player = DisplayListPlayer()
  // The last picture stays readable while the next one takes shape.
  private var last: (lists: [[UInt32]], canvas: CGContext, image: CGImage)?

  /// Paints both screens side by side. Returns the same image as before when
  /// no pixel can have changed.
  func paint(_ json: String, power: [Bool]) -> CGImage? {
    let data = Data(json.utf8)
    let lists = power.enumerated().map { index, powered in
      powered ? displayList(data, mfd: index == 1) : []
    }
    // Timers, position and engine values can change without changing a
    // single pixel. Do not rasterize or upload the same picture again.
    if let last, last.lists == lists { return last.image }
    let (w, h) = (CockpitDisplays.width, CockpitDisplays.height)
    guard
      let ctx = CGContext(
        data: nil, width: w * 2, height: h, bitsPerComponent: 8,
        bytesPerRow: 0, space: player.space,
        bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue
          | CGImageAlphaInfo.premultipliedFirst.rawValue)
    else { return nil }
    ctx.setFillColor(gray: 0, alpha: 1)
    ctx.fill(CGRect(x: 0, y: 0, width: w * 2, height: h))
    ctx.translateBy(x: 0, y: CGFloat(h))
    ctx.scaleBy(x: CGFloat(w) / 640, y: -CGFloat(h) / 480)
    ctx.setLineJoin(.round)
    for (index, commands) in lists.enumerated() {
      if let last, let half = last.lists.firstIndex(of: commands) {
        // The other screen usually changes alone.
        copy(last.canvas, half: half, to: ctx, half: index)
      } else if index == 1, lists[0] == commands {
        // In display backup both screens show the same combined page. Paint
        // it just once to avoid duplicate text layout and subpixel differences.
        copy(ctx, half: 0, to: ctx, half: 1)
      } else {
        ctx.saveGState()
        ctx.translateBy(x: CGFloat(index) * 640, y: 0)
        ctx.clip(to: CGRect(x: 0, y: 0, width: 640, height: 480))
        player.draw(commands, in: ctx)
        ctx.restoreGState()
      }
    }
    guard let image = ctx.makeImage() else { return nil }
    last = (lists, ctx, image)
    return image
  }

  private func copy(_ source: CGContext, half: Int, to target: CGContext, half other: Int) {
    source.flush()
    target.flush()
    guard let from = source.data, let to = target.data else { return }
    let bytes = CockpitDisplays.width * 4
    for row in 0..<CockpitDisplays.height {
      to.advanced(by: row * target.bytesPerRow + other * bytes)
        .copyMemory(
          from: from.advanced(by: row * source.bytesPerRow + half * bytes), byteCount: bytes)
    }
  }
}

/// The other instruments on the panel: standby gauges, breaker panels and the
/// M20C's dials. They share one picture, laid out by ios/Export/mesh.mjs.
@MainActor final class CockpitFaces {
  private(set) var image: CGImage?
  private let painter = FacePainter()
  private var pending: (words: [UInt32], atlas: FaceAtlas)?
  private var drawing: Task<Void, Never>?
  private var session = 0
  var onImage: (() -> Void)?

  func reset() {
    pending = nil
    image = nil
    session += 1
  }

  /// Adds the changed faces from Study.faces.
  func update(_ words: [UInt32], atlas: FaceAtlas) {
    guard !words.isEmpty else { return }
    // Each update holds changed faces only, so keep those still waiting.
    // A later copy of the same face paints over the earlier one.
    pending = ((pending?.words ?? []) + words, atlas)
    guard drawing == nil else { return }
    drawing = Task {
      while let next = pending {
        pending = nil
        let current = session
        let picture = await painter.paint(next.words, atlas: next.atlas, session: current)
        guard current == session, let picture else { continue }
        image = picture
        onImage?()
      }
      drawing = nil
    }
  }

  func finishDrawing() async { await drawing?.value }
}

private actor FacePainter {
  private let player = DisplayListPlayer()
  private var canvas: (session: Int, context: CGContext)?

  func paint(_ words: [UInt32], atlas: FaceAtlas, session: Int) -> CGImage? {
    if canvas?.session != session {
      guard
        let ctx = CGContext(
          data: nil, width: atlas.width, height: atlas.height, bitsPerComponent: 8,
          bytesPerRow: 0, space: player.space,
          bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue
            | CGImageAlphaInfo.premultipliedFirst.rawValue)
      else { return nil }
      ctx.setFillColor(gray: 0, alpha: 1)
      ctx.fill(CGRect(x: 0, y: 0, width: atlas.width, height: atlas.height))
      ctx.translateBy(x: 0, y: CGFloat(atlas.height))
      ctx.scaleBy(x: 1, y: -1)
      canvas = (session, ctx)
    }
    guard let ctx = canvas?.context else { return nil }
    var i = 0
    while i + 1 < words.count {
      let index = Int(words[i])
      let end = i + 2 + Int(words[i + 1])
      guard atlas.items.indices.contains(index), end <= words.count else { return nil }
      let face = atlas.items[index]
      ctx.saveGState()
      ctx.translateBy(x: CGFloat(face.x), y: CGFloat(face.y))
      ctx.clip(to: CGRect(x: 0, y: 0, width: face.w, height: face.h))
      ctx.scaleBy(x: CGFloat(face.w) / face.px[0], y: CGFloat(face.h) / face.px[1])
      player.draw(Array(words[(i + 2)..<end]), in: ctx)
      ctx.restoreGState()
      i = end
    }
    return ctx.makeImage()
  }
}

/// Core Graphics player for the private display lists in simulation/src/gdu.rs
/// and ios/Export/canvas.js. Coordinates are points on the web design grid, with Y down.
private final class DisplayListPlayer {
  let space = CGColorSpace(name: CGColorSpace.sRGB)!
  private var palette = [UInt32: CGColor]()
  private struct Label: Hashable {
    let text: String
    let size: CGFloat
    let bold: Bool
    var mono = false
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
    let name =
      label.mono
      ? (label.bold ? "Menlo-Bold" : "Menlo-Regular") : label.bold ? "Arial-BoldMT" : "ArialMT"
    let font = CTFontCreateWithName(name as CFString, label.size, nil)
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
    // Set by operation 18 for the next label.
    var mono = false
    var limit: CGFloat = 0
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
    func path() {
      ctx.beginPath()
      for _ in 0..<Int(word()) {
        switch word() {
        case 0: ctx.move(to: point())
        case 1: ctx.addLine(to: point())
        case 2, 3:
          let back = words[i - 1] == 3
          ctx.addArc(
            center: point(), radius: number(), startAngle: number(), endAngle: number(),
            clockwise: back)
        case 4: ctx.addRect(rect())
        default: ctx.closePath()
        }
      }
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
        let run = glyphs(Label(text: text, size: size, bold: bold, mono: mono))
        // Like canvas, squeeze a label that is wider than its limit.
        let squeeze = limit > 0 && run.width > limit ? limit / run.width : 1
        ctx.setFillColor(color(ink))
        ctx.textMatrix = CGAffineTransform(scaleX: squeeze, y: -1)
        ctx.textPosition = CGPoint(
          x: anchor.x - run.width * squeeze * CGFloat(align) / 2, y: anchor.y + run.baseline)
        CTLineDraw(run.line, ctx)
        mono = false
        limit = 0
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
      case 16:
        let fill = word()
        let stroke = word()
        ctx.setLineCap(word() == 1 ? .round : .butt)
        let width = number()
        path()
        if fill != 0 {
          ctx.setFillColor(color(fill))
          ctx.fillPath()
        } else {
          ctx.setStrokeColor(color(stroke))
          ctx.setLineWidth(width)
          ctx.strokePath()
        }
      case 17:
        path()
        ctx.clip()
      case 18:
        mono = word() != 0
        limit = number()
      default:
        assertionFailure("Unexpected display operation")
        return
      }
    }
  }
}
