//! G1000 and Perspective+ flight display on the shared 640 × 480 design grid.
use super::*;

const TT: f64 = 86.;
const TB: f64 = 272.;
const YC: f64 = (TT + TB) / 2.;

pub(super) const PFD_KEYS: [&str; 12] = [
    "", "INSET", "", "PFD", "OBS", "CDI", "DME", "XPDR", "IDENT", "TMR/REF", "NRST", "ALERTS",
];
// Perspective+ level-1 softkeys (PG Fig 2-1, 3-1). OBS is subdued in this picture.
pub(super) const PP_PFD_KEYS: [&str; 12] = [
    "", "Map/HSI", "TFC Map", "PFD Opt", "OBS", "CDI", "DME", "XPDR", "Ident", "TMR/REF",
    "Nearest", "Alerts",
];

/// Instrument positions, including the narrow PFD to the right of the EIS in reversion.
struct Layout {
    x0: f64,
    w: f64,
    cx: f64,
    speed: f64,
    alt: f64,
    vsi: f64,
}

impl Layout {
    fn new(x0: f64, w: f64) -> Self {
        let cx = x0 + if w >= 600. { w / 2. } else { 254. };
        Self {
            x0,
            w,
            cx,
            speed: cx - 248.,
            alt: cx + 136.,
            vsi: cx + 208.,
        }
    }
    fn full(&self) -> bool {
        self.w >= 600.
    }
}
const HSI_Y: f64 = 393.;
const HSI_R: f64 = 70.;
const BLACK: &str = "#000";
const EDGE: &str = "#3A4046";
const BORDER: &str = "#4A5056";

// Readouts round as in the web model, including negative half steps and -0.
fn digits(v: f64) -> i64 {
    round(v) as i64
}

fn gs(f: &Flight) -> String {
    format!("{}KT", digits(f.gs.or(f.tas).unwrap_or(f.ias)))
}

pub(super) fn draw(c: &mut Canvas, d: &Display) {
    let pp = d.pp();
    body(c, d, 0., 640.);
    top_bar(c, &d.f, false, !pp, true);
    if pp {
        // Cirrus percent-power box replaces the NAV box (PG Fig 2-1 item 1).
        let power = d
            .pctPower
            .map_or_else(|| "--".to_owned(), |p| digits(p).to_string());
        c.txt(format!("{power}% Power"), 85., 20., WHITE, 15., "center");
    }
    softkeys(c, if pp { &PP_PFD_KEYS } else { &PFD_KEYS }, pp);
}

pub(super) fn body(c: &mut Canvas, d: &Display, x0: f64, w: f64) {
    let l = Layout::new(x0, w);
    let pp = d.pp();
    let f = &d.f;
    attitude(c, d, &l);
    airspeed(c, d, &l);
    altimeter(c, f, &l);
    vsi(c, d, &l);
    hsi(c, f, &l, pp);
    if let Some(a) = &d.afcs {
        afcs_bar(c, a, &l, d.t);
    }
    sensor_ann(c, d, &l);
    ann_window(c, d, &l);

    c.rect(
        x0 + 4.,
        444.,
        if pp { 136. } else { 78. },
        18.,
        BLACK,
        EDGE,
        1.,
    );
    c.txt(
        format!("OAT {}°C", digits(f.oat)),
        x0 + 9.,
        453.,
        WHITE,
        12.,
        "left",
    );
    if pp {
        c.txt(
            format!("OAT {}°F", digits(f.oat * 1.8 + 32.)),
            x0 + 135.,
            453.,
            WHITE,
            12.,
            "right",
        );
        // Flight ID box below COM, no ID entered (PG Fig A-2).
        c.rect(562., TOP + 3., 74., 16., BLACK, EDGE, 1.);
        c.txt("ID", 566., TOP + 11., WHITE, 10., "left");
        c.txt("--------", 632., TOP + 11., WHITE, 11., "right");
    }
    c.rect(540., 426., 96., 18., BLACK, EDGE, 1.);
    c.txt("XPDR", 545., 435., WHITE, 10., "left");
    c.txt(
        f.xpdr.as_deref().unwrap_or("1200"),
        575.,
        435.,
        WHITE,
        12.,
        "left",
    );
    c.txt(
        f.xpdrMode.as_deref().unwrap_or("ALT"),
        631.,
        435.,
        GREEN,
        11.,
        "right",
    );
    c.rect(540., 444., 96., 18., BLACK, EDGE, 1.);
    c.txt(
        if pp { "UTC" } else { "LCL" },
        545.,
        453.,
        WHITE,
        10.,
        "left",
    );
    c.txt(
        f.time.as_deref().unwrap_or("12:00:00"),
        631.,
        453.,
        WHITE,
        12.,
        "right",
    );
}

