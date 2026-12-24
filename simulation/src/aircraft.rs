//! Aircraft teaching models. These deliberately retain the distinct response
//! curves of the panel studies, separate from the detailed engine test stands.
use super::{flag, unit};

fn lag(x: f64, target: f64, k: f64) -> f64 {
    x + (target - x) * unit(k)
}
fn travel(x: f64, target: f64, limit: f64) -> f64 {
    x + (target - x).signum() * (target - x).abs().min(limit)
}
fn timer(x: f64, active: bool, dt: f64) -> f64 {
    if active {
        x + dt
    } else {
        0.
    }
}

record!(Battery {
    socMain,
    socStby,
    mainAh,
    stbyAh,
    mBatt,
    sBatt,
    minutes
});
pub(super) fn battery(mut data: &mut [f64]) -> Option<()> {
    let b = Battery::take(&mut data)?;
    let charge = |soc: f64, amps: f64, ah: f64| {
        unit(soc + amps / 60. * b.minutes / ah * if amps > 0. { 0.85 } else { 1. })
    };
    b.socMain = charge(b.socMain, b.mBatt, b.mainAh);
    b.socStby = charge(b.socStby, b.sBatt, b.stbyAh);
    Some(())
}

record!(Cessna {
    wet,
    crankT,
    crankTotal,
    hot,
    primeRun,
    restartT,
    starve,
    rpm,
    oilP,
    oilT,
    cht,
    egt,
    ff,
    hobbs,
    engHrs,
    vac,
    gyro,
    drift,
    burnL,
    burnR,
    flapAng,
    testHeld,
    coPpm
});
record!(Skylane {
    map,
    blade,
    unport,
    galUsed
});
record!(CessnaTimers { lowL, lowR, stby });
record!(CessnaOutput {
    running,
    flooded,
    power,
    rpm,
    moving,
    burnL,
    burnR
});
record!(CessnaInput {
    dt,
    skylane,
    ground,
    alt,
    ias,
    oat,
    throttle,
    mix,
    prop,
    cowl,
    filter,
    governor,
    oil,
    edp,
    start,
    magL,
    magR,
    starterPwr,
    fuelOk,
    fuelPumpOn,
    unportRisk,
    warnPwr,
    engineData,
    vacFail,
    qL,
    qR,
    left,
    right,
    sBatt,
    flapCmd,
    flapsPwr,
    jammed,
    flapRate,
    test,
    coLeak,
    heat,
    air,
    vents
});

