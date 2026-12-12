//! G1000 and Perspective+ mini displays. Both hosts submit the same aircraft
//! snapshot. Rust owns instrument placement and emits a 640 x 480 display list.
//! The web and Apple players only translate primitives into platform drawing calls.
#![allow(non_snake_case, clippy::too_many_arguments)]
use super::PI;
use serde::{Deserialize, Deserializer};

#[path = "gdu_mfd.rs"]
mod mfd;
#[path = "gdu_pfd.rs"]
mod pfd;

// Keep these names in sync with lib/avionics/g1000/types.ts. An absent
// glideslope or second channel differs from a present but invalid one.
fn channel<'de, D: Deserializer<'de>>(d: D) -> Result<Option<f64>, D::Error> {
    Ok(Some(Option::<f64>::deserialize(d)?.unwrap_or(f64::NAN)))
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Failures {
    att: bool,
    air: bool,
    hdg: bool,
}
#[derive(Deserialize)]
struct Flight {
    pitch: f64,
    roll: f64,
    slip: Option<f64>,
    ias: f64,
    tas: Option<f64>,
    gs: Option<f64>,
    alt: f64,
    vs: f64,
    hdg: f64,
    trk: Option<f64>,
    baro: f64,
    oat: f64,
    hdgBug: f64,
    crs: f64,
    cdi: Option<f64>,
    #[serde(default, deserialize_with = "channel")]
    gsDev: Option<f64>,
    navSrc: String,
    selAlt: Option<f64>,
    com1: Option<[String; 2]>,
    com2: Option<[String; 2]>,
    nav1: Option<[String; 2]>,
    nav2: Option<[String; 2]>,
    xpdr: Option<String>,
    xpdrMode: Option<String>,
    time: Option<String>,
    iasTrend: Option<f64>,
    turnRate: Option<f64>,
    navStatus: Option<String>,
    pos: Option<[f64; 2]>,
    xtk: Option<f64>,
    #[serde(default)]
    fail: Failures,
}
#[derive(Deserialize)]
struct Speeds {
    white: Option<[f64; 2]>,
    green: Option<[f64; 2]>,
    yellow: Option<[f64; 2]>,
    red: Option<f64>,
    lowRed: Option<f64>,
    vr: Option<f64>,
    vx: Option<f64>,
    vy: Option<f64>,
    vg: Option<f64>,
}
#[derive(Deserialize)]
struct Status {
    text: String,
    level: String,
    #[serde(default)]
    flash: bool,
}
#[derive(Deserialize)]
struct Command {
    pitch: f64,
    roll: f64,
}
#[derive(Deserialize)]
struct Afcs {
    ap: bool,
    fd: bool,
    #[serde(default)]
    yd: bool,
    #[serde(default)]
    cws: bool,
    lat: String,
    latArm: Option<String>,
    vert: String,
    vertRef: Option<String>,
    vertArm: Option<String>,
    latFlash: Option<String>,
    vertFlash: Option<String>,
    apFlash: Option<String>,
    sys: Option<Status>,
    iasRef: Option<f64>,
    vsRef: Option<f64>,
    #[serde(default)]
    maxspd: bool,
    cmd: Option<Command>,
}
#[derive(Deserialize)]
struct Comparator {
    at: String,
    text: String,
    #[serde(default)]
    miscompare: bool,
}
#[derive(Deserialize)]
struct Gauge {
    label: String,
    unit: Option<String>,
    style: String,
    min: f64,
    max: f64,
    #[serde(default)]
    bands: Vec<(f64, f64, String)>,
    value: Option<f64>,
    #[serde(default, deserialize_with = "channel")]
    value2: Option<f64>,
    digits: Option<String>,
    digits2: Option<String>,
    alert: Option<String>,
    #[serde(default)]
    pointerAlerts: Option<[Option<String>; 2]>,
    scaleStep: Option<f64>,
    text: Option<String>,
    #[serde(default)]
    compact: bool,
    ptrLabel: Option<String>,
    side: Option<Box<Gauge>>,
}
#[derive(Deserialize)]
struct Display {
    f: Flight,
    speeds: Speeds,
    #[serde(default)]
    style: String,
    pctPower: Option<f64>,
    alerts: Vec<(String, String)>,
    afcs: Option<Afcs>,
    pitchTrim: Option<String>,
    #[serde(default)]
    comparators: Vec<Comparator>,
    #[serde(default)]
    reversionary: Vec<String>,
    t: f64,
    #[serde(default)]
    eis: Vec<Gauge>,
    eisTitle: Option<String>,
    #[serde(default)]
    reversion: bool,
    page: Option<String>,
}
impl Display {
    fn pp(&self) -> bool {
        self.style == "perspective"
    }
}

const WHITE: &str = "#FFFFFF";
const CYAN: &str = "#00F0FF";
const MAG: &str = "#FF2EFF";
const GREEN: &str = "#2BFF2B";
const YEL: &str = "#FFE000";
const RED: &str = "#FF2020";
const GRAY: &str = "#8E979E";
const TAPE: &str = "rgba(20,24,28,0.55)";
const D2R: f64 = PI / 180.;
fn band(name: &str) -> &'static str {
    match name {
        "green" => "#14D21E",
        "yellow" => "#FFD400",
        "red" => RED,
        _ => WHITE,
    }
}
fn blink_on(t: f64) -> bool {
    (t * 4.).floor() % 2. == 0.
}
fn round(v: f64) -> f64 {
    let base = v.floor();
    if v - base >= 0.5 {
        base + 1.
    } else {
        base
    }
}
fn pad3(v: f64) -> String {
    let h = round(v.rem_euclid(360.)) as i32;
    format!("{:03}", if h == 0 { 360 } else { h })
}

