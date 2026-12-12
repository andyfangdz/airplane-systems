//! MFD map and engine indications on the shared 640 × 480 design grid.
use super::*;
use std::borrow::Cow;

const EIS_W: f64 = 130.;
const TOP: f64 = 40.;
const BOT: f64 = 464.;
const MFD_KEYS: [&str; 12] = [
    "ENGINE", "", "MAP", "", "", "", "", "", "", "DCLTR", "SHW CHRT", "CHKLIST",
];
const PP_MFD_KEYS: [&str; 12] = [
    "Engine",
    "",
    "Map Opt",
    "",
    "",
    "",
    "",
    "",
    "",
    "Detail",
    "Charts",
    "Checklist",
];

pub(super) fn draw(c: &mut Canvas, d: &Display) {
    let pp = d.pp();
    let mut keys = if pp { PP_MFD_KEYS } else { MFD_KEYS };
    if d.reversion {
        pfd::body(c, d, EIS_W, 640. - EIS_W);
        pfd::top_bar(c, &d.f, false, true, true);
        let pfd_keys = if pp { pfd::PP_PFD_KEYS } else { pfd::PFD_KEYS };
        keys[1..].copy_from_slice(&pfd_keys[1..]);
    } else {
        nav_map(c, d);
        pfd::top_bar(c, &d.f, true, true, !pp);
    }

    c.fill(0., TOP, EIS_W, BOT - TOP, "#05070A");
    c.line(EIS_W - 0.5, TOP, EIS_W - 0.5, BOT, "#5A6168", 1.);
    let mut y = TOP + 4.;
    if let Some(title) = d.eisTitle.as_deref().filter(|s| !s.is_empty()) {
        c.txt(title, EIS_W / 2., y + 7., WHITE, 12., "center");
        y += 16.;
    }
    let on = blink_on(d.t);
    for g in &d.eis {
        y += g.draw(c, y, on);
    }
    pfd::softkeys(c, &keys, pp);
}

fn alert_color(alert: Option<&str>) -> &'static str {
    match alert {
        Some("warning") => RED,
        Some("caution") => YEL,
        _ => WHITE,
    }
}

fn digits(value: f64, formatted: &Option<String>) -> Cow<'_, str> {
    match formatted {
        Some(s) => Cow::Borrowed(s),
        None => Cow::Owned((round(value) as i64).to_string()),
    }
}

impl Gauge {
    fn frac(&self, v: f64) -> f64 {
        ((v - self.min) / (self.max - self.min)).clamp(0., 1.)
    }

    // Missing value2 means no second column. An explicit failure keeps its
    // caption and substitutes a red X for the indication.
    fn second(&self) -> Option<f64> {
        self.value2.filter(|v| v.is_finite())
    }