fn mix_power(l: f64) -> f64 {
    if l < 0.5 {
        0.
    } else if l < 0.9 {
        (1. - 0.55 * (0.9_f64 - 1.12).powi(2)) * ((l - 0.5) / 0.4)
    } else {
        1. - 0.55 * (l - 1.12).powi(2)
    }
}
pub(super) fn cessna(mut data: &mut [f64]) -> Option<()> {
    let s = Cessna::take(&mut data)?;
    let k = Skylane::take(&mut data)?;
    let t = CessnaTimers::take(&mut data)?;
    let o = CessnaOutput::take(&mut data)?;
    let i = CessnaInput::take(&mut data)?;
    let dt = i.dt;
    let big = i.skylane != 0.;
    let pick = |skyhawk: f64, skylane: f64| if big { skylane } else { skyhawk };
    let ground = i.ground != 0.;
    let ias = if ground { 0. } else { i.ias };
    let mags = i.magL + i.magR;
    let crank = i.start != 0. && i.starterPwr != 0. && o.running == 0.;
    let prime = i.fuelPumpOn != 0. && i.fuelOk != 0. && o.running == 0.;
    let fuel = i.fuelOk != 0. && (i.edp == 0. || i.fuelPumpOn != 0.);
    let pressure = fuel && (!big || k.unport < 30.);
    let l = i.mix * 1.22 * (1. + i.alt.max(0.) / 25000.);
    // Prime, flooded starts, hot and windmilling restarts. The C182T also
    // tracks sustained unporting during slips (C182T POH 4-13, 4-27, 3-7, 2-14, 7-39, 7-44. C172S POH 4-12, 7-43, 3-7).
    if o.running == 0. {
        if prime && i.mix > 0.5 {
            s.wet += dt * pick(0.32, 0.3) * i.mix;
        }
        if crank {
            s.crankT += dt;
            s.crankTotal += dt;
            if i.fuelOk != 0. && i.mix > 0.3 && i.edp == 0. {
                s.wet += dt * pick(0.12, 0.1) * i.mix;
            }
            if i.mix < 0.08 {
                s.wet -= dt
                    * (0.03
                        + if i.throttle > pick(0.3, 0.4) {
                            0.55 * i.throttle
                        } else {
                            0.
                        });
            }
        } else {
            s.crankT = 0.;
            s.crankTotal = (s.crankTotal - dt * 0.5).max(0.);
        }
        s.wet = (s.wet - dt * 0.004).max(0.);
        o.flooded = flag(s.wet > 1.9);
        if crank
            && s.crankT > pick(0.9, 1.)
            && mags > 0.
            && s.wet < 1.9
            && (s.wet > 0.3 || (s.hot > 0.6 && i.fuelOk != 0.))
        {
            s.wet = 0.15;
            s.primeRun = 0.;
            if big {
                s.crankTotal = 0.;
            }
            o.running = 1.;
        }
        s.restartT = timer(
            s.restartT,
            !ground && ias > pick(55., 60.) && mags > 0. && pressure && l > 0.6 && i.start == 0.,
            dt,
        );
        if s.restartT > 2.5 {
            s.restartT = 0.;
            o.running = 1.;
        }
    } else {
        s.crankT = 0.;
        s.primeRun = timer(s.primeRun, l < 0.5, dt);
        s.starve = timer(s.starve, !pressure, dt);
        if mags == 0. || s.primeRun > 2.5 || s.starve > if i.edp != 0. { 2. } else { 3.5 } {
            s.starve = 0.;
            s.primeRun = 0.;
            o.running = 0.;
        }
    }
    if big {
        k.unport = timer(k.unport, i.unportRisk != 0., dt);
    }
    let run = o.running != 0.;
    let mag = if mags == 2. {
        1.
    } else if mags == 1. {
        pick(0.88, 0.93)
    } else {
        0.
    };
    let air172 = i.throttle.powf(0.85).max(0.025) * (1. - i.alt.max(0.) / 30000.).max(0.55);
    let p172 = (air172
        * mix_power(l)
        * mag
        * if i.filter != 0. {
            1. - 0.1 * i.throttle
        } else {
            1.
        })
    .min(1.);
    let manifold = |rpm: f64| {
        let pa = 29.92 * (1. - 6.8756e-6 * i.alt.max(-1000.)).powf(5.2559);
        if !run || rpm < 200. {
            return pa;
        }
        let mut m = pa * (0.33 + 0.67 * i.throttle.powf(0.85)) - 0.5 * (rpm / 2400.);
        if i.filter != 0. {
            m -= 0.1 * (m - 7.6).max(0.) * i.throttle;
        }
        m.min(pa).max(8.)
    };
    let power = |map: f64, rpm: f64| {
        (0.046 * (map - 7.6) * (rpm.max(0.) / 2400.).powf(0.84) * mix_power(l) * mag).max(0.)
    };
    let governs = i.governor == 0. && s.oilP > 10.;
    let gov = 1500. + 900. * unit(i.prop);
    let fine = if big && run {
        300. + 2150. * power(manifold(2400.), 2400.).powf(0.8) + 9. * ias.max(0.)
    } else {
        0.
    };
    let target = if !run {
        if crank {
            260.
        } else {
            (ias - 45.).max(0.) * pick(11., 12.)
        }
    } else if big {
        fine.min(if governs { gov } else { 2760. })
    } else {
        2350. * p172.max(0.).cbrt() + 3.76 * ias.max(0.)
    };
    s.rpm = lag(s.rpm, target, dt * if target > s.rpm { 1.6 } else { 1. });
    if s.rpm < 3. {
        s.rpm = 0.;
    }
    if big {
        k.map = lag(k.map, manifold(s.rpm), dt * 3.);
    }
    let p = if !run {
        0.
    } else if big {
        power(k.map, s.rpm)
    } else {
        p172
    };
    o.power = p;
    if big {
        let blade =
            (14.9 + 0.22 * (ias * (1. + i.alt * 0.00002) / (s.rpm / 1000.).max(0.5)) + 4. * p)
                .min(31.7);
        k.blade = lag(
            k.blade,
            if governs && run {
                lag(14.9, blade, (fine - gov) / 150.)
            } else {
                14.9
            },
            dt * 2.,
        );
    }
    let air = pick(air172, k.map / 29.92 * (s.rpm / 2400.));
    s.ff = if run && fuel {
        0.6 + pick(11.5 * air, 17. * (k.map / 29.92) * (s.rpm / 2400.)) * l
    } else if prime && i.mix > 0.5 {
        pick(4.6, 6.5) * i.mix
    } else {
        0.
    };
    let oil = if run && i.oil == 0. {
        (pick(28., 30.)
            + pick(50., 48.) * (s.rpm / pick(2300., 2400.)).min(1.)
            + if s.oilT < 120. { pick(18., 22.) } else { 0. })
        .clamp(0., 112.)
    } else {
        0.
    };
    s.oilP = lag(s.oilP, oil, dt / if run && s.oilP < oil { 9. } else { 2.5 });
    let oat = i.oat * 1.8 + 32.;
    let cowl = pick(0., 1. - i.cowl);
    let speed = pick(
        0.,
        if ground {
            -25.
        } else {
            ((ias - 90.) * 0.45).clamp(-18., 25.)
        },
    );
    let temp = |x: f64, target: f64, on: f64, off: f64| {
        if run {
            lag(x, target, dt / on)
        } else {
            lag(x, oat, dt / off)
        }
    };
    s.oilT = temp(
        s.oilT,
        pick(118., 125.) + 72. * p + i.oat * 0.7 + cowl * 8. - speed * 0.2 + 90. * i.oil,
        80.,
        1800.,
    );
    s.cht = temp(
        s.cht,
        pick(230., 240.) + pick(190., 200.) * p * (1.15 - 0.5 * (l - 1.05).abs()) + cowl * 48.
            - speed,
        35.,
        1200.,
    );
    s.egt = temp(
        s.egt,
        pick(1200., 1180.) + pick(200., 260.) * air
            - if l > 1. { 1500. } else { 2500. } * (l - 1.).powi(2),
        3.,
        3.,
    );
    s.hot = unit((s.cht - 120.) / 220.);
    if s.oilP > 20. && i.warnPwr != 0. {
        s.hobbs += dt / 3600.;
    }
    if run && i.engineData != 0. {
        s.engHrs += dt / 3600.;
    }
    o.rpm = (s.rpm / 50.).round() * 50.;
    s.vac = if i.vacFail != 0. {
        0.
    } else {
        (5. * unit((s.rpm - 300.) / 450.) * 10.).round() / 10.
    };
    s.gyro = if s.vac >= 4. {
        lag(s.gyro, 1., dt / 20.)
    } else {
        (s.gyro - s.gyro * dt / 200.).max(0.)
    };
    s.drift = if s.gyro > 0.7 {
        lag(s.drift, 0., dt / 10.)
    } else {
        s.drift + dt * (1. - s.gyro) * 0.8
    };
    if run && s.ff > 0. {
        let gal = s.ff / 3600. * dt;
        let left = i.qL > 0.02;
        let right = i.qR > 0.02;
        if i.left != 0. {
            s.burnL += gal;
        } else if i.right != 0. {
            s.burnR += gal;
        } else if left && right {
            s.burnL += gal / 2.;
            s.burnR += gal / 2.;
        } else if left {
            s.burnL += gal;
        } else {
            s.burnR += gal;
        }
        if big {
            k.galUsed += gal;
        }
        if s.burnL + s.burnR > 0.05 {
            o.burnL = s.burnL;
            o.burnR = s.burnR;
            s.burnL = 0.;
            s.burnR = 0.;
        }
    }
    t.lowL = timer(t.lowL, i.qL < pick(5., 8.), dt);
    t.lowR = timer(t.lowR, i.qR < pick(5., 8.), dt);
    t.stby = timer(t.stby, i.sBatt < -0.5, dt);
    o.moving = flag(i.flapsPwr != 0. && (s.flapAng - i.flapCmd).abs() > 0.05);
    if o.moving != 0. && i.jammed == 0. {
        s.flapAng = travel(s.flapAng, i.flapCmd, i.flapRate * dt);
    }
    s.testHeld = timer(s.testHeld, i.test != 0., dt);
    let co = if i.coLeak != 0. && run {
        (170. * i.heat - 60. * i.air - 25. * i.vents).max(0.)
    } else {
        0.
    };
    s.coPpm = lag(s.coPpm, co, dt / 15.);
    Some(())
}

