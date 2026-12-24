//! Automatic transitions for the GFC 700 and KAP 140. Panel keys are handled
//! separately. Keep the same tick order as the director and the servo models.
use super::flag;

fn sign(x: f64) -> f64 {
    if x == 0. {
        0.
    } else {
        x.signum()
    }
}
fn captures(vs: f64, err: f64, limit: f64) -> bool {
    sign(vs) == sign(err) && err.abs() <= limit
}
fn glide_capture(dots: f64) -> bool {
    (-0.15..=0.3).contains(&dots)
}

record!(Gfc {
    lat,
    latArm,
    vert,
    armed,
    fd,
    ap,
    cws,
    apr,
    clearSrc,
    pft,
    tone,
    disconnect,
    rol,
    pit,
    alt,
    rearm,
    away,
    latFlash,
    vertFlash,
    resetFlash,
    until
});
record!(GfcInput {
    now,
    pftEnd,
    failTest,
    servoFail,
    att,
    air,
    hdgFail,
    navLost,
    dots,
    gs,
    pathErr,
    heading,
    course,
    bcKey,
    bcAngle,
    pitch,
    pitMin,
    pitMax,
    selected,
    altitude,
    vs
});

// Mode codes follow the tables in lib/avionics/gfc700.ts. Armed vertical
// modes are a bit set. A negative flash code denotes a lost (yellow) mode.
const ROL: f64 = 1.;
const HDG: f64 = 2.;
const GPS: f64 = 3.;
const VOR: f64 = 4.;
const LOC: f64 = 5.;
const BC: f64 = 6.;
const VAPP: f64 = 7.;
const PIT: f64 = 1.;
const ALT: f64 = 2.;
const ALTS: f64 = 3.;
const VS: f64 = 4.;
const FLC: f64 = 5.;
const VPTH: f64 = 6.;
const GS: f64 = 7.;
const GP: f64 = 8.;
const GA: f64 = 9.;
fn nav(m: f64) -> bool {
    matches!(m, GPS | VOR | LOC | BC | VAPP)
}
fn path_lat(m: f64) -> f64 {
    if m == GS {
        LOC
    } else {
        GPS
    }
}
fn bit(m: f64) -> u32 {
    1 << (m as u32)
}
impl Gfc {
    fn revert_pitch(&mut self, i: &GfcInput, armed: &mut u32, lost: bool) {
        self.vertFlash = if lost { -self.vert } else { 0. };
        self.resetFlash = 1.;
        self.vert = PIT;
        self.pit = i.pitch.max(i.pitMin).min(i.pitMax);
        *armed = bit(ALTS) | (*armed & (bit(GS) | bit(GP)));
    }
    fn roll_level(&mut self) {
        self.latFlash = -self.lat;
        self.lat = ROL;
        self.rol = 0.;
    }
    fn capture(&mut self, mode: f64) {
        self.vert = mode;
        self.vertFlash = mode;
    }
}

