//! Shared training dynamics, maneuver geometry, and recorder interpolation.
use super::*;
const RAD: f64 = PI / 180.;
fn wrap(a: f64) -> f64 {
    ((a % 360.) + 360.) % 360.
}
fn aoa(v: f64) -> f64 {
    0.5 + 250. / v.max(30.)
}
fn pitch_for(ias: f64, alt: f64, vs: f64) -> f64 {
    let tas = ias * (1. + alt * 0.00002);
    aoa(ias) + vs.atan2(tas * 101.27) / RAD
}
record!(Flight {
    t,
    roll,
    slip,
    hdg,
    pitch,
    vs,
    alt,
    iasDot,
    ias,
    x,
    y,
    xtk,
    hdgTurn,
    gsErr,
    pathErr,
    pathVs
});
record!(Command {
    dt,
    onGround,
    crs,
    power,
    bank,
    vertical,
    pitch,
    maxBank,
    rollRate,
    tauVs,
    tauIas,
    vMin,
    v0,
    vp,
    fpmPerKt
});
pub(super) fn fly(mut data: &mut [f64]) -> Option<()> {
    let s = Flight::take(&mut data)?;
    let c = Command::take(&mut data)?;
    let dt = c.dt;
    s.t += dt;
    if c.onGround != 0. {
        s.roll = 0.;
        s.vs = 0.;
        s.iasDot = 0.;
        return Some(());
    }
    let tas = |s: &Flight| s.ias * (1. + s.alt * 0.00002);

    let rr = c.rollRate * dt;
    let old = s.roll;
    s.roll += (c.bank.clamp(-c.maxBank, c.maxBank) - s.roll).clamp(-rr, rr);
    s.slip = ((old - s.roll) / dt * 0.04).clamp(-1., 1.);
    let heading = wrap(s.hdg + 1091. * (s.roll * RAD).tan() / tas(s).max(40.) * dt);
    let turn = wrap(heading - s.hdg);
    s.hdgTurn -= if turn > 180. { turn - 360. } else { turn };
    if !(180.0..=340.0).contains(&s.hdgTurn.abs()) {
        s.hdgTurn = f64::NAN;
    }
    s.hdg = heading;
    let mut target = if c.vertical.is_finite() {
        c.vertical
    } else if c.pitch.is_finite() {
        tas(s) * 101.27 * ((c.pitch - aoa(s.ias)).clamp(-30., 30.) * RAD).tan()
    } else {
        s.vs
    };
    let trim = c.v0 + c.vp * c.power;
    if s.ias <= c.vMin {
        target = target.min((trim - c.vMin) * c.fpmPerKt);
    }
    s.vs += ((target.clamp(-4000., 3000.) - s.vs) / c.tauVs).clamp(-600., 600.) * dt;
    s.alt += s.vs / 60. * dt;
    s.iasDot = (trim - s.vs / c.fpmPerKt - s.ias) / c.tauIas;
    s.ias = (c.vMin - 3.).max(s.ias + s.iasDot * dt);
    s.pitch = pitch_for(s.ias, s.alt, s.vs);
    let g = tas(s) / 3600.;
    s.x += g * (s.hdg * RAD).sin() * dt;
    s.y += g * (s.hdg * RAD).cos() * dt;
    s.xtk += g * ((s.hdg - c.crs) * RAD).sin() * dt;
    s.gsErr += (s.vs + tas(s) * 5.31) / 60. * dt;
    s.pathErr += (s.vs - s.pathVs) / 60. * dt;
    Some(())
}