fn attitude(c: &mut Canvas, d: &Display, l: &Layout) {
    let f = &d.f;
    let cx = l.cx;
    const PPD: f64 = 5.;
    c.save();
    c.clip(l.x0, TOP, l.w, BOT - TOP);
    if f.fail.att {
        c.fill(l.x0, TOP, l.w, BOT - TOP, "#06090C");
        c.red_x(l.speed + 72., TT + 4., l.alt - l.speed - 92., 176.);
        c.restore();
        return;
    }
    let roll = f.roll * D2R;
    let horizon = |c: &mut Canvas| {
        c.translate(cx, YC);
        c.rotate(-roll);
        c.translate(0., f.pitch * PPD);
    };
    horizon(c);
    c.linear(
        0.,
        -420.,
        0.,
        0.,
        &[(0., "#0A2E86"), (1., "#4F8FEA")],
        [-900., -1400., 1800., 1400.],
    );
    c.linear(
        0.,
        0.,
        0.,
        420.,
        &[(0., "#9A6229"), (1., "#4D2E0F")],
        [-900., 0., 1800., 1400.],
    );
    c.line(-900., 0., 900., 0., WHITE, 1.5);
    c.restore();

    // Pitch ladder between the tapes.
    c.save();
    c.clip(l.speed + 72., TT + 2., l.alt - l.speed - 96., 188.);
    horizon(c);
    for step in -20..=20 {
        let p = f64::from(step) * 2.5;
        if step == 0 || (p - f.pitch).abs() > 26. {
            continue;
        }
        let y = -p * PPD;
        let hw = if step % 4 == 0 {
            40.
        } else if step % 2 == 0 {
            20.
        } else {
            10.
        };
        c.line(-hw, y, hw, y, WHITE, 1.5);
        if step % 4 == 0 {
            let label = p.abs().to_string();
            c.txt(&label, -hw - 13., y, WHITE, 13., "center");
            c.txt(label, hw + 13., y, WHITE, 13., "center");
        }
    }
    c.restore();

    // The roll scale rotates with the horizon. The roll pointer stays fixed.
    c.save();
    c.clip(l.x0, TOP, l.w, BOT - TOP);
    c.translate(cx, YC);
    c.rotate(-roll);
    const R: f64 = 112.;
    c.arc(0., 0., R, -150. * D2R, -30. * D2R, false, "", WHITE, 1.6);
    for a in [-60_i32, -45, -30, -20, -10, 10, 20, 30, 45, 60] {
        let r = f64::from(a - 90) * D2R;
        let (s, co) = r.sin_cos();
        if a.abs() == 45 {
            c.poly(
                &[
                    co * R,
                    s * R,
                    (r - 0.03).cos() * (R + 8.),
                    (r - 0.03).sin() * (R + 8.),
                    (r + 0.03).cos() * (R + 8.),
                    (r + 0.03).sin() * (R + 8.),
                ],
                WHITE,
                "",
                1.,
            );
        } else {
            let len = if matches!(a.abs(), 30 | 60) { 14. } else { 8. };
            c.line(co * R, s * R, co * (R + len), s * (R + len), WHITE, 1.6);
        }
    }
    c.poly(&[0., -R, -7., -R - 11., 7., -R - 11.], WHITE, "", 1.);
    c.restore();
    c.poly(
        &[
            cx,
            YC - R + 1.,
            cx - 8.,
            YC - R + 13.,
            cx + 8.,
            YC - R + 13.,
        ],
        WHITE,
        "",
        1.,
    );
    let sk = f.slip.unwrap_or(0.).clamp(-1., 1.) * 16.;
    c.poly(
        &[
            cx - 9. + sk,
            YC - R + 15.,
            cx + 9. + sk,
            YC - R + 15.,
            cx + 11. + sk,
            YC - R + 20.,
            cx - 11. + sk,
            YC - R + 20.,
        ],
        WHITE,
        "",
        1.,
    );

    // Single-cue command bars are relative to the airplane. A right turn
    // command banks clockwise, a pitch increase moves the bars up.
    if let Some(cmd) = d
        .afcs
        .as_ref()
        .filter(|a| a.fd)
        .and_then(|a| a.cmd.as_ref())
    {
        c.save();
        c.translate(cx, YC - (cmd.pitch - f.pitch) * PPD);
        c.rotate((cmd.roll - f.roll) * D2R);
        c.poly(
            &[0., -3., -74., 24., -74., 31., 0., 6., 74., 31., 74., 24.],
            MAG,
            BLACK,
            1.,
        );
        c.restore();
    }
    c.poly(
        &[
            cx,
            YC,
            cx - 62.,
            YC + 25.,
            cx - 36.,
            YC + 25.,
            cx,
            YC + 11.,
            cx + 36.,
            YC + 25.,
            cx + 62.,
            YC + 25.,
        ],
        YEL,
        BLACK,
        1.5,
    );
}
const TOP: f64 = 40.;
const BOT: f64 = 464.;

