import Foundation
import simd

typealias Point3 = SIMD3<Float>
typealias Matrix = simd_float4x4
let identity = matrix_identity_float4x4

extension SIMD3 where Scalar == Float {
  init(point: [Float]) { self.init(point[0], point[1], point[2]) }
}
func translate(_ offset: Point3) -> Matrix {
  var matrix = identity
  matrix.columns.3 = SIMD4(offset, 1)
  return matrix
}
func rotate(_ angle: Float, _ axis: Point3) -> Matrix {
  Matrix(simd_quatf(angle: angle, axis: axis))
}

enum CameraMode: String, CaseIterable, Identifiable {
  case original = "Reset view"
  case front = "Front"
  case side = "Side"
  case top = "Top"
  case below = "Below"
  case iso = "Isometric"
  var id: String { rawValue }
}

// The orbit is the destination of a camera move. Gestures and saved views use
// it straight away, while the picture travels there from the last visible pose.
final class CameraState {
  var revision = -1
  var orbit = Orbit()
  fileprivate(set) var origin: Orbit?
  private(set) var progress: Float = 1
  private var flight: Transition?
  // The pose on screen when a saved view replaces the orbit.
  var departure: Orbit?

  var moving: Bool { flight != nil }
  var presented: Orbit { origin.map { orbit.moving(from: $0, fraction: progress) } ?? orbit }

  func fly(from pose: Orbit, start: Double, duration: Double) {
    origin = pose
    progress = 0
    flight = Transition(from: 0, to: 1, start: start, duration: duration)
  }

  func advance(to time: Double) {
    guard let flight else { return }
    progress = flight.progress(at: time)
    if progress == 1 { land() }
  }

  func land() {
    origin = nil
    flight = nil
    progress = 1
  }

  // Taking hold of the model stops the camera where it is.
  func hold() {
    guard moving else { return }
    orbit = presented
    land()
  }

  // A gesture during a flight moves both ends, so it takes effect at once.
  func adjust(_ change: (inout Orbit) -> Void) {
    change(&orbit)
    if var pose = origin {
      change(&pose)
      origin = pose
    }
  }
}