    fn draw(&self, c: &mut Canvas, y: f64, on: bool) -> f64 {
        let g = self;
        let cx = EIS_W / 2.;
        let color = alert_color(g.alert.as_deref());
        let readout = |c: &mut Canvas, s: &str, x: f64, y: f64, px: f64, align: &str| {
            let inverse = color == RED && on;
            if inverse {
                let tw = measure(s, px);
                let left = x - if align == "right" { tw } else { tw / 2. };
                c.fill(left - 3., y - px / 2. - 1., tw + 6., px + 2., RED);
            }
            c.txt(s, x, y, if inverse { WHITE } else { color }, px, align);
        };
        match g.style.as_str() {
            "head" => {
                c.txt(&g.label, cx, y + 9., GRAY, 11., "center");
                c.line(6., y + 9., 24., y + 9., "#3A4046", 1.);
                c.line(EIS_W - 24., y + 9., EIS_W - 6., y + 9., "#3A4046", 1.);
                18.
            }
            "text" if g.value2.is_some() && g.text.is_none() => {
                let (l, r) = g.label.split_once("  ").unwrap_or((&g.label, ""));
                for (label, x, v, fmt) in [
                    (l, EIS_W * 0.28, g.value, &g.digits),
                    (r.trim_start(), EIS_W * 0.74, g.second(), &g.digits2),
                ] {
                    c.txt(label, x, y + 7., GRAY, 10., "center");
                    if let Some(v) = v {
                        readout(c, &digits(v, fmt), x, y + 21., 13., "center");
                    } else {
                        c.red_x(x - 18., y + 14., 36., 14.);
                    }
                }
                30.
            }
            "text" => {
                c.txt(&g.label, 6., y + 8., WHITE, 11., "left");
                if let Some(text) = &g.text {
                    readout(c, text, EIS_W - 6., y + 8., 12., "right");
                } else if let Some(v) = g.value {
                    readout(c, &digits(v, &g.digits), EIS_W - 6., y + 8., 12., "right");
                } else {
                    c.red_x(EIS_W - 46., y + 1., 40., 14.);
                }
                17.
            }
            "dial" => {
                let (height, cy, r, label_y, label_px, value_y, value_px) = if g.compact {
                    (60., y + 32., 26., 9., 10., 20., 14.)
                } else {
                    (78., y + 42., 33., 12., 11., 27., 15.)
                };
                let a0 = 150. * D2R;
                let sweep = 240. * D2R;
                let angle = |v| a0 + g.frac(v) * sweep;
                for (lo, hi, name) in &g.bands {
                    c.arc(
                        cx,
                        cy,
                        r - 3.,
                        angle(*lo),
                        angle(*hi),
                        false,
                        "",
                        band(name),
                        6.,
                    );
                }
                c.arc(cx, cy, r + 1., a0, a0 + sweep, false, "", WHITE, 1.2);
                for i in 0..=6 {
                    let (sin, cos) = (a0 + (f64::from(i) / 6.) * sweep).sin_cos();
                    c.line(
                        cx + cos * (r + 1.),
                        cy + sin * (r + 1.),
                        cx + cos * (r - 6.),
                        cy + sin * (r - 6.),
                        WHITE,
                        1.2,
                    );
                }
                c.txt(&g.label, cx, cy + label_y, WHITE, label_px, "center");
                if let Some(v) = g.value {
                    let a = angle(v);
                    c.poly(
                        &[
                            cx + a.cos() * (r - 1.),
                            cy + a.sin() * (r - 1.),
                            cx + (a + 1.5).cos() * 4.,
                            cy + (a + 1.5).sin() * 4.,
                            cx + (a - 1.5).cos() * 4.,
                            cy + (a - 1.5).sin() * 4.,
                        ],
                        color,
                        "#000",
                        1.,
                    );
                    readout(
                        c,
                        &digits(v, &g.digits),
                        cx,
                        cy + value_y,
                        value_px,
                        "center",
                    );
                } else {
                    c.red_x(cx - r, cy - r, 2. * r, 2. * r);
                }
                height
            }
            "bar" | "pair" => {
                let pair = g.style == "pair";
                let bx = if pair { 15. } else { 9. };
                let bw = EIS_W - 2. * bx;
                let by = y + if pair {
                    26.
                } else if g.compact {
                    21.
                } else {
                    25.
                };
                let independent = g.pointerAlerts.as_ref();
                if pair && independent.is_some() {
                    readout(c, &g.label, cx, y + 8., 11., "center");
                } else if pair {
                    c.txt(&g.label, cx, y + 8., WHITE, 11., "center");
                } else {
                    if let Some(unit) = g.unit.as_deref().filter(|s| !s.is_empty()) {
                        c.txt(
                            format!("{} {unit}", g.label),
                            6.,
                            y + 8.,
                            WHITE,
                            11.,
                            "left",
                        );
                    } else {
                        c.txt(&g.label, 6., y + 8., WHITE, 11., "left");
                    }
                    if let (Some(_), Some(text)) = (g.value, &g.digits) {
                        readout(c, text, EIS_W - 6., y + 8., 12., "right");
                    }
                }
                c.fill(bx, by, bw, 6., "#3B4147");
                for (lo, hi, name) in &g.bands {
                    c.fill(
                        bx + g.frac(*lo) * bw,
                        by,
                        (g.frac(*hi) - g.frac(*lo)) * bw,
                        6.,
                        band(name),
                    );
                }
                let step = g.scaleStep.filter(|s| *s > 0.);
                if let Some(step) = step {
                    // One mark per design pixel is already finer than the printed scale.
                    let mut mark = g.min;
                    for _ in 0..=bw as usize {
                        if mark > g.max {
                            break;
                        }
                        let x = bx + g.frac(mark) * bw;
                        c.line(x, by + 6., x, by + 9., WHITE, 1.);
                        c.txt(round(mark).to_string(), x, by + 25., GRAY, 9., "center");
                        mark += step;
                    }
                    for (lo, hi, name) in &g.bands {
                        if lo == hi {
                            c.fill(bx + g.frac(*lo) * bw, by, 1.5, 6., band(name));
                        }
                    }
                }
                let pointer = |c: &mut Canvas, v, up, label: &str| {
                    let x = bx + g.frac(v) * bw;
                    let pc = if let Some(alerts) = independent {
                        alert_color(alerts[if up { 0 } else { 1 }].as_deref())
                    } else {
                        color
                    };
                    let (tip, base, center) = if up { (-1., -11., -7.) } else { (7., 17., 13.) };
                    c.poly(
                        &[x, by + tip, x - 6., by + base, x + 6., by + base],
                        pc,
                        "#000",
                        1.,
                    );
                    if !label.is_empty() {
                        c.txt(label, x, by + center, "#000", 8., "center");
                    }
                };
                if let Some(v) = g.value {
                    pointer(
                        c,
                        v,
                        true,
                        if pair {
                            "L"
                        } else {
                            g.ptrLabel.as_deref().unwrap_or("")
                        },
                    );
                } else {
                    c.red_x(bx, by - 10., bw, 22.);
                }
                if pair {
                    if let Some(v) = g.second() {
                        pointer(c, v, false, "R");
                    } else if g.value2.is_some() {
                        c.red_x(bx, by - 4., bw, 22.);
                    }
                    if step.is_some() {
                        return 58.;
                    }
                    c.txt(round(g.min).to_string(), 4., by + 3., GRAY, 9., "left");
                    c.txt("F", EIS_W - 4., by + 3., GRAY, 9., "right");
                    50.
                } else if g.compact {
                    30.
                } else {
                    36.
                }
            }
            "tanks" => {
                g.tanks(c, y);
                100.
            }
            _ => 0.,
        }
    }

