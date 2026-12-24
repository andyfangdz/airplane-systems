//! Driven cylinder bench, constant-speed governor and electronic ignition.
//! See engines/components/*/SOURCES.md for installation references.
use super::*;
use engine::{egt_offset, head_heat, power, stability};

record!(Bench {
    angle,
    seconds,
    cht,
    egt,
    fuelGph,
    work,
    roughness,
    firing,
    depositA,
    depositB,
    sparkA,
    sparkB,
    abnormal
});
record!(BenchInput {
    dt,
    rpm,
    load,
    phi,
    playback,
    top,
    bottom,
    breathing,
    fault,
    lambdaBestPower,
    peakEgtPower,
    singlePlug,
    egtBase,
    egtGain,
    chtRise,
    chtTau,
    ratedRpm,
    cruiseRpm,
    cruiseFlow
});
impl Bench {
    fn update(&mut self, i: &BenchInput, l: f64) {
        let moving = i.rpm > 0.;
        self.sparkA = flag(moving && i.top != 0. && self.depositA < 0.8);
        self.sparkB = flag(moving && i.bottom != 0. && self.depositB < 0.8);
        let plugs = self.sparkA + self.sparkB;
        let base = power(l, i.lambdaBestPower, i.peakEgtPower, 0.55);
        let burn = moving && i.breathing != 0. && base > 0.02;
        self.abnormal = match i.fault as u8 {
            1 if burn
                && plugs > 0.
                && i.load > 0.75
                && self.cht > 380.
                && (0.8..1.3).contains(&i.phi) =>
            {
                1.
            }
            2 if burn => 2.,
            3 if burn && plugs > 0. && i.phi < 0.8 => 3.,
            _ => 0.,
        };
        self.work = if burn && (plugs > 0. || self.abnormal == 2.) {
            base * if plugs == 1. { i.singlePlug } else { 1. }
        } else {
            0.
        };
        self.work *= match self.abnormal as u8 {
            1 => 0.85,
            2 | 3 => 0.65,
            _ => 1.,
        };
        self.firing = flag(self.work > 0.02);
        self.roughness = if moving {
            unit(
                (1. - stability(l, 0.55))
                    .max(0.15 * flag(plugs == 1.))
                    .max(1. - self.firing)
                    .max(0.45 * flag(self.abnormal != 0.)),
            )
        } else {
            0.
        };
        self.fuelGph = if moving {
            i.cruiseFlow * (i.load / 0.75) * (i.rpm / i.cruiseRpm) * i.phi * i.lambdaBestPower
        } else {
            0.
        };
    }
}
pub(super) fn bench(mut data: &mut [f64]) -> Option<()> {
    let s = Bench::take(&mut data)?;
    let i = BenchInput::take(&mut data)?;
    let dt = i.dt;
    let l = if i.phi > 0. {
        1. / i.phi
    } else {
        f64::INFINITY
    };
    s.update(i, l);
    if dt == 0. {
        return Some(());
    }
    s.seconds += dt;
    if i.rpm > 0. {
        s.angle = (((s.angle + dt.max(0.) * i.playback.max(0.) * 6.) % 720.) + 720.) % 720.;
    }
    let load = i.load * s.work * (i.rpm / i.ratedRpm);
    let one = s.sparkA + s.sparkB == 1.;
    let egt = if s.firing != 0. {
        (i.egtBase + i.egtGain * load.sqrt() + egt_offset(l, 0.55) + 60. * flag(one)
            - 100. * flag(s.abnormal == 3.))
        .max(59.)
    } else if i.rpm > 0. {
        (s.cht + 59.) / 2.
    } else {
        59.
    };
    let heat = if s.firing != 0. {
        i.chtRise * load.powf(0.6) * head_heat(l, i.lambdaBestPower, 0.55)
    } else {
        0.
    };
    let (extra, tau) = match s.abnormal as u8 {
        2 => (360., 18.),
        1 => (180., 45.),
        _ => (0., i.chtTau),
    };
    let cht = 59. + heat + extra;
    s.egt = egt + (s.egt - egt) * (-dt / if s.firing != 0. { 3. } else { 12. }).exp();
    s.cht = cht + (s.cht - cht) * (-dt / tau).exp();
    if i.rpm > 0. && i.rpm < 1200. && i.phi > 1.35 && s.cht < 320. {
        let deposit = (i.phi - 1.35) / 18. * dt;
        s.depositA = unit(s.depositA + deposit * 0.75);
        s.depositB = unit(s.depositB + deposit);
    }
    s.update(i, l);
    Some(())
}