// Bold Arial advances (1/1000 em) for ASCII, measured on the reference canvas.
// Layout must not require callbacks into the host or a font engine in Wasm.
fn measure(s: &str, px: f64) -> f64 {
    const WIDTHS: [u16; 95] = [
        278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556,
        556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722,
        722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722,
        667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611,
        611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556,
        500, 389, 280, 389, 584,
    ];
    let units = s
        .chars()
        .map(|ch| match ch {
            ' '..='~' => WIDTHS[ch as usize - 32] as f64,
            '…' => 1000.,
            '°' => 400.,
            _ => 600.,
        })
        .sum::<f64>();
    // ALT, ALTS, VOLTS etc. share the same kerned pair.
    (units / 1000. - s.matches("LT").count() as f64 * 152. / 2048.) * px
}

// Packed RRGGBBAA, zero is no brush. The transparent map stop retains its RGB.
fn color(css: &str) -> u32 {
    match css {
        "" => 0,
        "#000" => 255,
        TAPE => 0x14181c8c,
        "rgba(18,20,24,0.88)" => 0x121418e0,
        "rgba(23,48,26,0)" => 0x17301a00,
        "rgba(255,255,255,0.55)" => 0xffffff8c,
        _ => (u32::from_str_radix(&css[1..], 16).expect("GDU palette") << 8) | 255,
    }
}