struct Orbit {
  var target = Point3.zero
  var yaw: Float = 0
  var pitch: Float = 0
  var radius: Float = 1
  private(set) var zoomScale: Float = 1
  private var projectedBounds: [Point3] = []
  private var fitted: Float?
  private var closeUp = false
  var aspect: Float = 1 { didSet { if aspect != oldValue { fit() } } }
  private let tangent = tan(Float.pi * 19 / 180)
  private var fitTangent: Float { 0.88 * tangent }
  var direction: Point3 { [sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)] }
  var right: Point3 { [cos(yaw), 0, -sin(yaw)] }
  var up: Point3 { simd_cross(direction, right) }
  private var authored: Float { radius * max(1, 0.94 / aspect) }
  var distance: Float { (fitted ?? authored) * zoomScale }
  var eye: Point3 { target + direction * distance }

  mutating func zoom(by factor: Float) {
    zoomScale = min(20, max(0.005, zoomScale / factor))
  }

  // Compute the distance that puts every corner inside a 6% margin on each side.
  // Refit when resizing a window, preserving the user's pan, orbit and pinch.
  private mutating func fit() {
    guard !projectedBounds.isEmpty else {
      fitted = nil
      return
    }
    var required: Float = 0
    for corner in projectedBounds {
      required = max(required, corner.z + max(abs(corner.x) / aspect, abs(corner.y)) / fitTangent)
    }
    // A small group keeps the surroundings its author chose to show.
    fitted = max(required, closeUp ? authored : 0.06)
  }

  // Center the isolated assembly between the four sides of the view frustum.
  // Nearer corners need more room than far ones. Keep this pivot until the next
  // camera command so resizing the view never undoes a pan or pinch.
  private mutating func centerAssembly() {
    guard !projectedBounds.isEmpty else { return }
    let slope = Point3(aspect, 1, 0) * fitTangent
    var low = Point3(repeating: .infinity)
    var high = -low
    for corner in projectedBounds {
      low = simd_min(low, corner - slope * corner.z)
      high = simd_max(high, corner + slope * corner.z)
    }
    let shift = (low + high) * 0.5
    target += right * shift.x + up * shift.y + direction * shift.z
    for i in projectedBounds.indices { projectedBounds[i] -= shift }
  }

  mutating func reset(
    _ positions: [[Float]], mode: CameraMode, focus: Part?, overview: [Part],
    centerGroup: Bool = false, closeUp: Bool = false, exploded: Bool = false,
    preserveViewAngleAndZoom: Bool = false
  ) {
    func center(of part: Part) -> Point3 {
      // The exported exploded pose is a translation of the entire assembly.
      var point = Point3(point: part.center)
      if exploded, let pose = part.motion["explode"]?.last { point += Point3(point: pose) }
      return point
    }
    if !preserveViewAngleAndZoom { zoomScale = 1 }
    self.closeUp = closeUp
    target = Point3(point: positions[1])
    var offset = Point3(point: positions[0]) - target
    radius = simd_length(offset)
    switch mode {
    case .original: break
    case .side: offset = [0, 0, 1]
    case .front: offset = [1, 0, 0]
    case .iso: offset = [1, 0.65, 1]
    case .top: offset = [-0.001, 1, 0]
    case .below: offset = [0.001, -1, 0]
    }
    if let focus {
      target = center(of: focus)
      radius = max(0.06, focus.size * 2)
    }
    if !preserveViewAngleAndZoom {
      yaw = atan2(offset.x, offset.z)
      pitch = asin(max(-1, min(1, simd_normalize(offset).y)))
    }
    projectedBounds.removeAll(keepingCapacity: true)
    if focus == nil {
      let x = right
      let y = up
      let z = direction
      for part in overview {
        var origin = center(of: part) - target
        var e = Point3(point: part.extent)
        if closeUp, let prop = part.prop {
          // Leave room for the whole disc of a turning propeller.
          let hub = Point3(point: prop) - target
          let arm = simd_abs(origin - hub) + e
          let radius = max(arm.y, arm.z)
          origin = [origin.x, hub.y, hub.z]
          e = [e.x, radius, radius]
        }
        for i in 0..<8 {
          let corner =
            origin
            + Point3(i & 1 == 0 ? e.x : -e.x, i & 2 == 0 ? e.y : -e.y, i & 4 == 0 ? e.z : -e.z)
          projectedBounds.append([
            simd_dot(corner, x), simd_dot(corner, y), simd_dot(corner, z),
          ])
        }
      }
    }
    if centerGroup { centerAssembly() }
    fit()
  }

  mutating func pan(_ x: Float, _ y: Float, height: Float) {
    target += (up * y - right * x) * (2 * distance * tangent / height)
  }

  mutating func turn(_ x: Float, _ y: Float) {
    yaw -= x * 0.009
    pitch = min(1.569, max(-1.569, pitch + y * 0.009))
  }

  // The destination retains its fitted bounds for resizing. Only the rendered
  // pose travels. Swing around the pivot by the shorter way instead of cutting
  // through the airplane.
  func moving(from origin: Orbit, fraction: Float) -> Orbit {
    var pose = self
    let swing = yaw - origin.yaw
    pose.yaw = origin.yaw + atan2(sin(swing), cos(swing)) * fraction
    pose.pitch = origin.pitch + (pitch - origin.pitch) * fraction
    pose.target = origin.target + (target - origin.target) * fraction
    pose.fitted = (origin.distance + (distance - origin.distance) * fraction) / zoomScale
    return pose
  }

  var projection: Matrix {
    let near = max(0.0005, min(0.05, distance * 0.002))
    let far = distance + 300
    let y = 1 / tangent
    let z = far / (near - far)
    let perspective = Matrix(
      columns: (
        SIMD4<Float>(y / aspect, 0, 0, 0), [0, y, 0, 0], [0, 0, z, -1], [0, 0, z * near, 0]
      ))
    let basis = Matrix(columns: (SIMD4(right, 0), SIMD4(up, 0), SIMD4(direction, 0), [0, 0, 0, 1]))
    return perspective * basis.transpose * translate(-eye)
  }
}

// Matches the easing of MovingGroup and CameraRig on the web. The display clock
// drives a transition even when the user has paused the crankshaft.
struct Transition {
  static let assembly = 0.7
  static let camera = 1.0
  let from, to: Float
  let start, duration: Double

  func progress(at time: Double) -> Float {
    let t = Float(min(1, max(0, (time - start) / duration)))
    if t < 0.5 { return 4 * t * t * t }
    let u = 1 - t
    return 1 - 4 * u * u * u
  }

  func value(at progress: Float) -> Float { from + (to - from) * progress }
}

// A flick keeps turning the model and settles like the web's orbit damping,
// which sheds 8% of its speed in each frame at 60 Hz.
struct Coast {
  private(set) var velocity: SIMD2<Float>
  private var last: Double
  private static let decay: Float = -60 * log(0.92)
  let pan: Bool

  init?(velocity: SIMD2<Float>, pan: Bool, at time: Double) {
    guard simd_length(velocity) > 60 else { return nil }
    self.velocity = velocity
    self.pan = pan
    last = time
  }

  var finished: Bool { simd_length(velocity) < 6 }

  // Integrate the decay so the distance doesn't depend on the frame rate.
  mutating func step(to time: Double) -> SIMD2<Float> {
    let kept = exp(-Self.decay * Float(max(0, time - last)))
    last = max(last, time)
    defer { velocity *= kept }
    return velocity * ((1 - kept) / Self.decay)
  }
}