fn airspeed(c: &mut Canvas, d: &Display, l: &Layout) {
    let x = l.speed;
    let w = 64.;
    let ppk = 3.2;
    let f = &d.f;
    let s = &d.speeds;
    let reference = d.afcs.as_ref().filter(|a| a.fd).and_then(|a| a.iasRef);
    c.fill(x, TT, w, TB - TT, TAPE);
    if d.afcs.as_ref().is_some_and(|a| a.maxspd) {
        if blink_on(d.t) {
            c.fill(x, TT - 20., w, 18., YEL);
            c.txt("MAXSPD", x + w / 2., TT - 11., BLACK, 12., "center");
        }
    } else if let Some(ias) = reference {
        c.rect(x, TT - 20., w, 18., BLACK, BORDER, 1.);
        c.txt(
            format!("{ias}KT"),
            x + w / 2.,
            TT - 11.,
            CYAN,
            14.,
            "center",
        );
    }
    c.rect(x, TB + 2., w, 16., BLACK, EDGE, 1.);
    if d.pp() {
        // GPS ground speed beside TAS (PG p. 48) or below in reversion (Fig 3-19).
        let (gx, gy) = if l.full() {
            (x - 66., TB + 2.)
        } else {
            (x, TB + 20.)
        };
        c.rect(gx, gy, w, 16., BLACK, EDGE, 1.);
        c.txt(
            format!("GS {}", gs(f)),
            gx + w / 2.,
            gy + 8.,
            WHITE,
            11.,
            "center",
        );
    }
    if f.fail.air {
        c.red_x(x, TT, w, TB - TT);
        c.txt("TAS ---KT", x + w / 2., TB + 10., WHITE, 11., "center");
        return;
    }
    c.txt(
        format!("TAS {}KT", digits(f.tas.unwrap_or(f.ias))),
        x + w / 2.,
        TB + 10.,
        WHITE,
        11.,
        "center",
    );

    let ias = f.ias.max(20.);
    let y = |v: f64| YC - (v - ias) * ppk;
    c.save();
    c.clip(x, TT, w + 30., TB - TT);
    let bx = x + w - 7.;
    let mut paint_band = |v0: f64, v1: f64, color: &str, bw: f64, dx: f64| {
        c.fill(bx + dx, y(v1), bw, y(v0) - y(v1), color);
    };
    if let Some([low, _]) = s.white.or(s.green).filter(|v| v[0] != 0.) {
        let lr = s.lowRed.unwrap_or(low).min(low);
        paint_band(20., lr, RED, 7., 0.);
        if lr < low {
            paint_band(lr, low, band("yellow"), 7., 0.);
        }
    }
    if let Some([lo, hi]) = s.green {
        paint_band(lo, hi, band("green"), 7., 0.);
    }
    if let Some([lo, hi]) = s.yellow {
        paint_band(lo, hi, band("yellow"), 7., 0.);
    }
    if let Some([lo, hi]) = s.white {
        paint_band(lo, hi, WHITE, 3., -4.);
    }
    if let Some(red) = s.red.filter(|&v| v != 0.) {
        // Keep the barber pole aligned to Vne and bound work to the tape.
        let start = red + ((ias - 40. - red) / 4.).floor().max(0.) * 4.;
        for n in 0..21 {
            let v = start + 4. * f64::from(n);
            if v >= ias + 40. {
                break;
            }
            paint_band(v, v + 2., RED, 7., 0.);
            paint_band(v + 2., v + 4., WHITE, 7., 0.);
        }
    }
    let first = ((ias - 32.) / 5.).floor() * 5.;
    for n in 0..=13 {
        let v = first + f64::from(n) * 5.;
        if v < 20. || v > ias + 32. {
            continue;
        }
        let yy = y(v);
        let big = v % 10. == 0.;
        c.line(
            x + w - 17. - if big { 6. } else { 0. },
            yy,
            x + w - 9.,
            yy,
            WHITE,
            1.5,
        );
        if big {
            c.txt(v.to_string(), x + w - 27., yy, WHITE, 15., "right");
        }
    }
    // V-speed bugs, FLC reference and six-second trend.
    for (k, v) in [("R", s.vr), ("X", s.vx), ("Y", s.vy), ("G", s.vg)] {
        if let Some(v) = v.filter(|s| (s - ias).abs() <= 30.) {
            c.line(x + w - 2., y(v), x + w + 4., y(v), CYAN, 2.);
            c.txt(k, x + w + 6., y(v), CYAN, 12., "left");
        }
    }
    if let Some(v) = reference {
        let yy = y(v).clamp(TT + 4., TB - 4.);
        c.poly(
            &[
                x + w - 1.,
                yy - 6.,
                x + w + 6.,
                yy - 6.,
                x + w + 6.,
                yy + 6.,
                x + w - 1.,
                yy + 6.,
                x + w + 4.,
                yy,
            ],
            CYAN,
            "",
            1.,
        );
    }
    if let Some(trend) = f.iasTrend.filter(|v| v.abs() > 1.) {
        c.fill(
            x + w - 12.,
            YC.min(YC - trend * ppk),
            3.,
            (trend * ppk).abs(),
            MAG,
        );
    }
    c.restore();
    let over = s.red.is_some_and(|v| f.ias >= v);
    c.poly(
        &[
            x + 4.,
            YC - 15.,
            x + w - 12.,
            YC - 15.,
            x + w - 12.,
            YC - 7.,
            x + w - 3.,
            YC,
            x + w - 12.,
            YC + 7.,
            x + w - 12.,
            YC + 15.,
            x + 4.,
            YC + 15.,
        ],
        if over { RED } else { BLACK },
        WHITE,
        1.5,
    );
    let pointer = if f.ias < 20. {
        "---".to_owned()
    } else {
        digits(f.ias).to_string()
    };
    c.txt(pointer, x + w - 15., YC + 1., WHITE, 21., "right");
}