// A word is either a u32 or IEEE-754 float. Strings are length-prefixed
// UTF-8, padded to a word boundary. See g1000/player.ts and G1000.swift.
#[repr(u32)]
enum Op {
    Save = 1,
    Restore,
    Clip,
    Translate,
    Rotate,
    Scale,
    Dash,
    Rect,
    Line,
    Poly,
    Arc,
    Text,
    Linear,
    Radial,
    Segments,
}
struct Canvas {
    words: Vec<u32>,
}
impl Canvas {
    fn op(&mut self, op: Op, args: &[f64]) {
        self.words.push(op as u32);
        self.floats(args);
    }
    fn floats(&mut self, args: &[f64]) {
        self.words
            .extend(args.iter().map(|v| (*v as f32).to_bits()));
    }
    fn save(&mut self) {
        self.op(Op::Save, &[]);
    }
    fn restore(&mut self) {
        self.op(Op::Restore, &[]);
    }
    fn clip(&mut self, x: f64, y: f64, w: f64, h: f64) {
        self.op(Op::Clip, &[x, y, w, h]);
    }
    fn translate(&mut self, x: f64, y: f64) {
        self.op(Op::Translate, &[x, y]);
    }
    fn rotate(&mut self, a: f64) {
        self.op(Op::Rotate, &[a]);
    }
    fn scale(&mut self, x: f64, y: f64) {
        self.op(Op::Scale, &[x, y]);
    }
    fn dash(&mut self, values: &[f64]) {
        self.op(Op::Dash, &[]);
        self.words.push(values.len() as u32);
        self.floats(values);
    }
    fn brush(&mut self, fill: &str, stroke: &str, lw: f64) {
        self.words
            .extend([color(fill), color(stroke), (lw as f32).to_bits()]);
    }
    fn rect(&mut self, x: f64, y: f64, w: f64, h: f64, fill: &str, stroke: &str, lw: f64) {
        self.op(Op::Rect, &[x, y, w, h]);
        self.brush(fill, stroke, lw);
    }
    fn fill(&mut self, x: f64, y: f64, w: f64, h: f64, fill: &str) {
        self.rect(x, y, w, h, fill, "", 1.);
    }
    fn line(&mut self, x1: f64, y1: f64, x2: f64, y2: f64, stroke: &str, lw: f64) {
        self.op(Op::Line, &[x1, y1, x2, y2, lw]);
        self.words.push(color(stroke));
    }
    fn poly(&mut self, pts: &[f64], fill: &str, stroke: &str, lw: f64) {
        self.op(Op::Poly, &[]);
        self.words.push(pts.len() as u32);
        self.floats(pts);
        self.brush(fill, stroke, lw);
    }
    fn arc(
        &mut self,
        x: f64,
        y: f64,
        r: f64,
        start: f64,
        end: f64,
        ccw: bool,
        fill: &str,
        stroke: &str,
        lw: f64,
    ) {
        self.op(Op::Arc, &[x, y, r, start, end]);
        self.words.push(ccw as u32);
        self.brush(fill, stroke, lw);
    }
    fn red_x(&mut self, x: f64, y: f64, w: f64, h: f64) {
        // Stroke both segments at once so antialiasing at the crossing
        // does not compound the alpha of two overlapping paths.
        self.op(Op::Segments, &[3.]);
        self.words.extend([color(RED), 2]);
        self.floats(&[
            x + 3.,
            y + 3.,
            x + w - 3.,
            y + h - 3.,
            x + w - 3.,
            y + 3.,
            x + 3.,
            y + h - 3.,
        ]);
    }
    fn txt(&mut self, s: impl AsRef<str>, x: f64, y: f64, fill: &str, px: f64, align: &str) {
        self.text(s, x, y, fill, px, align, 700.);
    }
    fn text(
        &mut self,
        s: impl AsRef<str>,
        x: f64,
        y: f64,
        fill: &str,
        px: f64,
        align: &str,
        weight: f64,
    ) {
        self.op(Op::Text, &[x, y, px]);
        let bytes = s.as_ref().as_bytes();
        self.words.extend([
            color(fill),
            match align {
                "center" => 1,
                "right" => 2,
                _ => 0,
            },
            weight as u32,
            bytes.len() as u32,
        ]);
        self.words.extend(bytes.chunks(4).map(|chunk| {
            let mut word = [0; 4];
            word[..chunk.len()].copy_from_slice(chunk);
            u32::from_le_bytes(word)
        }));
    }
    fn stops(&mut self, stops: &[(f64, &str)]) {
        self.words.push(stops.len() as u32);
        for &(position, css) in stops {
            self.words.extend([(position as f32).to_bits(), color(css)]);
        }
    }
    fn linear(
        &mut self,
        x1: f64,
        y1: f64,
        x2: f64,
        y2: f64,
        stops: &[(f64, &str)],
        rect: [f64; 4],
    ) {
        self.op(Op::Linear, &[x1, y1, x2, y2]);
        self.floats(&rect);
        self.stops(stops);
    }
    fn radial(&mut self, x: f64, y: f64, r: f64, stops: &[(f64, &str)]) {
        self.op(Op::Radial, &[x, y, r]);
        self.stops(stops);
    }
}