// Denker §16.17.2, constant airspeed and north wind. Both ground tracks
// share tangent straight legs. Coordinates are in thousands of feet.
record!(Pattern {
    wind,
    airspeed,
    pylon,
    seconds,
    first,
    middle,
    second,
    exit,
    duration,
    phase,
    x,
    z,
    altitudeFt,
    groundspeedKt,
    yaw,
    roll,
    pylonX
});
pub(super) fn pattern(mut data: &mut [f64]) -> Option<()> {
    let s = Pattern::take(&mut data)?;
    let e = s.wind / s.airspeed;
    let tas = s.airspeed * 1.68781 / 1000.;
    let (sin, cos) = (PI / 4.).sin_cos();
    let latus = s.pylon * (cos + e);
    let join = latus / (1. + e * cos);
    let half = join * sin / (tas * (cos + e));
    let root = (1. - e * e).sqrt();
    let entry = (root * sin).atan2(e + cos);
    let start = entry - e * entry.sin();
    let rate = tas * root.powi(3) / latus;
    let turn = (2. * PI - 2. * start) / rate;
    s.first = half;
    s.middle = half + turn;
    s.second = s.middle + 2. * half;
    s.exit = s.second + turn;
    s.duration = s.exit + half;
    let t = s.seconds.clamp(0., s.duration);
    let starts = [0., half, s.middle, s.second, s.exit];
    let phase = starts.iter().rposition(|v| t >= *v)?;
    s.phase = phase as f64;
    let elapsed = t - starts[phase];
    let side = if phase == 3 { -1. } else { 1. };
    let turning = phase == 1 || phase == 3;
    let (hx, hz, radius) = if turning {
        let mean = start + elapsed * rate;
        let mut a = mean;
        for _ in 0..4 {
            a -= (a - e * a.sin() - mean) / (1. - e * a.cos());
        }
        let theta = (root * a.sin()).atan2(a.cos() - e);
        let radius = latus / (1. + e * theta.cos());
        s.x = side * (-s.pylon + radius * theta.cos());
        s.z = radius * theta.sin();
        (-side * theta.sin(), theta.cos(), radius)
    } else {
        let f = elapsed / half - flag(phase != 0);
        let sign = if phase == 2 { 1. } else { -1. };
        s.x = sign * (s.pylon - join * cos) * f;
        s.z = join * sin * f;
        (sign * sin, cos, join)
    };
    s.altitudeFt = 0.0885 * s.airspeed * (s.airspeed + s.wind * hz);
    s.groundspeedKt = (s.airspeed * hx).hypot(s.airspeed * hz + s.wind);
    s.yaw = (-hx).atan2(-hz);
    s.roll = if turning {
        -side * (s.altitudeFt / 1000.).atan2(radius)
    } else {
        0.
    };
    s.pylonX = if turning { -side * s.pylon } else { f64::NAN };
    Some(())
}

// Recorder samples are authoritative. The caller supplies adjacent rows and
// timed gear/slat commands. Heading interpolation takes the short arc.
record!(Replay {
    t,
    fraction,
    start,
    floor,
    cloud,
    gearDuration,
    slatDuration,
    gearWords,
    data,
    iasFloor,
    aoaPegged,
    gearTravel,
    slats,
    path,
    inCloud
});
fn travel(commands: &[f64], seconds: f64, t: f64) -> Option<f64> {
    let mut rows = commands.chunks_exact(2);
    let first = rows.next()?;
    let (mut from, mut target) = (first[0], first[1]);
    let mut position = target;
    let toward = |p: f64, end: f64, d: f64| {
        if end > p {
            end.min(p + d)
        } else {
            end.max(p - d)
        }
    };
    for row in rows {
        if row[0] > t {
            break;
        }
        position = toward(position, target, (row[0] - from) / seconds);
        from = row[0];
        target = row[1];
    }
    Some(toward(position, target, (t - from).max(0.) / seconds))
}
pub(super) fn replay(mut data: &mut [f64]) -> Option<()> {
    let s = Replay::take(&mut data)?;
    let (pairs, commands) = data.split_at_mut_checked(24)?;
    let (gear, slats) = commands.split_at_checked(s.gearWords as usize)?;
    for (j, row) in pairs.chunks_exact_mut(2).enumerate() {
        let d = row[1] - row[0];
        row[0] = if j == 3 {
            (row[0] + (((d % 360. + 540.) % 360.) - 180.) * s.fraction + 360.) % 360.
        } else {
            row[0] + d * s.fraction
        };
    }
    let (ias, alt, vs) = (pairs[0], pairs[2], pairs[4]);
    s.data = flag(s.t >= s.start);
    s.iasFloor = flag(ias <= s.floor + 0.05);
    s.aoaPegged = flag(pairs[12] >= 29.5);
    s.gearTravel = travel(gear, s.gearDuration, s.t)?;
    s.slats = travel(slats, s.slatDuration, s.t)?;
    let tas = ias * (1852. / 3600.) / (1. - 6.8756e-6 * alt).powf(4.2559).sqrt();
    s.path = (vs / 60. * 0.3048).atan2(tas) * 180. / PI;
    s.inCloud = flag(alt > s.cloud);
    Some(())
}