record!(Cirrus {
    startTimer,
    crankT,
    starve,
    rpm,
    flapAng,
    capsPlaying,
    capsT
});
record!(CirrusStart { prime, startCharge });
record!(CirrusOutput {
    running,
    releaseKey
});
record!(CirrusInput {
    dt,
    start,
    off,
    single,
    starterPwr,
    available,
    priming,
    primeNeeded,
    chargeSeconds,
    mix,
    lever,
    turbo,
    govFail,
    govRpm,
    flapsPwr,
    target
});
record!(CirrusTimers {
    liftHeatGroundSec,
    icePhase,
    iceMaxRun,
    iceWsRun,
    above12k5Min,
    above12k5Written
});
record!(CirrusDoors { L, R, bag });
record!(CirrusWarning { t2560, t2580 });
record!(CirrusExtra {
    L,
    R,
    bag,
    groundHeat,
    ice,
    maxT,
    ws,
    eisPwr,
    stored,
    paFt,
    caution,
    required
});

pub(super) fn cirrus(mut data: &mut [f64]) -> Option<()> {
    let s = Cirrus::take(&mut data)?;
    let p = CirrusStart::take(&mut data)?;
    let o = CirrusOutput::take(&mut data)?;
    let t = CirrusTimers::take(&mut data)?;
    let doors = CirrusDoors::take(&mut data)?;
    let hi = CirrusWarning::take(&mut data)?;
    let i = CirrusInput::take(&mut data)?;
    let dt = i.dt;
    let turbo = i.turbo != 0.;
    let metering = i.mix > 0.05;
    // SR20 POH 4-11 steps 8-10: pump on and mixture out of CUTOFF, engine stopped.
    if !turbo && i.priming != 0. && metering && o.running == 0. {
        p.prime = (p.prime + dt).min(5.);
    }
    if i.start != 0. {
        s.startTimer -= dt;
        if i.starterPwr != 0. && o.running == 0. {
            s.crankT += dt;
            // The SR20 fires in CUTOFF, on residual fuel when warm or priming when cold (POH 4-10).
            let charged = if turbo {
                metering
            } else {
                p.prime >= i.primeNeeded
            };
            if s.crankT > 1.3 && i.available != 0. && charged {
                o.running = 1.;
                if !turbo {
                    p.prime = 0.;
                    p.startCharge = i.chargeSeconds;
                }
            }
        }
        if s.startTimer <= 0. {
            s.crankT = 0.;
            o.releaseKey = 1.;
        }
    }
    // The mixture must come up to RICH before the starting charge is gone (POH 4-11 steps 10-12).
    if !turbo && o.running != 0. {
        p.startCharge = if metering {
            0.
        } else {
            (p.startCharge - dt).max(0.)
        };
    }
    s.starve = timer(s.starve, o.running != 0. && i.available == 0., dt);
    if s.starve > 3. {
        s.starve = 0.;
        o.running = 0.;
    }
    if i.off != 0. || (!metering && (turbo || p.startCharge == 0.)) {
        o.running = 0.;
    }
    let l = i.lever;
    let target = if o.running != 0. {
        let rpm = if l < 0.14 {
            700. + l / 0.14 * 1750.
        } else if turbo && i.govFail != 0. {
            2450. + (l - 0.14) / 0.86 * 550.
        } else if turbo || l < 0.93 {
            i.govRpm
        } else {
            2500. + (l - 0.93) / 0.07 * 200.
        };
        rpm - 60. * i.single
    } else if i.start != 0. && o.releaseKey == 0. && i.starterPwr != 0. {
        260.
    } else {
        0.
    };
    s.rpm = lag(s.rpm, target, dt * if target > s.rpm { 2.2 } else { 1.1 });
    if s.rpm < 3. {
        s.rpm = 0.;
    }
    if i.flapsPwr != 0. && (turbo || (s.flapAng - i.target).abs() > 0.01) {
        s.flapAng = travel(s.flapAng, i.target, 4. * dt);
    }
    if s.capsPlaying != 0. {
        s.capsT = (s.capsT + dt).min(16.);
        if s.capsT >= 16. {
            s.capsPlaying = 0.;
        }
    }
    if turbo {
        let e = CirrusExtra::take(&mut data)?;
        doors.L = travel(doors.L, e.L, dt * 1.8);
        doors.R = travel(doors.R, e.R, dt * 1.8);
        doors.bag = travel(doors.bag, e.bag, dt * 1.8);
        t.liftHeatGroundSec = timer(t.liftHeatGroundSec, e.groundHeat != 0., dt);
        t.icePhase = timer(t.icePhase, e.ice != 0., dt) % 120.;
        t.iceMaxRun = timer(t.iceMaxRun, e.maxT > 0., dt);
        t.iceWsRun = timer(t.iceWsRun, e.ws > 0., dt);
        // EAU warning timers (AMM 77-10) and oxygen CAS clock (POH 3A-24).
        hi.t2560 = timer(hi.t2560, e.eisPwr != 0. && s.rpm > 2560., dt);
        hi.t2580 = timer(hi.t2580, e.eisPwr != 0. && s.rpm > 2580., dt);
        if e.stored != t.above12k5Written {
            t.above12k5Min = e.stored;
            t.above12k5Written = e.stored;
        }
        let was = t.above12k5Min;
        let min = timer(was, e.paFt > e.caution, dt / 60.);
        t.above12k5Min = min;
        if min.floor() != was.floor() || (was <= e.required && min > e.required) || min == 0. {
            t.above12k5Written = min;
        }
    }
    Some(())
}