fn altimeter(c: &mut Canvas, f: &Flight, l: &Layout) {
    let x = l.alt;
    let w = 70.;
    let ppf = 0.32;
    c.fill(x, TT, w, TB - TT, TAPE);
    c.rect(x, TT - 20., w, 18., BLACK, BORDER, 1.);
    if let Some(sel) = f.selAlt {
        c.txt(
            digits(sel).to_string(),
            x + w - 22.,
            TT - 11.,
            CYAN,
            15.,
            "right",
        );
        c.txt("FT", x + w - 4., TT - 10., CYAN, 9., "right");
    }
    c.rect(x, TB + 2., w, 16., BLACK, EDGE, 1.);
    c.txt(
        format!("{:.2}IN", f.baro),
        x + w / 2.,
        TB + 10.,
        CYAN,
        13.,
        "center",
    );

    // Absent hides the scale, a null signal (NaN) hides only the diamond.
    if let Some(dev) = f.gsDev {
        let gx = x - 15.;
        let color = if f.navSrc == "GPS" { MAG } else { GREEN };
        c.fill(gx, YC - 70., 12., 140., TAPE);
        c.txt("G", gx + 6., YC - 78., color, 11., "center");
        for k in [-2., -1., 1., 2.] {
            c.arc(
                gx + 6.,
                YC - k * 30.,
                3.5,
                0.,
                PI * 2.,
                false,
                "",
                WHITE,
                1.2,
            );
        }
        c.line(gx, YC, gx + 12., YC, WHITE, 1.5);
        if dev.is_finite() {
            let yy = YC - dev.clamp(-2.4, 2.4) * 30.;
            c.poly(
                &[gx + 6., yy - 7., gx + 12., yy, gx + 6., yy + 7., gx, yy],
                color,
                BLACK,
                1.,
            );
        }
    }
    if f.fail.air {
        c.red_x(x, TT, w, TB - TT);
        return;
    }
    let alt = f.alt;
    let y = |v: f64| YC - (v - alt) * ppf;
    c.save();
    c.clip(x - 8., TT, w + 8., TB - TT);
    let first = ((alt - 320.) / 20.).floor() * 20.;
    for n in 0..=32 {
        let v = first + f64::from(n) * 20.;
        let yy = y(v);
        let big = v % 100. == 0.;
        c.line(x, yy, x + if big { 12. } else { 6. }, yy, WHITE, 1.5);
        if big {
            c.txt(v.to_string(), x + 16., yy, WHITE, 14., "left");
        }
    }
    if f.vs.abs() > 50. {
        let trend = f.vs * 0.1 * ppf;
        c.fill(x + 2., YC.min(YC - trend), 3., trend.abs(), MAG);
    }
    if let Some(sel) = f.selAlt {
        let yy = y(sel).clamp(TT + 6., TB - 6.);
        c.poly(
            &[
                x - 1.,
                yy - 9.,
                x + 8.,
                yy - 9.,
                x + 8.,
                yy + 9.,
                x - 1.,
                yy + 9.,
                x - 1.,
                yy + 4.,
                x + 4.,
                yy,
                x - 1.,
                yy - 4.,
            ],
            CYAN,
            "",
            1.,
        );
    }
    c.restore();
    // Pointer with rolling last two digits in 20 ft steps.
    c.poly(
        &[
            x - 7.,
            YC,
            x + 2.,
            YC - 7.,
            x + 2.,
            YC - 16.,
            x + w + 2.,
            YC - 16.,
            x + w + 2.,
            YC + 16.,
            x + 2.,
            YC + 16.,
            x + 2.,
            YC + 7.,
        ],
        BLACK,
        WHITE,
        1.5,
    );
    let a20 = digits(alt / 20.).saturating_mul(20);
    c.txt(
        (a20 / 100).to_string(),
        x + 42.,
        YC + 1.,
        WHITE,
        21.,
        "right",
    );
    c.txt(
        format!("{:02}", (a20 % 100).abs()),
        x + 44.,
        YC + 2.,
        WHITE,
        15.,
        "left",
    );
}