record!(Governor {
    t,
    rpm,
    kt,
    x,
    p,
    beta,
    setRpm,
    flyweightN,
    springN,
    tilt,
    inletPsi,
    pumpPsi,
    hubPsi,
    relief,
    port,
    flow,
    engineHp,
    crankRev,
    govRev
});
record!(GovernorInput {
    dt,
    lever,
    throttle,
    kt,
    high,
    oilLoss,
    stickyValve,
    brokenSpring,
    reliefStuck,
    worn,
    ratedRpm,
    ratedHp,
    driveRatio,
    oilMax,
    reliefPsi,
    governorMinRpm,
    fineDeg,
    coarseDeg,
    inertia,
    diameter,
    flyweightN,
    springRate,
    valveTravel,
    lap,
    portOpen,
    valveTau,
    stickMm,
    pumpStrokesPerRev,
    portStrokesPerS,
    leakStrokesPerS,
    returnPsi,
    springPsi,
    wornPump,
    stuckReliefPsi,
    ktRate,
    history,
    lastSample,
    mode,
    samples
});

pub(super) fn governor(mut data: &mut [f64]) -> Option<()> {
    let s = Governor::take(&mut data)?;
    let m = GovernorInput::take(&mut data)?;
    let n = (m.dt / 0.002).ceil() as usize;
    let dt = m.dt / n as f64;
    m.samples = 0.;
    let cutoff = s.t + m.dt - m.history - 0.1;
    let high = m.high != 0.;
    let force = |rpm: f64| m.flyweightN * (rpm.max(0.) / m.ratedRpm).powi(2);
    // The component bench uses the handbook's rounded watts per hp.
    let rated = m.ratedHp * 745.7 / (m.ratedRpm * 2. * PI / 60.);
    for _ in 0..n {
        s.t += dt;
        s.setRpm = m.governorMinRpm + unit(m.lever) * (m.ratedRpm - m.governorMinRpm);
        let comp = force(s.setRpm) / m.springRate;
        s.flyweightN = force(s.rpm);
        let eq = if m.brokenSpring != 0. {
            m.valveTravel
        } else {
            (s.flyweightN / m.springRate - comp).clamp(-m.valveTravel, m.valveTravel)
        };
        if m.stickyValve != 0. {
            if (eq - s.x).abs() > m.stickMm {
                s.x = eq;
            }
        } else {
            s.x += (eq - s.x) * (dt / m.valveTau).min(1.);
        }
        s.springN = if m.brokenSpring != 0. {
            0.
        } else {
            m.springRate * (comp + s.x)
        };
        s.tilt = (s.x / m.valveTravel).clamp(-1., 1.);
        let open = s.x.signum() * unit((s.x.abs() - m.lap) / m.portOpen);
        m.mode = if open > 0.1 {
            1.
        } else if open < -0.1 {
            -1.
        } else {
            0.
        };
        s.port = if high { open } else { -open };
        s.inletPsi = if m.oilLoss != 0. {
            0.
        } else {
            m.oilMax * unit(s.rpm / 2200.).powf(0.7)
        };
        let feed = unit(s.inletPsi / 15.);
        let rpm = s.rpm * m.driveRatio;
        let pump =
            m.pumpStrokesPerRev * rpm / 60. * feed * if m.worn != 0. { m.wornPump } else { 1. };
        let max = if feed > 0. {
            s.inletPsi.max(if m.reliefStuck != 0. {
                m.stuckReliefPsi
            } else {
                m.reliefPsi
            })
        } else {
            0.
        };
        let ret = m.returnPsi * (s.rpm.max(0.) / m.ratedRpm).powi(2) + m.high * m.springPsi;
        let leak = if s.p > 0. {
            m.leakStrokesPerS * (ret / 100.).sqrt()
        } else {
            0.
        };
        let room = (1. - s.p) / dt + leak;
        let (mut inlet, mut out) = (0., 0.);
        s.pumpPsi = max;
        s.relief = flag(pump > 0.);
        let rate = s.port * m.portStrokesPerS;
        if s.port > 0. && max < ret {
            out = rate * ((ret - max) / 100.).sqrt();
        } else if s.port > 0. {
            inlet = pump
                .min(rate * ((max - ret).max(0.) / 100.).sqrt())
                .min(room);
            if inlet >= pump {
                s.relief = 0.;
                s.pumpPsi = if pump > 0. {
                    ret + 100. * (pump / rate).powi(2)
                } else {
                    0.
                };
            }
        } else if s.port < 0. {
            out = -rate * (ret / 100.).sqrt();
        }
        let prev = s.p;
        s.p = unit(s.p + (inlet - out - leak) * dt);
        s.flow = (s.p - prev) / dt;
        s.hubPsi = if s.p <= 0. {
            0.
        } else if inlet <= 0. {
            ret
        } else if inlet >= room {
            s.pumpPsi
        } else {
            s.pumpPsi.min(ret + 5.)
        };
        let range = m.coarseDeg - m.fineDeg;
        s.beta = if high {
            m.fineDeg + s.p * range
        } else {
            m.coarseDeg - s.p * range
        };
        let over = (s.rpm - m.ratedRpm).max(0.) / 1500.;
        let torque = (0.06 + 0.94 * unit(m.throttle)) * rated * (1. - over * over).max(0.);
        s.kt += (m.kt - s.kt).clamp(-m.ktRate * dt, m.ktRate * dt);
        let prop = prop_torque(s.beta, s.kt * KT, s.rpm, m.diameter, RHO);
        s.rpm = (s.rpm + (torque - prop) / m.inertia * dt * 60. / (2. * PI)).max(0.);
        s.engineHp = torque * s.rpm * 2. * PI / 60. / 745.7;
        s.crankRev = (s.crankRev + s.rpm / 60. * dt) % 1.;
        s.govRev = (s.govRev + rpm / 60. * dt) % 1.;
        if s.t - m.lastSample >= 0.1 {
            m.lastSample = s.t;
            if s.t < cutoff {
                continue;
            }
            let offset = m.samples as usize * 4;
            data.get_mut(offset..offset + 4)?
                .copy_from_slice(&[s.t, s.rpm, s.setRpm, s.beta]);
            m.samples += 1.;
        }
    }
    Some(())
}