// DA40 AFM 4A, 3.2.4 and M20C OM pp. 15–16, 21. The electric and
// mechanical pumps have different pressure ranges and priming behavior.
record!(Piston {
    startTimer,
    crankT,
    prime,
    fireT,
    starve,
    rpm,
    map,
    fuelP,
    ff,
    oilT,
    oilP,
    oilLoss,
    cht,
    egt
});
record!(PistonResult {
    running,
    released,
    power,
    delivering
});
record!(PistonInput {
    dt,
    diamond,
    air,
    ias,
    alt,
    oat,
    throttle,
    mix,
    starter,
    available,
    pumping,
    fed,
    ignition,
    induction,
    single,
    mechPump,
    fuelHi,
    governor,
    govRpm,
    oilLeak,
    alternate
});
record!(Mooney {
    carbIce,
    vac,
    gearFrac,
    flapAng,
    pumpAnim
});
record!(MooneyInput {
    ice,
    heat,
    cooler,
    vacPump,
    regulator,
    vacReg,
    gearUp,
    flapUp,
    flapLeak,
    flapMax
});
pub(super) fn lycoming(mut data: &mut [f64]) -> Option<()> {
    let s = Piston::take(&mut data)?;
    let o = PistonResult::take(&mut data)?;
    let m = Mooney::take(&mut data)?;
    let i = PistonInput::take(&mut data)?;
    let b = MooneyInput::take(&mut data)?;
    let dt = i.dt;
    let diamond = i.diamond != 0.;
    let pick = |da: f64, mo: f64| if diamond { da } else { mo };
    let air = i.air != 0.;
    let crank = i.starter != 0. && o.running == 0.;
    s.crankT = timer(s.crankT, i.starter != 0., dt);
    let available = i.available != 0.;
    let pump = i.pumping != 0.;
    let ign = i.ignition != 0.;
    let minimum = pick(8., 0.5);
    if o.running == 0. {
        let wind = s.rpm > 100. && !crank;
        if diamond && pump && i.mix > 0.5 && !wind {
            s.prime = (s.prime + dt).min(12.);
        } else {
            let dry = if wind {
                pick(1., 0.5)
            } else if crank && i.mix <= 0.05 && i.throttle > pick(0.35, 0.4) {
                pick(1.5, 0.6)
            } else {
                pick(0.03, 0.02)
            };
            s.prime = (s.prime - dt * dry).max(0.);
        }
        let ready = i.fed != 0.
            && ign
            && i.induction != 0.
            && (diamond || m.carbIce < 1.)
            && s.prime <= pick(7., 4.5);
        let relight = air && !crank && s.rpm > 500. && i.mix > 0.3 && s.fuelP >= minimum;
        let fires = if s.prime >= 1. {
            s.crankT > pick(1., 1.2)
        } else {
            i.mix > 0.3 && s.crankT > pick(3.5, 5.)
        };
        if ready && (relight || (crank && fires)) {
            s.prime = 0.;
            s.fireT = if relight { -1. } else { 0. };
            if !relight {
                if diamond {
                    s.startTimer = 0.;
                    o.released = 1.;
                } else {
                    s.startTimer = s.startTimer.min(1.);
                }
            }
            o.running = 1.;
        }
    }
    let mut mech = if i.mechPump != 0. {
        0.
    } else if s.rpm > 500. {
        pick(16., 2.6) + pick(12., 0.9) * unit((s.rpm - 600.) / 2100.)
    } else if s.rpm > 100. {
        pick(4., 1.)
    } else {
        0.
    };
    if i.fuelHi != 0. && mech > 0. {
        mech += 14.;
    }
    let elec = if pump { pick(26., 3.4) } else { 0. };
    let pressure = if available {
        mech.max(elec)
            + if diamond && mech > 0. && elec > 0. {
                2.
            } else {
                0.
            }
    } else {
        0.
    };
    s.fuelP = lag(s.fuelP, pressure, dt * 3.);
    if o.running != 0. {
        if s.fireT >= 0. {
            s.fireT = if i.mix > 0.05 { -1. } else { s.fireT + dt };
        }
        let cutoff = i.mix <= 0.05 && (s.fireT < 0. || s.fireT > 3.);
        s.starve = timer(
            s.starve,
            !available || s.fuelP < minimum || i.induction == 0.,
            dt,
        );
        if !ign || cutoff || s.starve > 3. || (!diamond && m.carbIce >= 1.) {
            s.starve = 0.;
            s.fireT = -1.;
            o.running = 0.;
        }
    }
    let run = o.running != 0.;
    if !diamond {
        // M20C OM p. 22. The ice accumulation and melt times are illustrative.
        let melting = b.heat >= 0.9 || b.ice == 0.;
        m.carbIce = unit(
            m.carbIce
                + if melting {
                    -dt / 12.
                } else if run || s.rpm > 100. {
                    dt / 45.
                } else {
                    0.
                },
        );
    }
    let gov = i.governor == 0. && s.oilP >= pick(15., 20.);
    let fine = 650. + i.throttle * 2350. + if air { i.ias * 4. } else { 0. };
    let wind = if air && i.ias > pick(65., 60.) {
        pick(600., 550.) + (i.ias - pick(65., 60.)) * 12.
    } else {
        0.
    };
    let target = if run {
        let mut rpm = fine.min(if gov { i.govRpm } else { 2950. });
        if i.single != 0. && fine <= i.govRpm + 30. {
            rpm -= pick(90., 110.);
        }
        rpm - (0.25 - i.mix).max(0.) * 1600. - pick(0., m.carbIce * 900.)
    } else if crank {
        wind.max(pick(260., 250.))
    } else {
        wind
    };
    s.rpm = lag(s.rpm, target, dt * if target > s.rpm { 2. } else { 1.2 });
    if s.rpm < 3. {
        s.rpm = 0.;
    }
    let ambient = 29.92 - if air { i.alt / 1000. } else { pick(0.19, 0.4) };
    let map = if run {
        let throttle =
            10. + 19.5 * i.throttle.powf(0.85) - if air { i.alt / 1000. * 0.15 } else { 0. };
        ambient.min(throttle) - pick(i.alternate * 0.8, b.heat * 1.3) - pick(0., m.carbIce * 6.)
    } else {
        ambient
    };
    s.map = lag(s.map, map, dt * 3.);
    let (power, flow) = if !run {
        (0., 0.)
    } else if diamond {
        super::engine::diamond_performance(data, s.rpm, s.map, i.alt, i.oat, i.mix)?
    } else {
        let p = unit((s.map - 10.) / 18.5 * (s.rpm / 2700.));
        (p, (2. + 12.5 * p) * (0.75 + 0.35 * i.mix))
    };
    o.power = power;
    let deliver = i.fed != 0. && i.mix > 0.05 && (run || (pump && i.mix > 0.5));
    o.delivering = flag(deliver);
    s.ff = lag(
        s.ff,
        if !diamond {
            flow
        } else if !deliver {
            0.
        } else if run {
            flow
        } else {
            4.
        },
        dt * 2.,
    );
    let oat = i.oat * 1.8 + 32.;
    let ground = if !air && !diamond && run { 35. } else { 0. };
    let temp = pick(160., 165.)
        + pick(55., 50.) * power
        + (i.oat - 15.) * 0.8
        + ground * 0.5
        + pick(0., 35. * b.cooler);
    s.oilT = lag(s.oilT, if run { temp } else { oat }, dt / 40.);
    s.oilLoss = if i.oilLeak != 0. {
        (s.oilLoss + dt / 40.).min(1.)
    } else {
        0.
    };
    let oil = if run || s.rpm > 300. {
        (35. + 45. * unit((s.rpm - 600.) / 2100.) + ((180. - s.oilT) * 0.2).clamp(0., 15.))
            * (1. - s.oilLoss)
    } else {
        0.
    };
    s.oilP = lag(s.oilP, oil, dt * 2.);
    let cooling = if air && diamond {
        0.32 * (i.ias.clamp(40., 165.) - 120.)
    } else {
        0.
    };
    let cht = pick(210., 250.) + 190. * power + 40. * (1. - i.mix) + ground - cooling * power;
    s.cht = lag(s.cht, if run { cht } else { oat }, dt / 25.);
    let egt = 1150. + 260. * power + 220. * (-((i.mix - 0.55) / 0.2).powi(2)).exp();
    s.egt = lag(s.egt, if run { egt } else { oat }, dt / 4.);
    if !diamond {
        // M20C OM p. 10, vacuum pump and regulator. Gear and flap transit
        // continue while the engine is stopped.
        let vac = if b.vacPump != 0. || s.rpm < 400. {
            0.
        } else if s.rpm < 1000. {
            (s.rpm - 400.) / 600. * b.vacReg
        } else if b.regulator != 0. {
            6.3
        } else {
            b.vacReg + if s.rpm > 2600. { 0.1 } else { 0. }
        };
        m.vac = lag(m.vac, vac, dt * 1.5);
        m.gearFrac = unit(travel(m.gearFrac, b.gearUp, dt / 1.3));
        let rate = if b.flapUp != 0. {
            6.
        } else if b.flapLeak != 0. {
            1.5
        } else {
            0.
        };
        m.flapAng = (m.flapAng - rate * dt).clamp(0., b.flapMax);
        m.pumpAnim = (m.pumpAnim - dt * 2.2).max(0.);
    }
    Some(())
}