fn vsi(c: &mut Canvas, d: &Display, l: &Layout) {
    let x = l.vsi;
    let w = 26.;
    let k = 88. / 2000.;
    let f = &d.f;
    let reference = d.afcs.as_ref().filter(|a| a.fd).and_then(|a| a.vsRef);
    c.poly(
        &[x, TT + 8., x + w, TT + 22., x + w, TB - 22., x, TB - 8.],
        TAPE,
        "",
        1.,
    );
    if let Some(v) = reference {
        c.rect(x - 4., TT - 20., w + 10., 18., BLACK, BORDER, 1.);
        c.txt(
            v.to_string(),
            x + w / 2. + 1.,
            TT - 11.,
            CYAN,
            12.,
            "center",
        );
    }
    if f.fail.air {
        c.red_x(x, TT + 8., w, TB - TT - 16.);
        return;
    }
    for v in (-2000_i32..=2000).step_by(500) {
        let yy = YC - f64::from(v) * k;
        let big = v % 1000 == 0;
        c.line(x, yy, x + if big { 9. } else { 5. }, yy, WHITE, 1.4);
        if big && v != 0 {
            c.txt(
                (v / 1000).abs().to_string(),
                x + 15.,
                yy,
                WHITE,
                12.,
                "center",
            );
        }
    }
    if let Some(v) = reference {
        let yy = YC - v.clamp(-2000., 2000.) * k;
        c.poly(
            &[
                x,
                yy - 5.,
                x + 6.,
                yy - 5.,
                x + 6.,
                yy + 5.,
                x,
                yy + 5.,
                x + 3.,
                yy,
            ],
            CYAN,
            "",
            1.,
        );
    }
    let yy = YC - f.vs.clamp(-2150., 2150.) * k;
    c.poly(
        &[
            x + 2.,
            yy,
            x + 10.,
            yy - 9.,
            x + 40.,
            yy - 9.,
            x + 40.,
            yy + 9.,
            x + 10.,
            yy + 9.,
        ],
        BLACK,
        WHITE,
        1.2,
    );
    if f.vs.abs() >= 100. {
        c.txt(
            digits(f.vs / 50.).saturating_mul(50).to_string(),
            x + 39.,
            yy + 1.,
            WHITE,
            11.,
            "right",
        );
    }
}
fn hsi(c: &mut Canvas, f: &Flight, l: &Layout, pp: bool) {
    let cx = l.cx;
    let cy = HSI_Y;
    let r = HSI_R;
    let cc = if f.navSrc == "GPS" { MAG } else { GREEN };
    // Perspective+ shows HDG and CRS only briefly during setting (POH 7-21, 7-22).
    if !pp {
        c.rect(cx - 116., cy - r - 2., 74., 18., BLACK, EDGE, 1.);
        c.txt("HDG", cx - 111., cy - r + 7., WHITE, 11., "left");
        c.txt(
            format!("{}°", pad3(f.hdgBug)),
            cx - 46.,
            cy - r + 7.,
            CYAN,
            14.,
            "right",
        );
        c.rect(cx + 42., cy - r - 2., 74., 18., BLACK, EDGE, 1.);
        c.txt("CRS", cx + 47., cy - r + 7., WHITE, 11., "left");
        c.txt(
            format!("{}°", pad3(f.crs)),
            cx + 112.,
            cy - r + 7.,
            cc,
            14.,
            "right",
        );
    }
    let heading_box = |c: &mut Canvas, s: &str| {
        c.rect(cx - 26., cy - r - 24., 52., 20., BLACK, WHITE, 1.5);
        c.txt(s, cx, cy - r - 13., WHITE, 16., "center");
    };
    c.save();
    c.translate(cx, cy);
    c.arc(
        0.,
        0.,
        r,
        0.,
        PI * 2.,
        false,
        "rgba(18,20,24,0.88)",
        "#5D656C",
        1.,
    );
    if f.fail.hdg {
        c.restore();
        c.red_x(cx - r * 0.75, cy - r * 0.75, r * 1.5, r * 1.5);
        heading_box(c, "---");
        return;
    }
    // Half-standard and standard rate ticks, six-second turn trend.
    c.save();
    c.rotate(-PI / 2.);
    c.arc(0., 0., r + 5., -24. * D2R, 24. * D2R, false, "", WHITE, 1.);
    for a in [-18., -9., 9., 18.] {
        let (s, co) = (a * D2R).sin_cos();
        c.line(
            co * (r + 5.),
            s * (r + 5.),
            co * (r + 11.),
            s * (r + 11.),
            WHITE,
            1.4,
        );
    }
    let tr = (f.turnRate.unwrap_or(0.) * 6.).clamp(-24., 24.);
    if tr.abs() > 0.5 {
        c.arc(
            0.,
            0.,
            r + 8.,
            (tr * D2R).min(0.),
            (tr * D2R).max(0.),
            false,
            "",
            MAG,
            3.,
        );
    }
    c.restore();

    c.save();
    c.rotate(-f.hdg * D2R);
    for a in (0..360).step_by(5) {
        let (s, co) = (f64::from(a) * D2R).sin_cos();
        let tick = r - if a % 10 == 0 { 10. } else { 5. };
        c.line(s * r, -co * r, s * tick, -co * tick, WHITE, 1.3);
    }
    for (i, label) in [
        "N", "3", "6", "E", "12", "15", "S", "21", "24", "W", "30", "33",
    ]
    .iter()
    .enumerate()
    {
        c.save();
        c.rotate((i * 30) as f64 * D2R);
        c.txt(
            label,
            0.,
            -r + 19.,
            WHITE,
            if i % 3 == 0 { 14. } else { 12. },
            "center",
        );
        c.restore();
    }
    c.save();
    c.rotate(f.hdgBug * D2R);
    c.poly(
        &[
            -8.,
            -r - 1.,
            8.,
            -r - 1.,
            8.,
            -r + 7.,
            3.,
            -r + 7.,
            0.,
            -r + 3.,
            -3.,
            -r + 7.,
            -8.,
            -r + 7.,
        ],
        CYAN,
        "",
        1.,
    );
    c.restore();

    // Course pointer and CDI rotate together on the compass card.
    c.save();
    c.rotate(f.crs * D2R);
    let dot = r * 0.2;
    for k in [-2., -1., 1., 2.] {
        c.arc(k * dot, 0., 3.2, 0., PI * 2., false, "", WHITE, 1.2);
    }
    c.line(0., -r + 26., 0., -r * 0.48, cc, 4.);
    c.poly(&[0., -r + 14., -8., -r + 28., 8., -r + 28.], cc, "", 1.);
    c.line(0., r * 0.48, 0., r - 12., cc, 4.);
    if let Some(cdi) = f.cdi {
        let x = cdi.clamp(-1.25, 1.25) * 2. * dot;
        c.line(x, -r * 0.42, x, r * 0.42, cc, 4.);
    }
    c.restore();
    c.restore();
    c.restore();
    c.save();
    c.translate(cx, cy);
    c.poly(
        &[
            0., -14., 2., -6., 13., 0., 13., 3., 2., 1., 2., 9., 6., 12., 6., 14., 0., 12., -6.,
            14., -6., 12., -2., 9., -2., 1., -13., 3., -13., 0., -2., -6.,
        ],
        WHITE,
        "",
        1.,
    );
    c.restore();
    c.poly(
        &[cx, cy - r + 9., cx - 5., cy - r + 1., cx + 5., cy - r + 1.],
        WHITE,
        "",
        1.,
    );
    c.txt(&f.navSrc, cx - 36., cy - 18., cc, 12., "center");
    heading_box(c, &format!("{}°", pad3(f.hdg)));
}