fn display_list(input: &[u8], mfd: bool) -> Option<Vec<u32>> {
    let d: Display = serde_json::from_slice(input).ok()?;
    let mut c = Canvas {
        words: Vec::with_capacity(4096),
    };
    if mfd || d.reversion {
        mfd::draw(&mut c, &d);
    } else {
        pfd::draw(&mut c, &d);
    }
    Some(c.words)
}

// The Wasm host borrows this area synchronously, first for the JSON bytes
// and then for the result. Native callers supply their own independent buffers.
const MAX_WORDS: usize = 32768;
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn gdu_scratch() -> *mut u32 {
    static mut WORDS: [u32; MAX_WORDS] = [0; MAX_WORDS];
    std::ptr::addr_of_mut!(WORDS).cast()
}

/// # Safety
/// The caller provides a readable UTF-8 input and an aligned writable
/// output of capacity words. They may overlap. Neither is retained.
#[no_mangle]
pub unsafe extern "C" fn airplane_gdu(
    mfd: u32,
    input: *const u8,
    len: usize,
    output: *mut u32,
    capacity: usize,
) -> usize {
    if input.is_null()
        || output.is_null()
        || !output.is_aligned()
        || len == 0
        || len > MAX_WORDS * 4
        || mfd > 1
    {
        return 0;
    }
    // SAFETY: the host owns the bytes and they are consumed before any writes.
    let Some(list) = display_list(unsafe { std::slice::from_raw_parts(input, len) }, mfd == 1)
    else {
        return 0;
    };
    if list.len() > capacity {
        return 0;
    }
    // SAFETY: the new vector cannot overlap the borrowed output buffer.
    unsafe { std::ptr::copy_nonoverlapping(list.as_ptr(), output, list.len()) };
    list.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    const FRAME: &[u8] = br#"{"f":{"pitch":0,"roll":0,"ias":100,"alt":4400,"vs":0,"hdg":0,"baro":29.92,"oat":12,"crs":360,"hdgBug":360,"navSrc":"GPS"},"speeds":{},"alerts":[],"t":0,"eis":[]}"#;

    #[test]
    fn native_and_overlapping_web_buffers_produce_the_same_display() {
        for page in 0..=1 {
            let mut arena = vec![0u32; MAX_WORDS];
            let expected = display_list(FRAME, page == 1).unwrap();
            assert!(expected.len() > 100);
            let ptr = arena.as_mut_ptr();
            // SAFETY: the arena owns both input bytes and output storage.
            unsafe {
                std::ptr::copy_nonoverlapping(FRAME.as_ptr(), ptr.cast(), FRAME.len());
                let count = airplane_gdu(page, ptr.cast(), FRAME.len(), ptr, arena.len());
                assert_eq!(&arena[..count], expected);
            }
        }
    }

    #[test]
    fn malformed_input_and_short_outputs_leave_storage_untouched() {
        let mut word = 42;
        unsafe {
            assert_eq!(
                airplane_gdu(0, FRAME.as_ptr(), FRAME.len(), &mut word, 1),
                0
            );
            assert_eq!(airplane_gdu(1, FRAME.as_ptr(), 3, &mut word, 1), 0);
            assert_eq!(
                airplane_gdu(1, std::ptr::null(), FRAME.len(), &mut word, 1),
                0
            );
        }
        assert_eq!(word, 42);
    }

    #[test]
    fn north_is_360_and_an_invalid_glidepath_is_not_a_hidden_scale() {
        assert_eq!(pad3(0.), "360");
        assert_eq!(pad3(-0.5), "360");
        assert_eq!(pad3(361.), "001");
        let mut input: serde_json::Value = serde_json::from_slice(FRAME).unwrap();
        let hidden = display_list(FRAME, false).unwrap();
        input["f"]["gsDev"] = serde_json::Value::Null;
        let invalid = display_list(&serde_json::to_vec(&input).unwrap(), false).unwrap();
        input["f"]["gsDev"] = 0.into();
        let centered = display_list(&serde_json::to_vec(&input).unwrap(), false).unwrap();
        assert!(hidden.len() < invalid.len() && invalid.len() < centered.len());
    }
}