record!(Pending {
    qL,
    qR,
    ah,
    emergencyMinutes,
    seconds
});
record!(Totalizer { used, remaining });
record!(Resources {
    dt,
    amps,
    emergency,
    qL,
    qR,
    left,
    right,
    flow,
    count,
    usedAh,
    minutes,
    capacity,
    duration,
    flush
});
pub(super) fn resources(mut data: &mut [f64]) -> Option<()> {
    let p = Pending::take(&mut data)?;
    let t = Totalizer::take(&mut data)?;
    let i = Resources::take(&mut data)?;
    let mut empty = false;
    if i.flow > 0. && (i.left != 0. || i.right != 0.) {
        let (q, burn) = if i.left != 0. {
            (i.qL, &mut p.qL)
        } else {
            (i.qR, &mut p.qR)
        };
        let gal = (q - *burn).min(i.flow * i.dt / 3600.);
        *burn += gal;
        if i.count != 0. {
            t.used += gal;
            t.remaining = (t.remaining - gal).max(0.);
        }
        empty = *burn >= q;
    }
    p.ah += i.amps * i.dt / 3600.;
    if i.emergency != 0. {
        p.emergencyMinutes += i.dt / 60.;
    }
    if p.qL == 0. && p.qR == 0. && p.ah == 0. && p.emergencyMinutes == 0. {
        return Some(());
    }
    p.seconds += i.dt;
    let used = i.usedAh + p.ah;
    let limit = (p.ah > 0. && used >= i.capacity) || (p.ah < 0. && used <= 0.);
    i.flush = flag(
        p.seconds >= 1. - 1e-9
            || empty
            || limit
            || (p.emergencyMinutes > 0. && i.minutes + p.emergencyMinutes >= i.duration),
    );
    Some(())
}