// Sensor comparator (Perspective+ PG Fig 2-47) and reversionary sensor
// (Fig 2-48) annunciations. Placements are approximate.
fn sensor_ann(c: &mut Canvas, d: &Display, l: &Layout) {
    let mut draw_box = |item: &Comparator, x: f64, y: f64, right: bool| {
        let w = measure(&item.text, 11.) + 8.;
        let left = if right { x - w } else { x };
        c.fill(left, y, w, 14., if item.miscompare { YEL } else { WHITE });
        c.txt(&item.text, left + 4., y + 7.5, BLACK, 11., "left");
        left
    };
    let xr = l.alt - 18.;
    let mut roll_x = xr;
    for item in &d.comparators {
        match item.at.as_str() {
            "IAS" => {
                draw_box(item, l.speed + 66., YC + 16., false);
            }
            "ALT" => {
                draw_box(item, xr, YC + 16., true);
            }
            "VDI" => {
                draw_box(item, xr, TB - 20., true);
            }
            "HDG" => {
                draw_box(item, l.cx + 30., HSI_Y - HSI_R - 21., false);
            }
            "PIT" => roll_x = draw_box(item, xr, TT + 4., true) - 3.,
            _ => {}
        }
    }
    // ROL goes to the left of PIT irrespective of their order.
    for item in d.comparators.iter().filter(|item| item.at == "ROL") {
        draw_box(item, roll_x, TT + 4., true);
    }
    if !d.reversionary.is_empty() {
        c.fill(
            l.speed + 70.,
            TOP + 25.,
            86.,
            d.reversionary.len() as f64 * 13. + 4.,
            "#1B2C78",
        );
        for (i, s) in d.reversionary.iter().enumerate() {
            c.txt(
                s,
                l.speed + 74.,
                TOP + 32. + i as f64 * 13.,
                WHITE,
                11.,
                "left",
            );
        }
    }
}

fn severity(level: &str) -> &'static str {
    match level {
        "w" => RED,
        "c" => YEL,
        _ => WHITE,
    }
}