    // Perspective+ PG Fig 3-2. The two tank pointers follow their own bands.
    fn tanks(&self, c: &mut Canvas, y: f64) {
        let top = y + 12.;
        let height = 62.;
        let bottom = top + height;
        let bar = |c: &mut Canvas, x: f64, g: &Gauge, v: Option<f64>, left: bool| {
            c.fill(x, top, 6., height, "#3B4147");
            for (lo, hi, name) in &g.bands {
                c.fill(
                    x,
                    bottom - g.frac(*hi) * height,
                    6.,
                    (g.frac(*hi) - g.frac(*lo)) * height,
                    band(name),
                );
            }
            let Some(v) = v else {
                c.red_x(x - 7., top, 20., height);
                return;
            };
            let color = match g
                .bands
                .iter()
                .find(|(lo, hi, _)| v >= *lo && v <= *hi)
                .map(|b| b.2.as_str())
            {
                Some("red") => RED,
                Some("yellow") => YEL,
                _ => WHITE,
            };
            let y = bottom - g.frac(v) * height;
            let (tip, base) = if left {
                (x - 1., x - 10.)
            } else {
                (x + 7., x + 16.)
            };
            c.poly(&[tip, y, base, y - 5., base, y + 5.], color, "#000", 1.);
        };
        c.line(4., y + 1., EIS_W - 4., y + 1., "#3A4046", 1.);
        bar(c, 18., self, self.value, true);
        bar(c, 46., self, self.second(), false);
        c.txt("F", 35., top - 5., GRAY, 8., "center");
        let mut mark = self.min;
        for _ in 0..=height as usize {
            if mark >= self.max - 2. {
                break;
            }
            c.txt(
                mark.to_string(),
                35.,
                bottom - self.frac(mark) * height,
                GRAY,
                8.,
                "center",
            );
            mark += 5.;
        }
        c.txt("L", 21., bottom + 8., WHITE, 10., "center");
        c.txt("R", 49., bottom + 8., WHITE, 10., "center");
        c.txt(&self.label, 35., bottom + 20., WHITE, 11., "center");
        if let Some(sd) = &self.side {
            bar(c, EIS_W - 26., sd, sd.value, true);
            if let Some(v) = sd.value {
                c.txt(
                    digits(v, &sd.digits),
                    EIS_W - 6.,
                    bottom + 8.,
                    alert_color(sd.alert.as_deref()),
                    13.,
                    "right",
                );
            }
            c.txt(&sd.label, EIS_W - 6., bottom + 20., WHITE, 10., "right");
        }
    }
}

// The study map uses the web model's illustrative grid, not navigation data.
const WPT: [&str; 10] = [
    "KOLAY", "DEMIE", "TRAXX", "PIKKE", "OSHEA", "LUNIX", "MORRA", "VIKKO", "BEENO", "ZAPPA",
];