record!(Guidance {
    kap,
    lateral,
    vertical,
    maxBank,
    pitMin,
    pitMax,
    gaPitch,
    overspeed,
    vmo,
    ias,
    alt,
    hdg,
    hdgTurn,
    hdgBug,
    crs,
    xtk,
    scale,
    selAlt,
    power,
    gsErr,
    pathVs,
    pathErr,
    refRoll,
    refPitch,
    refAlt,
    refVs,
    refIas,
    hold,
    v0,
    vp,
    fpmPerKt,
    bank,
    vs,
    pitch
});
pub(super) fn glide_command(tas: f64, err: f64) -> f64 {
    -tas * 5.31 - (err * 6.).clamp(-600., 600.)
}
pub(super) fn altitude_command(delta: f64, kap: bool, hold: f64) -> f64 {
    let limit = if kap { 1000. } else { 1500. };
    if kap && hold != 0. {
        hold * 500.
    } else {
        (delta * 5.).clamp(-limit, limit)
    }
}
pub(super) fn signed(degrees: f64) -> f64 {
    let a = wrap(degrees);
    if a > 180. {
        a - 360.
    } else {
        a
    }
}

// The cockpit owns the active and armed mode selections. Both directors
// generate commands here from the same attitude and navigation inputs.
pub(super) fn guidance(mut data: &mut [f64]) -> Option<()> {
    let g = Guidance::take(&mut data)?;
    let kap = g.kap != 0.;
    let tas = g.ias * (1. + g.alt * 0.00002);
    let standard = (3. * tas / 1091.).atan() / RAD;
    // 182TPHAUS-S3-01 p. S3-35 gives 18 degrees for the KAP 140.
    let max = if kap {
        standard.min(18.)
    } else {
        standard.max(12.).min(g.maxBank)
    };
    if !max.is_finite() || max < 0. {
        return None;
    }
    let turn = |angle: f64| (angle * 2.).clamp(-max, max);
    g.bank = match g.lateral as i32 {
        0 => g.refRoll,
        1 => {
            // GFC 700 CRG 6-18. Respect the direction of long bug turns.
            let long = !kap
                && g.hdgTurn.is_finite()
                && signed(wrap(g.hdg + g.hdgTurn) - g.hdgBug).abs() < 1.;
            turn(if long {
                g.hdgTurn
            } else {
                signed(g.hdgBug - g.hdg)
            })
        }
        2 | 3 => {
            let correction = (g.xtk * (60. / g.scale)).clamp(-40., 40.);
            let course = if g.lateral == 3. {
                g.crs + 180. + correction
            } else {
                g.crs - correction
            };
            turn(signed(wrap(course) - g.hdg))
        }
        _ => 0.,
    };
    let speed = |target: f64| (g.v0 + g.vp * g.power - target) * g.fpmPerKt;
    g.pitch = f64::NAN;
    g.vs = match g.vertical as i32 {
        0 => {
            g.pitch = g.refPitch;
            f64::NAN
        }
        1 => g.refVs,
        2 => {
            let rate = speed(g.refIas) + (g.ias - g.refIas) * 40.;
            if g.selAlt > g.alt {
                rate.max(0.)
            } else {
                rate.min(0.)
            }
        }
        3 => altitude_command(g.refAlt - g.alt, kap, g.hold),
        4 => glide_command(tas, g.gsErr),
        5 => g.pathVs - (g.pathErr * 4.).clamp(-500., 500.),
        _ => {
            g.pitch = g.gaPitch;
            f64::NAN
        }
    };
    if g.overspeed != 0. {
        let floor = speed(g.vmo) + (g.ias - g.vmo) * 60.;
        if g.vs.is_nan() {
            let aoa = 0.5 + 250. / g.ias.max(30.);
            g.vs = tas * 101.27 * ((g.pitch - aoa).clamp(-30., 30.) * RAD).tan();
        }
        g.vs = g.vs.max(floor);
        g.pitch = f64::NAN;
    }
    if g.pitch.is_finite() {
        g.pitch = g.pitch.max(g.pitMin).min(g.pitMax);
    }
    Some(())
}