record!(Ignition {
    timing,
    rpm,
    map,
    advance,
    volts,
    ignition,
    minV,
    maxV,
    startRpm,
    mapStart,
    mapFull,
    rpmStart,
    rpmFull,
    maxAdvance,
    btdc,
    reason
});
pub(super) fn ignition(mut data: &mut [f64]) -> Option<()> {
    let i = Ignition::take(&mut data)?;
    let extra = (i.maxAdvance - i.timing)
        * unit((i.mapStart - i.map) / (i.mapStart - i.mapFull))
        * unit((i.rpm - i.rpmStart) / (i.rpmFull - i.rpmStart));
    i.reason = if i.volts < i.minV || i.volts > i.maxV {
        0.
    } else if i.ignition == 0. {
        1.
    } else if i.rpm <= 0. {
        2.
    } else if i.rpm < i.startRpm {
        3.
    } else if i.advance == 0. {
        4.
    } else if extra > 0.05 {
        5.
    } else {
        6.
    };
    i.btdc = if i.reason < 4. {
        0.
    } else {
        i.timing + i.advance * extra
    };
    Some(())
}

record!(Primer {
    t,
    queued,
    knob,
    discharging,
    fire,
    dt,
    out,
    hold,
    push
});
pub(super) fn primer(mut data: &mut [f64]) -> Option<()> {
    let p = Primer::take(&mut data)?;
    let push = p.out + p.hold;
    let end = push + p.push;
    let t = p.t + p.dt;
    p.fire = flag(p.t < push && t >= push);
    if t >= end {
        p.t = if p.queued > 0. { 0. } else { -1. };
        p.queued = (p.queued - 1.).max(0.);
    } else {
        p.t = t;
    }
    p.knob = if p.t < 0. {
        0.
    } else if p.t < p.out {
        p.t / p.out
    } else if p.t < push {
        1.
    } else {
        (1. - (p.t - push) / p.push).max(0.)
    };
    p.discharging = flag(p.t >= push);
    Some(())
}