// DA40 electric flap travel (illustrative 7 degrees/s), thermostat (AFM
// 7.11, illustrative time constants) and long-range gauges (AFMS 7.10).
record!(DiamondSystems {
    flapAng,
    pitotWarmth,
    gaugeL,
    gaugeR
});
record!(DiamondSystemsInput {
    dt,
    flapsPwr,
    target,
    warming,
    qL,
    qR,
    targetL,
    targetR
});
pub(super) fn diamond(mut data: &mut [f64]) -> Option<()> {
    let s = DiamondSystems::take(&mut data)?;
    let i = DiamondSystemsInput::take(&mut data)?;
    if i.flapsPwr != 0. {
        s.flapAng = travel(s.flapAng, i.target, 7. * i.dt);
    }
    s.pitotWarmth = unit(
        s.pitotWarmth
            + if i.warming != 0. {
                i.dt / 30.
            } else {
                -i.dt / 20.
            },
    );
    let gauge = |cur: f64, q: f64, target: f64| {
        if target == 16. && cur > 16. && cur <= 24.01 && q <= 19. {
            (cur.min(19.) - 3. / 30. * i.dt).max(16.)
        } else {
            target
        }
    };
    s.gaugeL = gauge(s.gaugeL, i.qL, i.targetL);
    s.gaugeR = gauge(s.gaugeR, i.qR, i.targetR);
    Some(())
}