fn afcs_bar(c: &mut Canvas, a: &Afcs, l: &Layout, t: f64) {
    let y = TOP + 1.;
    let h = 21.;
    let cy = y + h / 2. + 1.;
    let on = blink_on(t);
    let widths = [54., 62., 70., 86., 142., 68.];
    let mut x = l.speed;
    let xs = widths.map(|w| {
        let left = x;
        x += w;
        left
    });
    let mid = |i: usize| xs[i] + widths[i] / 2.;
    c.rect(l.speed, y, x - l.speed, h, BLACK, BORDER, 1.);
    for i in [1, 3, 4] {
        c.line(xs[i], y + 3., xs[i], y + h - 3., BORDER, 1.);
    }
    if let Some(status) = a.sys.as_ref().filter(|s| !s.flash || on) {
        let color = severity(&status.level);
        c.rect(xs[0] + 4., y + 2., widths[0] - 8., h - 4., "", color, 1.5);
        c.txt(&status.text, mid(0), cy, color, 13., "center");
    }
    if a.fd {
        if let Some(s) = a.latArm.as_ref().filter(|s| !s.is_empty()) {
            c.txt(s, mid(1), cy, WHITE, 15., "center");
        }
        if !a.lat.is_empty() && (a.latFlash.is_none() || on) {
            c.txt(
                &a.lat,
                mid(2),
                cy,
                if a.latFlash.as_deref() == Some("y") {
                    YEL
                } else {
                    GREEN
                },
                15.,
                "center",
            );
        }
        if !a.vert.is_empty() && (a.vertFlash.is_none() || on) {
            let color = if a.vertFlash.as_deref() == Some("y") {
                YEL
            } else {
                GREEN
            };
            if let Some(s) = a.vertRef.as_ref().filter(|s| !s.is_empty()) {
                c.txt(&a.vert, xs[4] + 8., cy, color, 15., "left");
                c.txt(s, xs[4] + widths[4] - 8., cy, color, 14., "right");
            } else {
                c.txt(&a.vert, mid(4), cy, color, 15., "center");
            }
        }
        if let Some(s) = a.vertArm.as_ref().filter(|s| !s.is_empty()) {
            let px = (15. * (widths[5] - 6.) / measure(s, 15.)).clamp(9., 15.);
            c.txt(s, mid(5), cy, WHITE, px, "center");
        }
    }
    let main = if a.cws {
        Some(("CWS", WHITE))
    } else if a.ap {
        Some(("AP", GREEN))
    } else {
        a.apFlash
            .as_deref()
            .filter(|_| on)
            .map(|s| ("AP", if s == "abnormal" { RED } else { YEL }))
    };
    if let Some((label, color)) = main {
        c.txt(
            label,
            mid(3) - if a.yd { 17. } else { 0. },
            cy,
            color,
            15.,
            "center",
        );
    }
    if a.yd {
        c.txt(
            "YD",
            mid(3) + if main.is_some() { 17. } else { 0. },
            cy,
            GREEN,
            15.,
            "center",
        );
    }
}
fn clip(s: &str, room: f64, px: f64) -> std::borrow::Cow<'_, str> {
    if measure(s, px) <= room {
        return s.into();
    }
    let mut total = measure("…", px);
    for (i, ch) in s.char_indices() {
        total += measure(ch.encode_utf8(&mut [0; 4]), px);
        if total > room && i > 0 {
            return format!("{}…", s[..i].trim_end()).into();
        }
    }
    format!("{}…", s.trim_end()).into()
}

fn ann_window(c: &mut Canvas, d: &Display, l: &Layout) {
    // Up to 12 annunciations (DA40 CRG 190-00324-07 p. 12-1). Trim comes
    // first, then warnings, cautions and advisories in their original order.
    let trim = d
        .pitchTrim
        .as_deref()
        .filter(|s| !s.is_empty())
        .map(|s| ("w", s));
    if trim.is_none() && d.alerts.is_empty() {
        return;
    }
    let ordered = ["w", "c", "a"].into_iter().flat_map(|level| {
        d.alerts
            .iter()
            .filter(move |(lv, _)| lv == level)
            .map(move |(_, s)| (level, s.as_str()))
    });
    let list: Vec<_> = trim.into_iter().chain(ordered).take(12).collect();
    if list.is_empty() {
        return;
    }
    // Limit the window to the area above the transponder box.
    let fit = |y: f64, rh: f64| list.len().min(((426. - y - 6.) / rh).floor() as usize);
    let narrow_x = l.x0 + l.w - 114.;
    if d.pp() {
        // Perspective+ PG Fig A-2. Frameless, below the altitude pointer.
        // Squeeze all rows together, then reduce the common type size.
        let (x, y, w) = if l.full() {
            let left = l.vsi + 29.;
            (left, YC + 18., l.x0 + l.w - left - 2.)
        } else {
            (narrow_x, TB + 22., 110.)
        };
        let room = w - 6.;
        let widest = |px: f64| list.iter().map(|(_, s)| measure(s, px)).fold(0., f64::max);
        let mut px = 12.;
        let mut k = (room / widest(px)).min(1.);
        if k < 0.75 {
            px = ((px * k / 0.75).floor()).max(8.);
            k = (room / widest(px)).clamp(0.75, 1.);
        }
        let rh = px + 4.;
        let rows = fit(y, rh);
        c.fill(x, y, w, rows as f64 * rh + 6., BLACK);
        for (i, (level, s)) in list.iter().take(rows).enumerate() {
            c.save();
            c.translate(x + 3., y + 3. + i as f64 * rh + rh / 2. + 1.);
            c.scale(k, 1.);
            c.txt(clip(s, room / k, px), 0., 0., severity(level), px, "left");
            c.restore();
        }
        return;
    }
    // The G1000 uses centered text and shrinks rows in reversion.
    let (x, y, w, rh) = if l.full() {
        (l.cx + 240., TT - 20., l.x0 + l.w - l.cx - 243., 16.)
    } else {
        let y = TB + 22.;
        (
            narrow_x,
            y,
            110.,
            ((426. - y - 6.) / list.len() as f64)
                .floor()
                .clamp(10., 16.),
        )
    };
    let rows = fit(y, rh);
    c.rect(x, y, w, rows as f64 * rh + 6., BLACK, WHITE, 1.);
    for (i, (level, s)) in list.iter().take(rows).enumerate() {
        let px = (12. * (w - 8.) / measure(s, 12.))
            .min(rh - 3.)
            .clamp(7., 12.);
        c.txt(
            s,
            x + w / 2.,
            y + 3. + i as f64 * rh + rh / 2. + 1.,
            severity(level),
            px,
            "center",
        );
    }
}

