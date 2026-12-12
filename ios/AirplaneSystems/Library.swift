import Foundation

struct StudyModel: Decodable, Identifiable, Sendable {
  let id, short, name, sub, doc, category: String
  let systems: [StudySystem]
}

struct StudySystem: Decodable, Identifiable, Sendable {
  let id, name: String
  let blurb, pg, ref, lead: String?
  let facts: [[String]]?
  let notes: [String]?
  let color: Int
  let cam: [[Float]]
}

struct ShaftRotation: Decodable, Sendable, Hashable {
  let center, axis: SIMD3<Float>
  let turns: Double  // Turns per 720° crank cycle.
}

struct Part: Decodable, Sendable {
  let id: String?
  let name, note: String
  let sys: [String]
  let color: Int
  let solid: Int?
  let skin: Bool
  let painted, equipment, spotlightOnly: Bool?
  let screen: String?
  func visible(equipped: Bool) -> Bool { equipment == nil || equipment == equipped }
  let center, extent: [Float]
  let size: Float
  let prop: [Float]?
  let shaft: ShaftRotation?
  let role: String?
  let motion: [String: [[Float]]]
  var isDynamic: Bool { shaft != nil || !motion.isEmpty || prop != nil || role != nil }

  func matches(_ step: WalkStep) -> Bool {
    if let id, step.ids.contains(id) { return true }
    return step.names.contains(name)
      && (step.side == 0 || abs(center[2]) <= 0.05 || center[2] * step.side > 0)
  }
}

struct WalkStep: Decodable, Sendable {
  let title, text, standard, ref: String
  let steps: [String]?
  let note, why, warning, stationNote: String?
  let technique: Bool?
  let motion: [String: Float]?
  let names, ids: [String]
  let side: Float
  let cam: [[Float]]
}

struct Assembly: Decodable, Sendable {
  let parts: [Part]
  let walk: [WalkStep]
  let standardWalk: [WalkStep]?
}

struct StudyControl: Decodable, Identifiable, Equatable {
  enum Kind: String, Decodable { case slider, choice, `switch`, button }
  let id, label, section: String
  let kind: Kind
  let options: [String]?
  let min, max: Double?
  var value: Double?
}

struct BusReading: Decodable, Equatable {
  let name, source: String
  let volts: Double
}

struct FlightInstruments: Decodable, Equatable {
  let powered: Bool
  let pfd, mfd: Bool?
  let gdu: String?
  let singleDisplay: Bool?
  let distribution: [BusReading]?
  let pitch, bank, heading, airspeed, altitude, verticalSpeed: Double?
}

struct Snapshot: Decodable, Equatable {
  var controls: [StudyControl] = []
  var readings: [[String]] = []
  var alerts: [[String]] = []
  var note: String?
  var buses: [BusReading]?
  var flight: FlightInstruments?
}

struct StudyFrame: Decodable {
  let motion: [String: Float]
  let panel: Snapshot?
  private enum CodingKeys: CodingKey { case motion, controls }
  init(from decoder: Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)
    motion = try values.decode([String: Float].self, forKey: .motion)
    panel = values.contains(.controls) ? try Snapshot(from: decoder) : nil
  }
}

enum StudyError: LocalizedError {
  case library, simulation, gpu
  var errorDescription: String? {
    switch self {
    case .library: "The study library is missing or incomplete. Rebuild with npm run ios:build."
    case .simulation: "The simulation could not produce a reading."
    case .gpu: "Metal couldn’t load this model."
    }
  }
}

struct StudyAssets: Sendable {
  static func file(_ key: String) throws -> URL {
    guard let url = Bundle.main.url(forResource: key, withExtension: nil, subdirectory: "Library")
    else { throw StudyError.library }
    return url
  }
  let id: String
  let assembly: Assembly
  let vertices, indices: Data
  let morph, paint: Data?

  static func load(_ id: String) async throws -> StudyAssets {
    func read(_ ext: String) throws -> Data {
      try Data(contentsOf: file(id + "." + ext), options: .mappedIfSafe)
    }
    let assembly = try JSONDecoder().decode(Assembly.self, from: read("json"))
    try Task.checkCancellation()
    let vertices = try read("vertices")
    let indices = try read("indices")
    guard !assembly.parts.isEmpty, !vertices.isEmpty, !indices.isEmpty,
      vertices.count.isMultiple(of: 24), indices.count.isMultiple(of: 12)
    else { throw StudyError.library }
    return StudyAssets(
      id: id, assembly: assembly, vertices: vertices, indices: indices,
      morph: id == "c5-diego-garcia" ? try read("morph") : nil,
      paint: assembly.parts.contains(where: { $0.painted == true }) ? try read("png") : nil)
  }
}

// Use the actual detail pane, including iPad window resizing and a visible library sidebar.
// A single AnyLayout retains the live Metal view across compact/expanded transitions.
struct PanelLayout {
  let sideBySide: Bool
  let stageWidth, stageHeight: CGFloat
  init(width: CGFloat, height: CGFloat, accessibility: Bool, visible: Bool) {
    // A tall, narrow strip limits the wingspan to a fraction of the available
    // width on a portrait tablet. Give those models a full-width stage.
    sideBySide =
      (width >= (accessibility ? 840 : 620) && height <= width * 1.15)
      || (width >= 490 && height < 400)
    let panel = min(width * 0.48, max(accessibility ? 400 : 300, min(width * 0.36, 420)))
    stageWidth = visible && sideBySide ? width - panel : width
    stageHeight =
      visible && !sideBySide ? height * (accessibility ? 0.40 : width >= 620 ? 0.56 : 0.48) : height
  }
}