// The surface response is applied after the director has seen this flight
// sample. The AP command itself was computed at the beginning of the step.
record!(Surfaces { pitch, roll, yaw });
record!(ServoState {
    trim,
    trimPrev,
    trimRate,
    stallDemo,
    horn,
    vs
});
record!(ServoInput {
    dt,
    diamond,
    skylane,
    ground,
    autotrim,
    stall,
    warn,
    ias,
    alt,
    roll,
    pitch,
    bank,
    targetPitch,
    targetVs
});
fn smooth(controls: &mut Surfaces, target: &Surfaces, fraction: f64) {
    let k = unit(fraction);
    controls.pitch += (target.pitch - controls.pitch) * k;
    controls.roll += (target.roll - controls.roll) * k;
    controls.yaw += (target.yaw - controls.yaw) * k;
}
fn trim_rate(trim: f64, previous: &mut f64, dt: f64) -> f64 {
    let rate = (trim - *previous) / dt.max(0.001);
    *previous = trim;
    rate
}
pub(super) fn servos(mut data: &mut [f64]) -> Option<()> {
    let surfaces = Surfaces::take(&mut data)?;
    let s = ServoState::take(&mut data)?;
    let input = ServoInput::take(&mut data)?;
    let target = Surfaces::take(&mut data)?;
    let dt = input.dt;
    let diamond = input.diamond != 0.;
    if !diamond {
        // Pneumatic horn on the 172 (POH 7-67), powered vane on the 182
        // (POH 7-65, 4-42). Retain the teaching model's break below Vs.
        s.horn = flag(input.ground == 0. && input.warn != 0. && input.ias <= input.stall + 7.);
        if input.ground == 0. && input.ias < input.stall - 0.5 {
            s.stallDemo = 0.;
            s.vs = s.vs.min(-900.);
        }
        if input.autotrim != 0. {
            let want = ((input.pitch - 2.8) / 5.).clamp(-1., 1.);
            s.trim += (want - s.trim).clamp(-0.05 * dt, 0.05 * dt);
        }
    }
    if input.bank.is_finite() {
        let roll = ((input.bank - input.roll) / 10.).clamp(-1., 1.);
        let pitch = if input.targetPitch.is_finite() {
            input.targetPitch
        } else {
            let vs = if input.targetVs.is_finite() {
                input.targetVs
            } else {
                s.vs
            };
            pitch_for(input.ias, input.alt, vs)
        };
        if diamond {
            // DA40 CRG 6-21. Autotrim relieves the pitch servo in flight.
            target.pitch = ((pitch - input.pitch) / 3.).clamp(-1., 1.) * 0.5
                + ((pitch - (1.5 + s.trim * 4.)) / 8.).clamp(-0.3, 0.3);
            target.roll = roll * 0.55 + input.roll / 120.;
            target.yaw = 0.;
            if input.ground == 0. && input.autotrim != 0. {
                let want = ((pitch - 1.5) / 4.).clamp(-1., 1.);
                s.trim += (want - s.trim).clamp(-0.06 * dt, 0.06 * dt);
            }
        } else {
            target.roll = roll * 0.6;
            target.pitch = ((pitch - input.pitch) / 4.).clamp(-1., 1.) * 0.5;
        }
    } else if !diamond && s.stallDemo != 0. && input.ground == 0. {
        let speed = if input.skylane != 0. { 62. } else { 60. };
        target.pitch = ((speed - input.ias) / -25.).clamp(-0.2, 0.9);
    }
    if diamond {
        s.trimRate = trim_rate(s.trim, &mut s.trimPrev, dt);
    }
    smooth(surfaces, target, dt * if diamond { 5. } else { 6. });
    Some(())
}