fn pair<'a>(values: &'a Option<[String; 2]>, fallback: [&'a str; 2]) -> [&'a str; 2] {
    values
        .as_ref()
        .map_or(fallback, |[a, b]| [a.as_str(), b.as_str()])
}

pub(super) fn top_bar(c: &mut Canvas, f: &Flight, mfd: bool, nav: bool, com: bool) {
    c.fill(0., 0., 640., TOP, BLACK);
    c.line(0., TOP - 0.5, 640., TOP - 0.5, "#5A6168", 1.);
    if nav {
        let rows = [
            (
                "NAV1",
                pair(&f.nav1, ["117.95", "108.00"]),
                matches!(f.navSrc.as_str(), "VOR1" | "LOC1"),
            ),
            (
                "NAV2",
                pair(&f.nav2, ["110.50", "113.40"]),
                matches!(f.navSrc.as_str(), "VOR2" | "LOC2"),
            ),
        ];
        for (i, (label, [active, standby], on)) in rows.into_iter().enumerate() {
            let yy = 10. + i as f64 * 20.;
            c.txt(label, 4., yy, WHITE, 11., "left");
            if i == 0 {
                c.rect(37., yy - 8., 50., 16., "", CYAN, 1.2);
            }
            c.txt(standby, 62., yy, WHITE, 14., "center");
            c.txt("↔", 95., yy, CYAN, 12., "center");
            c.txt(
                active,
                128.,
                yy,
                if on { GREEN } else { WHITE },
                14.,
                "center",
            );
        }
    }
    if com {
        let rows = [
            ("COM1", pair(&f.com1, ["118.000", "136.975"])),
            ("COM2", pair(&f.com2, ["121.500", "132.450"])),
        ];
        for (i, (label, [active, standby])) in rows.into_iter().enumerate() {
            let yy = 10. + i as f64 * 20.;
            c.txt(
                active,
                498.,
                yy,
                if i == 0 { GREEN } else { WHITE },
                13.,
                "center",
            );
            c.txt("↔", 534., yy, CYAN, 12., "center");
            if i == 0 {
                c.rect(545., yy - 8., 56., 16., "", CYAN, 1.2);
            }
            c.txt(standby, 573., yy, WHITE, 13., "center");
            c.txt(label, 637., yy, WHITE, 10., "right");
        }
    }
    c.line(170., 4., 170., TOP - 4., EDGE, 1.);
    c.line(466., 4., 466., TOP - 4., EDGE, 1.);
    let crs = pad3(f.crs);
    let trk = pad3(f.trk.unwrap_or(f.hdg));
    if mfd {
        let cells = [
            ("GS", gs(f)),
            ("DTK", format!("{crs}°")),
            ("TRK", format!("{trk}°")),
            ("ETE", "--:--".to_owned()),
        ];
        for (i, (k, v)) in cells.into_iter().enumerate() {
            let xx = 182. + i as f64 * 72.;
            c.txt(k, xx, 20., WHITE, 11., "left");
            c.txt(v, xx + 64., 20., MAG, 13., "right");
        }
    } else {
        let status = format!("{}  DTK {crs}°  TRK {trk}°", f.navSrc);
        c.txt(
            f.navStatus.as_ref().unwrap_or(&status),
            318.,
            20.,
            if f.navSrc == "GPS" { MAG } else { GREEN },
            14.,
            "center",
        );
    }
}

pub(super) fn softkeys(c: &mut Canvas, keys: &[&str], pp: bool) {
    c.fill(0., BOT, 640., 480. - BOT, "#0B0D0F");
    let w = 640. / keys.len() as f64;
    for (i, &key) in keys.iter().enumerate() {
        let x = i as f64 * w;
        if i != 0 {
            c.line(x, BOT + 3., x, 478., EDGE, 1.);
        }
        if !key.is_empty() {
            c.txt(
                key,
                x + w / 2.,
                BOT + 8.,
                if pp && key == "OBS" {
                    "#5E666C"
                } else {
                    "#E8ECEE"
                },
                10.,
                "center",
            );
        }
    }
}