fn hash(i: f64, j: f64) -> f64 {
    let s = (i * 127.1 + j * 311.7).sin() * 43758.5453;
    s - s.floor()
}

// World grid in a 26 nm radius of the airplane. Round outwards at both edges.
fn cells(at: f64, spacing: f64) -> impl Iterator<Item = f64> {
    let first = ((at - 26.) / spacing).floor();
    let last = ((at + 26.) / spacing).ceil();
    (0..=(last - first) as u8).map(move |i| first + f64::from(i))
}

const MAP_Y: f64 = TOP + 18.;
const MAP_W: f64 = 640. - EIS_W;
const MAP_H: f64 = BOT - MAP_Y;
const MX: f64 = EIS_W + MAP_W / 2.;
const MY: f64 = MAP_Y + MAP_H * 0.68;
const PX_PER_NM: f64 = 15.;

struct Map {
    east: f64,
    north: f64,
    sin: f64,
    cos: f64,
}

impl Map {
    // World coordinates are nautical miles east/north, display coordinates
    // are right/down with the track pointing to the top of the map.
    fn project(&self, x: f64, y: f64) -> (f64, f64) {
        let dx = x - self.east;
        let dy = y - self.north;
        (
            MX + (dx * self.cos - dy * self.sin) * PX_PER_NM,
            MY - (dx * self.sin + dy * self.cos) * PX_PER_NM,
        )
    }

    fn terrain(&self, c: &mut Canvas) {
        c.fill(EIS_W, MAP_Y, MAP_W, MAP_H, "#17301A");
        for i in cells(self.east, 4.) {
            for j in cells(self.north, 4.) {
                let (x, y) = self.project(i * 4. + hash(j, i) * 4., j * 4. + hash(i + 7., j) * 4.);
                let r = (1.6 + 2.6 * hash(i + 3., j - 5.)) * PX_PER_NM;
                if x + r < EIS_W || x - r > 640. || y + r < MAP_Y || y - r > BOT {
                    continue;
                }
                let v = hash(i, j);
                let color = if v < 0.07 {
                    "#1E4F9A"
                } else if v < 0.45 {
                    "#24452A"
                } else if v < 0.75 {
                    "#3D5A2C"
                } else if v < 0.92 {
                    "#6B6436"
                } else {
                    "#7E5634"
                };
                c.radial(x, y, r, &[(0., color), (1., "rgba(23,48,26,0)")]);
            }
        }
    }

    fn airports(&self, c: &mut Canvas) {
        let letter = |i, j| char::from(b'A' + (hash(i, j) * 26.).floor() as u8);
        for i in cells(self.east, 9.) {
            for j in cells(self.north, 9.) {
                if hash(i + 11., j + 13.) > 0.3 {
                    continue;
                }
                let (x, y) = self.project(i * 9. + 4., j * 9. + 4.);
                c.arc(x, y, 5., 0., 2. * PI, false, "", "#3FA0FF", 2.);
                c.line(x - 7., y, x + 7., y, "#3FA0FF", 2.);
                let id = format!(
                    "K{}{}{}",
                    letter(i, j + 1.),
                    letter(i + 2., j),
                    letter(i, j + 3.)
                );
                c.txt(id, x + 9., y - 7., WHITE, 10., "left");
            }
        }
    }

    fn course(&self, c: &mut Canvas, crs: f64, xtk: f64) {
        // Positive cross-track distance puts the airplane to the right of
        // the course. Keep the waypoints anchored to the same 12 nm grid.
        let (ux, uy) = (crs * D2R).sin_cos();
        let ox = self.east - xtk * uy;
        let oy = self.north + xtk * ux;
        let along = ox * ux + oy * uy;
        let bx = ox - ux * along;
        let by = oy - uy * along;
        let (ax, ay) = self.project(bx + ux * (along - 60.), by + uy * (along - 60.));
        let (ex, ey) = self.project(bx + ux * (along + 60.), by + uy * (along + 60.));
        c.line(ax, ay, ex, ey, MAG, 3.5);
        let n0 = (along / 12.).floor();
        for offset in -2..=3 {
            let n = n0 + f64::from(offset);
            let (x, y) = self.project(bx + ux * n * 12., by + uy * n * 12.);
            c.poly(
                &[
                    x,
                    y - 6.,
                    x + 2.,
                    y - 2.,
                    x + 6.,
                    y,
                    x + 2.,
                    y + 2.,
                    x,
                    y + 6.,
                    x - 2.,
                    y + 2.,
                    x - 6.,
                    y,
                    x - 2.,
                    y - 2.,
                ],
                WHITE,
                "",
                1.,
            );
            let name = WPT[n.rem_euclid(WPT.len() as f64) as usize];
            c.txt(
                name,
                x + 9.,
                y + 1.,
                if offset == 1 { MAG } else { WHITE },
                11.,
                "left",
            );
        }
    }
}