private struct Pose {
  var offset = Point3.zero
  var scale = Point3(repeating: 1)
  var rotation = simd_quatf(real: 1, imag: .zero)
  init(_ values: [Float]? = nil) {
    guard let v = values else { return }
    offset = Point3(point: v)
    rotation = simd_quatf(ix: v[3], iy: v[4], iz: v[5], r: v[6])
    scale = [v[7], v[8], v[9]]
  }
  func interpolated(to other: Pose, fraction t: Float) -> Matrix {
    let rotationMatrix = Matrix(simd_slerp(rotation, other.rotation, t))
    let stretch = scale + (other.scale - scale) * t
    return translate(offset + (other.offset - offset) * t) * rotationMatrix
      * Matrix(diagonal: SIMD4(stretch, 1))
  }
}

// Sample the solver's inputs, not world matrices. A belt-driven shaft has to
// rotate about its hub even between samples, including across the 720° seam.
struct MotionPlayback {
  typealias Motion = [String: Float]
  private var samples: [(time: Double, pose: Motion)] = []
  var end: Double? { samples.last?.time }
  var target: Motion? { samples.last?.pose }

  mutating func append(_ pose: Motion, from previous: Motion, at time: Double, elapsed: Double) {
    if samples.isEmpty {
      samples.append((time - elapsed, previous))
    }
    samples.append((time, pose))
    // A little history keeps the display clock independent of timer jitter.
    if samples.count > 4 { samples.removeFirst() }
  }

  func pose(at time: Double) -> Motion? {
    guard let first = samples.first else { return nil }
    if time <= first.time { return first.pose }
    guard let next = samples.firstIndex(where: { $0.time > time }) else { return target }
    let a = samples[next - 1]
    let b = samples[next]
    let t = Float((time - a.time) / (b.time - a.time))
    var pose = a.pose
    // Control travel changes keys as it crosses neutral (pitch1 / pitch-1).
    for (key, finish) in b.pose where a.pose[key] == nil {
      pose[key] = finish * t
    }
    for (key, start) in a.pose {
      let finish = b.pose[key] ?? 0
      guard finish != start else { continue }
      var delta = finish - start
      switch key {
      case "completedCycles": continue
      case "cycle", "crank", "governor", "turns":
        // These tracks advance in turns. Manual scrubs bypass playback.
        if delta < 0 { delta += 1 }
        let phase = start + t * delta
        let wrapped = phase >= 1
        pose[key] = wrapped ? phase - 1 : phase
        if key == "cycle", let count = a.pose["completedCycles"] {
          pose["completedCycles"] = count + (wrapped ? 1 : 0)
        }
        continue
      case "spin":
        // Aircraft propellers turn in the negative direction.
        if delta > 0 { delta -= 2 * .pi }
      case "yaw":
        delta = atan2(sin(delta), cos(delta))
      default: break
      }
      pose[key] = start + t * delta
    }
    return pose
  }
}

extension Part {
  func transform(_ motion: [String: Float], spin: Float) -> Matrix {
    var result = identity
    if let shaft {
      // Preserve fractional drive turns across cycles. Apply the assembly's
      // exploded offset afterwards so the axis moves with the whole assembly.
      let cycles = Double(motion["completedCycles"] ?? 0) + Double(motion["cycle"] ?? 0)
      let turns = (cycles * shaft.turns).truncatingRemainder(dividingBy: 1)
      let rotation = rotate(Float(turns * 2 * .pi), shaft.axis)
      result = translate(shaft.center) * rotation * translate(-shaft.center)
    }
    for key in self.motion.keys.sorted() {
      guard let fraction = motion[key], fraction > 0, let track = self.motion[key] else { continue }
      let index = min(1, fraction) * Float(track.count)
      let i = min(Int(index), track.count - 1)
      let start = Pose(i == 0 ? nil : track[i - 1])
      result = start.interpolated(to: Pose(track[i]), fraction: index - Float(i)) * result
    }
    if let prop {
      let hub = Point3(point: prop)
      result = translate(hub) * rotate(spin, [1, 0, 0]) * translate(-hub) * result
    }
    if role == "c5" {
      let degrees = Float.pi / 180
      let bank = (motion["bank"] ?? 0) * degrees
      let pitch = (motion["pitch"] ?? 0) * degrees
      result = rotate(pitch, [0, 0, 1]) * rotate(bank, [1, 0, 0]) * result
    } else if role == "trainer" {
      let p: Point3 = [motion["x"] ?? 0, motion["height"] ?? 0, motion["z"] ?? 0]
      result =
        translate(p) * rotate(motion["yaw"] ?? 0, [0, 1, 0])
        * rotate(motion["roll"] ?? 0, [0, 0, 1])
    }
    return result
  }
}