// Cessna NAV III CRG 190-00384-13, DA40 CRG 190-00324-07 section 6
// and DA40 AFMS 190-00492-00. Losses precede captures within a sample.
pub(super) fn gfc(mut data: &mut [f64]) -> Option<()> {
    let s = Gfc::take(&mut data)?;
    let i = GfcInput::take(&mut data)?;
    if s.pft == 1. && i.now >= i.pftEnd {
        s.pft = if i.failTest != 0. { 3. } else { 2. };
        s.tone = i.now + 2.;
    }
    if s.ap != 0. && (i.servoFail != 0. || i.att != 0. || i.air != 0.) {
        s.ap = 0.;
        s.cws = 0.;
        s.disconnect = 1.;
        s.tone = f64::INFINITY;
    }
    if s.fd != 0. && i.att != 0. {
        s.fd = 0.;
        s.lat = ROL;
        s.latArm = 0.;
        s.vert = PIT;
        s.armed = 0.;
    }
    if s.fd == 0. {
        return Some(());
    }
    let mut armed = s.armed as u32;
    let paths = bit(GS) | bit(GP);
    if !i.pathErr.is_finite() {
        if s.vert == VPTH {
            s.revert_pitch(i, &mut armed, true);
        }
        armed &= !bit(VPTH);
        s.rearm = f64::NAN;
    }
    if i.air != 0. && matches!(s.vert, ALT | ALTS | VS | FLC | VPTH) {
        s.revert_pitch(i, &mut armed, true);
    }
    if i.hdgFail != 0. && s.lat == HDG {
        s.roll_level();
    }
    if i.navLost != 0. && (nav(s.lat) || nav(s.latArm)) {
        if nav(s.latArm) {
            s.latArm = 0.;
            armed &= !paths;
        }
        s.apr = 0.;
        s.clearSrc = 1.;
        if nav(s.lat) {
            s.roll_level();
        }
    }
    // CRG 6-15. A path needs the matching lateral approach mode.
    if matches!(s.vert, GS | GP) && (!i.gs.is_finite() || s.lat != path_lat(s.vert) || s.apr == 0.)
    {
        s.revert_pitch(i, &mut armed, true);
    }
    for path in [GS, GP] {
        if armed & bit(path) != 0 && s.lat != path_lat(path) && s.latArm != path_lat(path) {
            armed &= !paths;
        }
    }
    if i.bcKey == 0. && s.apr == 0. {
        let m = if super::flight::signed(i.course - i.heading).abs() > i.bcAngle {
            BC
        } else {
            LOC
        };
        if matches!(s.lat, LOC | BC) {
            s.lat = m;
        }
        if matches!(s.latArm, LOC | BC) {
            s.latArm = m;
        }
    }
    if nav(s.latArm) && i.dots.abs() <= 1. {
        s.lat = s.latArm;
        s.latArm = 0.;
        s.latFlash = s.lat;
    }
    let err = i.selected - i.altitude;
    if armed & bit(ALTS) != 0
        && matches!(s.vert, PIT | VS | FLC | GA | VPTH)
        && captures(i.vs, err, 50_f64.max(i.vs.abs() / 5.))
    {
        s.capture(ALTS);
        s.alt = i.selected;
        armed = bit(ALT) | (armed & paths);
    } else if s.vert == ALTS {
        if i.selected != s.alt {
            s.revert_pitch(i, &mut armed, false);
        } else if (i.altitude - s.alt).abs() < 50. {
            s.capture(ALT);
            armed &= paths;
        }
    }
    let path = if armed & bit(GS) != 0 { GS } else { GP };
    if armed & bit(path) != 0 && s.lat == path_lat(path) && s.apr != 0. && glide_capture(i.gs) {
        s.capture(path);
        armed = 0;
    }
    // CRG 6-13. Re-arming VPTH with a pitch key inhibits recapture.
    if armed & bit(VPTH) != 0 {
        let distance = i.pathErr.abs();
        if s.rearm.is_finite() && distance > 250. {
            s.away = 1.;
        }
        let ready = !s.rearm.is_finite() || (i.now >= s.rearm && s.away != 0. && distance < 200.);
        if ready && distance < 40. && i.selected < i.altitude - 75. {
            s.capture(VPTH);
            armed = bit(ALTS) | (armed & paths);
            s.rearm = f64::NAN;
        }
    }
    if s.latFlash != 0. || s.vertFlash != 0. {
        s.until = i.now + 10.;
    }
    s.armed = armed as f64;
    Some(())
}

record!(Kap {
    ready,
    ap,
    hold,
    lat,
    latArm,
    vert,
    gsArm,
    altArm,
    lostLat,
    lostGs,
    vsRef,
    altRef,
    apFlash,
    tone,
    toneKind,
    showVs,
    dispUntil,
    pt,
    trim,
    zone,
    from,
    side,
    crossed,
    flashUntil
});
record!(KapInput {
    now,
    dt,
    readyTime,
    failed,
    trimFail,
    navLost,
    loc,
    dots,
    gs,
    gsErr,
    selected,
    altitude,
    vs,
    ias,
    vsMin,
    vsMax
});