// M20C positive control. The vacuum servos act on the pilot's wheel
// command before flight integration. The displayed controls lag that command.
record!(PcState {
    pcRoll,
    pcYaw,
    trimPrev,
    trimRate
});
record!(PcCommand { power, bank, pitch });
record!(PcInput {
    dt,
    active,
    rollTrim,
    roll,
    slip,
    trim,
    onGround,
    flapAng,
    gearFrac,
    running
});
pub(super) fn pc(mut data: &mut [f64]) -> Option<()> {
    let s = PcState::take(&mut data)?;
    let surfaces = Surfaces::take(&mut data)?;
    let c = PcCommand::take(&mut data)?;
    let i = PcInput::take(&mut data)?;
    let target = Surfaces::take(&mut data)?;
    let (roll, yaw) = if i.active != 0. {
        (
            ((i.rollTrim * 8. - i.roll) / 18.).clamp(-0.35, 0.35),
            (-i.slip * 0.4).clamp(-0.2, 0.2),
        )
    } else {
        (0., 0.)
    };
    let k = unit(i.dt * 3.);
    s.pcRoll += (roll - s.pcRoll) * k;
    s.pcYaw += (yaw - s.pcYaw) * k;
    target.roll = (target.roll + s.pcRoll).clamp(-1., 1.);
    target.yaw = (target.yaw + s.pcYaw).clamp(-1., 1.);
    c.bank = target.roll * 30.;
    c.pitch = 1.5 + i.trim * 4. + target.pitch * 10.;
    // Flaps make the airplane nose heavy (OM p. 23).
    if i.onGround == 0. && i.flapAng > 5. {
        c.pitch -= i.flapAng * 0.06;
    }
    let drag = if i.gearFrac < 1. { 0.12 } else { 0. };
    c.power = if i.running != 0. {
        unit(c.power * 1.05 - drag - i.flapAng * 0.004)
    } else {
        0.
    };
    smooth(surfaces, target, i.dt * 5.);
    s.trimRate = trim_rate(i.trim, &mut s.trimPrev, i.dt);
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn director_respects_turn_direction_and_held_altitude_switch() {
        let mut data = [0.; std::mem::size_of::<Guidance>() / 8];
        let g = Guidance::take(&mut &mut data[..]).unwrap();
        g.ias = 120.;
        g.hdg = 10.;
        g.hdgBug = 280.;
        g.hdgTurn = 270.;
        g.maxBank = 22.;
        g.lateral = 1.;
        g.vertical = 3.;
        g.refAlt = 1000.;
        guidance(&mut data).unwrap();
        let g = Guidance::take(&mut &mut data[..]).unwrap();
        assert!(g.bank > 0.);
        assert_eq!(g.vs, 1500.);
        g.kap = 1.;
        g.hold = -1.;
        guidance(&mut data).unwrap();
        let g = Guidance::take(&mut &mut data[..]).unwrap();
        assert!(g.bank < 0.);
        assert_eq!(g.vs, -500.);
    }
}