fn nav_map(c: &mut Canvas, d: &Display) {
    let f = &d.f;
    let [east, north] = f.pos.unwrap_or([0., 0.]);
    let track = f.trk.unwrap_or(f.hdg);
    let (sin, cos) = (track * D2R).sin_cos();
    let map = Map {
        east,
        north,
        sin,
        cos,
    };
    c.save();
    c.clip(EIS_W, MAP_Y, MAP_W, MAP_H);
    map.terrain(c);
    map.airports(c);
    map.course(c, f.crs, f.xtk.unwrap_or(0.));

    // Ten-mile compass ring.
    let r = 10. * PX_PER_NM;
    c.dash(&[4., 4.]);
    c.arc(
        MX,
        MY,
        r,
        0.,
        2. * PI,
        false,
        "",
        "rgba(255,255,255,0.55)",
        1.,
    );
    c.dash(&[]);
    let labels = [
        "N", "3", "6", "E", "12", "15", "S", "21", "24", "W", "30", "33",
    ];
    for (tick, label) in labels.iter().enumerate() {
        let (sin, cos) = ((tick as f64 * 30. - track) * D2R).sin_cos();
        c.line(
            MX + sin * (r - 6.),
            MY - cos * (r - 6.),
            MX + sin * r,
            MY - cos * r,
            WHITE,
            1.2,
        );
        c.txt(
            label,
            MX + sin * (r + 10.),
            MY - cos * (r + 10.),
            WHITE,
            12.,
            "center",
        );
    }
    c.fill(MX + r * 0.7 - 2., MY + r * 0.7 - 8., 38., 16., "#000");
    c.txt(
        "10NM",
        MX + r * 0.7 + 17.,
        MY + r * 0.7,
        WHITE,
        11.,
        "center",
    );

    c.save();
    c.translate(MX, MY);
    c.scale(1.3, 1.3);
    c.poly(
        &[
            0., -14., 2., -6., 13., 0., 13., 3., 2., 1., 2., 9., 6., 12., 6., 14., 0., 12., -6.,
            14., -6., 12., -2., 9., -2., 1., -13., 3., -13., 0., -2., -6.,
        ],
        WHITE,
        "#000",
        1.,
    );
    c.restore();
    c.restore();
    c.fill(EIS_W, TOP, MAP_W, 18., "#22272C");
    c.txt(
        d.page.as_deref().unwrap_or("MAP - NAVIGATION MAP"),
        MX,
        TOP + 9.,
        WHITE,
        12.,
        "center",
    );
    c.fill(EIS_W + 4., MAP_Y + 4., 54., 16., "#000");
    c.txt("TRK UP", EIS_W + 31., MAP_Y + 12., WHITE, 11., "center");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_failed_second_sensor_is_distinct_from_a_single_readout() {
        let mut input = serde_json::json!({
            "style": "text", "label": "M BUS V  E BUS V", "min": 0, "max": 40, "value": 28
        });
        let gauge = |data| serde_json::from_value::<Gauge>(data).unwrap();
        assert!(gauge(input.clone()).value2.is_none());

        input["value2"] = serde_json::Value::Null;
        let failed = gauge(input.clone());
        assert!(failed.value2.is_some());
        assert_eq!(failed.second(), None);

        input["value2"] = 0.into();
        assert_eq!(gauge(input).second(), Some(0.));
    }

    #[test]
    fn map_grid_matches_the_web_study_on_both_sides_of_the_origin() {
        // Frozen samples from the original JS map, including negative indices.
        for (i, j, expected) in [
            (1., 1., 0.10468242550996365),
            (1., -5., 0.4024706518466701),
            (-8., 1., 0.8108766247678432),
        ] {
            assert!((hash(i, j) - expected).abs() < 1e-10);
        }
        let map = Map {
            east: -2.,
            north: 6.,
            sin: 1.,
            cos: 0.,
        };
        assert_eq!(map.project(-2., 6.), (MX, MY));
        assert_eq!(map.project(8., 6.), (MX, MY - 150.));
        assert_eq!(map.project(-2., 16.), (MX - 150., MY));
    }
}