// C182T POH Supplement 3. NAV, APR, REV have lateral codes 3, 4, 5.
// VS, ALT and GS have vertical codes 1, 2, 3 respectively.
const APR: f64 = 4.;
const KVS: f64 = 1.;
const KALT: f64 = 2.;
const KGS: f64 = 3.;
pub(super) fn kap(mut data: &mut [f64]) -> Option<()> {
    let s = Kap::take(&mut data)?;
    let i = KapInput::take(&mut data)?;
    if i.vsMin > i.vsMax || !i.vsMin.is_finite() || !i.vsMax.is_finite() {
        return None;
    }
    if s.ready == 0. && i.now >= i.readyTime {
        s.ready = 1.;
        s.tone = i.now + 2.;
        s.toneKind = 1.;
    }
    if s.ap != 0. && i.failed != 0. {
        s.ap = 0.;
        s.hold = 0.;
        s.pt = 0.;
        s.apFlash = i.now + 5.;
        s.tone = i.now + 2.;
        s.toneKind = 2.;
    }
    if s.ready == 0. {
        return Some(());
    }
    if s.ap != 0. {
        if s.hold != 0. && s.vert == KVS {
            s.vsRef = (s.vsRef + s.hold * 300. * i.dt).clamp(i.vsMin, i.vsMax);
            s.showVs = 1.;
            s.dispUntil = i.now + 3.;
        }
        // Loss of the source cancels GS arming. Loss of GS alone permits
        // recapture. Nearest hundred rounds ties toward positive infinity.
        let lost = (s.lat >= 3. || s.latArm != 0.) && i.navLost != 0.;
        if lost {
            s.lostLat = if s.latArm != 0. { s.latArm } else { s.lat };
            s.lat = ROL;
            s.latArm = 0.;
            s.gsArm = 0.;
        }
        if s.vert == KGS && (lost || !i.gs.is_finite()) {
            s.vert = KVS;
            s.vsRef = (((i.vs / 100.) + 0.5).floor() * 100.).clamp(i.vsMin, i.vsMax);
            s.lostGs = 1.;
            s.gsArm = flag(!lost);
        }
    }
    if s.gsArm != 0. && i.gs.is_finite() && s.vert != KGS {
        s.lostGs = 0.;
    }
    if s.ap != 0. {
        if s.latArm != 0. && i.dots.abs() < 2. {
            s.lat = s.latArm;
            s.latArm = 0.;
            if s.lat == APR && i.loc != 0. && i.gs.is_finite() {
                s.gsArm = 1.;
            }
        }
        if s.gsArm != 0. && s.lat == APR && glide_capture(i.gs) {
            s.vert = KGS;
            s.gsArm = 0.;
            s.altArm = 0.;
        }
        if s.altArm != 0.
            && s.vert == KVS
            && s.hold == 0.
            && captures(i.vs, i.selected - i.altitude, 30_f64.max(i.vs.abs() * 0.15))
        {
            s.vert = KALT;
            s.altRef = i.selected;
            s.altArm = 0.;
        }
    }
    let distance = (i.altitude - i.selected).abs();
    let side = sign(i.altitude - i.selected);
    let zone = if distance <= 200. {
        1.
    } else if distance <= 1000. {
        2.
    } else {
        3.
    };
    if zone == 2. && s.zone != 2. {
        s.from = s.zone;
        s.tone = i.now + 1.5;
        s.toneKind = 3.;
    }
    if side != s.side && side != 0. && s.side != 0. && s.crossed == 0. {
        s.crossed = 1.;
        s.flashUntil = i.now + 2.;
    }
    if side != 0. {
        s.side = side;
    }
    s.zone = zone;
    s.pt = 0.;
    if s.ap != 0. && i.trimFail == 0. {
        let vs = match s.vert {
            KALT => super::flight::altitude_command(s.altRef - i.altitude, true, s.hold),
            KGS => super::flight::glide_command(i.ias * (1. + i.altitude * 0.00002), i.gsErr),
            _ => s.vsRef,
        };
        let delta = vs - i.vs;
        if delta.abs() > 80. {
            s.pt = sign(delta);
            s.trim = (s.trim + s.pt * 0.02 * i.dt).clamp(-1., 1.);
        }
    }
    Some(())
}
