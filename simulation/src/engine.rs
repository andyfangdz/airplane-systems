//! Four-stroke shaft, induction, fuel, cylinder, turbo and thermal integration.
//! Input curves and installation-specific constants come from engines/*/spec.ts.
use super::*;
const INHG: f64 = 3386.389;
const LB: f64 = 0.45359237;
const P0: f64 = 29.92126;
const R: f64 = 287.05;
const G: f64 = 1.4;
const AFR: f64 = 15.;
fn fahrenheit(c: f64) -> f64 {
    c * 9. / 5. + 32.
}
fn isa(h: f64) -> (f64, f64) {
    let m = h * 0.3048;
    (P0 * (1. - 2.25577e-5 * m).powf(5.25588), 15. - 0.0065 * m)
}
fn sigma(h: f64) -> f64 {
    let (p, t) = isa(h);
    p * INHG / (R * (t + 273.15)) / RHO
}
fn orifice(area: f64, up: f64, temp: f64, down: f64) -> f64 {
    if down >= up || area <= 0. {
        return 0.;
    }
    let pr = (down / up).max((2. / (G + 1.)).powf(G / (G - 1.)));
    let psi = (2. * G / (G - 1.) * (pr.powf(2. / G) - pr.powf((G + 1.) / G))).sqrt();
    area * up * psi / (R * temp).sqrt()
}
fn series(a: f64, b: f64) -> f64 {
    1. / (1. / a.max(1e-9).powi(2) + 1. / b.max(1e-9).powi(2)).sqrt()
}

record!(EngineState {
    t,
    rpm,
    crank,
    map,
    air,
    fuel,
    meteredAir,
    nozzlePsi,
    fuelPsi,
    hp,
    pct,
    torque,
    gross,
    frictionHp,
    oilT,
    oilP,
    coolerBtu,
    coolerValve,
    beta,
    propInteg,
    starterEngaged,
    starterS,
    running,
    rough,
    govRpm,
    governing,
    inletInHg,
    inletC,
    oatC,
    bowl,
    carbC,
    ice,
    melt,
    lastThrottle,
    deckInHg,
    gate,
    bleed,
    pActPsi,
    compressorOutC,
    matC,
    turbineInletInHg,
    titOverS,
    reliefOpen,
    altAirOpen,
    deckLossKgS,
    oilLossQt,
    highBoostOn,
    meterMapInHg,
    leanOverS,
    leanOver,
    plunger,
    squirt,
    turboL,
    turboR,
    titL,
    titR,
    overL,
    overR,
    capWork,
    capWeight
});
record!(EngineInput {
    dt,
    thermal,
    throttle,
    mixture,
    prop,
    mags,
    boost,
    altAir,
    carbHeat,
    highBoost,
    altFt,
    isaDevC,
    tasKt,
    oilQt,
    humidity,
    magL,
    magR,
    fuelPump,
    filter,
    starter,
    starterStuck,
    seized,
    wastegateOil,
    oilLeak,
    inductionLeak,
    intercoolerLeaks,
    exhaustLeak,
    failedL,
    failedR,
    controllerMisadjust
});
record!(Cylinder {
    puddle,
    fuel,
    lambda,
    plugs,
    work,
    hp,
    egt,
    cht,
    topFailed,
    bottomFailed,
    nozzle,
    intakeLeak,
    fuelTrim,
    coolingTrim,
    left,
    topLeft
});
record!(EngineConfig {
    cylinders,
    cdAFull,
    vd,
    compression,
    idleArea,
    ramEta,
    altAirDeltaC,
    blocked,
    automatic,
    doorOpen,
    ratedRpm,
    ratedHp,
    ratedGross,
    ratedAir,
    ratedMap,
    starterTorque,
    starterFreeRpm,
    minStartRpm,
    startMags,
    fine,
    coarse,
    governorMin,
    propType,
    diameter,
    inertia,
    induced,
    cpScale,
    staticCp,
    unloading,
    rich,
    lambdaBestPower,
    lambdaFullRich,
    peakEgtPower,
    singlePlug,
    slipKt,
    oilSlipKt,
    egtBase,
    egtGain,
    chtRise,
    chtTau,
    oilRise,
    oilTau,
    oilPressPerRpm,
    oilRelief,
    thermostatF,
    bare,
    covered,
    leanLimit,
    carb,
    heatRiseC,
    inletPsi,
    bowlLb,
    idleLbH,
    accelLb,
    maxDropF,
    iceCapture,
    iceKg,
    boostPsi,
    pumpPsi,
    continental,
    fullRichAbove,
    blend,
    tempPctPerF,
    chargeRefC,
    leanGainMax,
    nozzleRatedPsid,
    pumpIdle,
    boostMap,
    boostAlt,
    boostRpm,
    titTauS,
    titCrossover,
    titOffsetF,
    titGain,
    titLimit
});
record!(Turbo {
    count,
    etaCompressor,
    etaTurbine,
    turbineArea,
    spoolTauS,
    rpmRef,
    prRef,
    pCrackPsi,
    pFullPsi,
    tauS,
    area,
    c0,
    c1,
    deckRef,
    kBleed,
    b0,
    ratio,
    misadjustInHg,
    falloff,
    startInHg,
    effectiveness,
    dpInHgRated,
    coolRiseC,
    crackInHg,
    hystInHg,
    reliefArea,
    inductionArea,
    intercoolerArea,
    exhaustArea,
    deadCompressorArea,
    bearingHeatK,
    bleedPsi,
    leakQtPerMin,
    deckRated,
    mRef,
    rhoRef
});
#[derive(Clone, Copy, Default)]
struct Curve<'a>(&'a [f64]);
fn take<'a>(d: &mut &'a [f64], n: usize) -> Option<&'a [f64]> {
    let (a, b) = d.split_at_checked(n)?;
    *d = b;
    Some(a)
}
impl<'a> Curve<'a> {
    fn read(d: &mut &'a [f64]) -> Option<Self> {
        let n = take(d, 1)?[0] as usize;
        if n == 1 {
            return None;
        }
        Some(Self(take(d, n.checked_mul(2)?)?))
    }
    fn at(self, x: f64) -> f64 {
        let p = self.0;
        let mut i = 0;
        while i + 4 < p.len() && x > p[i + 2] {
            i += 2;
        }
        p[i + 1] + (p[i + 3] - p[i + 1]) * (x - p[i]) / (p[i + 2] - p[i])
    }
    fn limited(self, x: f64) -> f64 {
        let p = self.0;
        if x <= p[0] {
            p[1]
        } else if x >= p[p.len() - 2] {
            p[p.len() - 1]
        } else {
            self.at(x)
        }
    }
}
#[derive(Clone, Copy, Default)]
struct Line<'a> {
    rpm: f64,
    ft: f64,
    hp20: f64,
    points: Curve<'a>,
}
// Both the DA40's M1A and the engine stands consume the authored Lycoming curves.
fn lycoming_hp([a, b]: [Line; 2], f: f64, map: f64, alt: f64, inlet: f64) -> f64 {
    let mix = |a: f64, b: f64| a * (1. - f) + b * f;
    let std = fahrenheit(isa(alt).1);
    let temp = fahrenheit(inlet);
    let sl = mix(a.points.at(map), b.points.at(map));
    let ft = a.ft + (b.ft - a.ft) * f;
    let h = bisect(-5000., 40000., 40, |h| {
        isa(h).0 - (P0 - ft) * sigma(h) > map
    });
    let x = 1. - sigma(h);
    let full = |l: Line| {
        let sea = l.points.at(l.ft);
        sea + (l.hp20 - sea) * x / (1. - sigma(20000.))
    };
    let hp = if x.abs() < 1e-4 {
        sl
    } else {
        sl + (mix(full(a), full(b)) - sl) * (1. - sigma(alt)) / x
    };
    hp * ((460. + std) / (460. + temp)).sqrt()
}

pub(super) fn diamond_performance(
    mut d: &[f64],
    rpm: f64,
    map: f64,
    alt: f64,
    oat: f64,
    mix: f64,
) -> Option<(f64, f64)> {
    let [rated, slope, count] = *take(&mut d, 3)?.first_chunk::<3>()?;
    let count = count as usize;
    if !(2..=16).contains(&count) {
        return None;
    }
    let r = rpm.clamp(1800., 2700.);
    let mut lines = [Line::default(); 16];
    for line in &mut lines[..count] {
        let p = take(&mut d, 7)?;
        *line = Line {
            rpm: p[0],
            ft: p[1],
            hp20: p[2],
            points: Curve(&p[3..]),
        };
    }
    let mut j = 0;
    while j + 2 < count && r > lines[j + 1].rpm {
        j += 1;
    }
    let a = lines[j];
    let b = lines[j + 1];
    let power = unit(
        lycoming_hp([a, b], (r - a.rpm) / (b.rpm - a.rpm), map, alt, oat) / rated
            * (rpm / r).min(1.),
    );
    let mut flow = || {
        let curve = Curve::read(&mut d)?;
        if curve.0.is_empty() {
            return None;
        }
        Some((curve.at(r) + slope * (power * rated)) / 6.)
    };
    let economy = flow()?;
    let best = flow()?;
    let gph = (economy + (best - economy) * unit((mix - 0.55) / 0.25)).max(0.)
        * (rpm / 1800.).min(1.)
        * (mix / 0.55).min(1.);
    Some((power, gph))
}

struct Model<'a> {
    k: &'a EngineConfig,
    turbo: &'a Turbo,
    ve: Curve<'a>,
    nozzle: Curve<'a>,
    lambda: Curve<'a>,
    eta: Curve<'a>,
    lines: [Line<'a>; 16],
    count: usize,
}
impl<'a> Model<'a> {
    fn read(k: &'a EngineConfig, turbo: &'a Turbo, mut d: &'a [f64]) -> Option<Self> {
        let ve = Curve::read(&mut d)?;
        let nozzle = Curve::read(&mut d)?;
        let lambda = Curve::read(&mut d)?;
        let eta = Curve::read(&mut d)?;
        let count = take(&mut d, 1)?[0] as usize;
        let mut lines = [Line::default(); 16];
        if count < 2
            || ve.0.is_empty()
            || (k.carb == 0. && nozzle.0.is_empty())
            || (k.continental != 0. && lambda.0.is_empty())
        {
            return None;
        }
        for line in lines.get_mut(..count)? {
            let p = take(&mut d, 3)?;
            *line = Line {
                rpm: p[0],
                ft: p[1],
                hp20: p[2],
                points: Curve::read(&mut d)?,
            };
            if line.points.0.is_empty() {
                return None;
            }
        }
        if !d.is_empty() {
            return None;
        }
        Some(Self {
            k,
            turbo,
            ve,
            nozzle,
            lambda,
            eta,
            count,
            lines,
        })
    }
    fn ve(&self, rpm: f64) -> f64 {
        let p = self.ve.0;
        let n = p.len();
        let v = if rpm < p[0] {
            p[1] + (p[n - 1] - p[1]) / (p[n - 2] - p[0]) * (rpm - p[0])
        } else {
            self.ve.at(rpm)
        };
        v.clamp(0.7, 1.)
    }
    fn airflow(&self, rpm: f64, map: f64, c: f64, exhaust: f64) -> f64 {
        if rpm <= 0. {
            return 0.;
        }
        let cr = self.k.compression;
        let residual = (cr - (exhaust / map.max(0.5)).powf(1. / G)) / (cr - 1.);
        self.ve(rpm) * residual * (map * INHG / (R * (c + 273.15))) * (self.k.vd * rpm / 120.)
    }
    fn manifold(&self, area: f64, p: f64, c: f64, rpm: f64, exhaust: f64) -> (f64, f64) {
        if rpm <= 1. {
            return (p, 0.);
        }
        let map = bisect(0.02 * p, p, 36, |m| {
            orifice(area, p * INHG, c + 273.15, m * INHG) > self.airflow(rpm, m, c, exhaust)
        });
        (map, self.airflow(rpm, map, c, exhaust))
    }
    fn friction(&self, r: f64, visc: f64) -> f64 {
        let n = r / 1000.;
        (0.97 + 0.15 * n + 0.05 * n * n) * visc.powf(0.15) * 1e5 * self.k.vd * r / 120. / HP_W
    }
    fn pump(&self, r: f64, map: f64, ex: f64) -> f64 {
        (ex - map) * INHG * self.k.vd * r / 120. / HP_W
    }
    fn weight(&self, map: f64) -> f64 {
        let k = self.k;
        if k.continental == 0. {
            0.
        } else if k.blend <= 0. {
            flag(map > k.fullRichAbove)
        } else {
            unit((map - (k.fullRichAbove - k.blend)) / (2. * k.blend))
        }
    }
    // Interpolate the two adjacent rpm lines. For Lycoming, solve first for the
    // full-throttle altitude of this MAP (the horizontal axis is 1 − sigma).
    fn indicated(&self, s: &EngineState, i: &EngineInput, ex: f64, charge: f64, rich: f64) -> f64 {
        if s.rpm <= 0. {
            return 0.;
        }
        let k = self.k;
        let r = s
            .rpm
            .clamp(self.lines[0].rpm, self.lines[self.count - 1].rpm);
        let mut j = 0;
        while j + 2 < self.count && r > self.lines[j + 1].rpm {
            j += 1;
        }
        let (a, b) = (self.lines[j], self.lines[j + 1]);
        let f = (r - a.rpm) / (b.rpm - a.rpm);
        let chart = if k.continental != 0. {
            let mix = |a: f64, b: f64| a * (1. - f) + b * f;
            let sl = mix(a.points.at(s.map), b.points.at(s.map));
            let std = fahrenheit(isa(i.altFt).1);
            let temp = fahrenheit(s.inletC);
            if k.chargeRefC.is_finite() {
                sl * (k.chargeRefC + 273.15) / (charge + 273.15)
            } else {
                sl * (1. - (temp - std) * k.tempPctPerF / 100.)
            }
        } else {
            lycoming_hp([a, b], f, s.map, i.altFt, s.inletC)
        };
        let divisor = 1. + (rich - 1.) * self.weight(s.map);
        (chart + self.friction(r, 1.) + self.pump(r, s.map, ex)).max(0.) / divisor.max(0.05)
            * (s.rpm / r)
            * (self.ve(s.rpm) / self.ve(r))
    }
}
pub(super) fn stability(l: f64, rich: f64) -> f64 {
    if l <= 0. {
        0.
    } else if l < rich {
        unit((l - (rich - 0.15)) / 0.15)
    } else if l > 1.35 {
        unit((1.75 - l) / 0.4)
    } else {
        1.
    }
}
pub(super) fn power(l: f64, bp: f64, peak: f64, rich: f64) -> f64 {
    let burn = stability(l, rich);
    if burn == 0. {
        return 0.;
    }
    let p = if l <= bp {
        1. - 1.5 * (bp - l).powi(2)
    } else if l <= 1. {
        let h = 1. - bp;
        let t = (l - bp) / h;
        2. * t.powi(3) - 3. * t * t
            + 1.
            + (-2. * t.powi(3) + 3. * t * t) * peak
            + (t.powi(3) - t * t) * (-peak * h)
    } else {
        peak / l * (1. - 0.8 * (l - 1.2).max(0.).powi(2))
    };
    p * burn
}
pub(super) fn egt_offset(l: f64, rich: f64) -> f64 {
    let d = l - 1.;
    let b = if d < 0. { 1310. } else { 600. };
    -b * ((d * d + 0.04 * 0.04).sqrt() - 0.04) - (1. - stability(l, rich)) * 500.
}
pub(super) fn head_heat(l: f64, bp: f64, rich: f64) -> f64 {
    let shape = |v: f64| (-((v - 0.93) / if v < 0.93 { 0.45 } else { 0.35 }).powi(2)).exp();
    shape(l) / shape(bp) * stability(l, rich)
}

impl Model<'_> {
    // TSIO-550-K: wastegate controller, coupled turbine/compressor flow, relief
    // and leak paths. Source assumptions live in engines/tsio550k/SOURCES.md.
    fn turbo_step(
        &self,
        s: &mut EngineState,
        i: &EngineInput,
        p: f64,
        (source, t1): (f64, f64),
        mean_egt: f64,
        dt: f64,
    ) -> (f64, f64, f64) {
        let t = self.turbo;
        let tail = p * 1.02;
        let set = t.c0 + t.c1 * (s.deckInHg - t.deckRef) + i.controllerMisadjust * t.misadjustInHg;
        let gain = t.kBleed / (1. + t.falloff * (set - t.c0 - t.startInHg).max(0.));
        s.bleed = unit(t.b0 + gain * (s.deckInHg - s.map - set));
        s.pActPsi = if i.wastegateOil != 0. {
            0.
        } else {
            s.oilP.max(0.) / (1. + (s.bleed * t.ratio).powi(2))
        };
        let target = if s.rpm <= 1. {
            1.
        } else {
            unit((t.pFullPsi - s.pActPsi) / (t.pFullPsi - t.pCrackPsi))
        };
        s.gate = if i.seized < 0. {
            0.
        } else if i.seized > 0. {
            1.
        } else {
            approach(s.gate, target, dt, t.tauS)
        };
        s.reliefOpen = flag(if s.reliefOpen != 0. {
            s.deckInHg >= t.crackInHg - t.hystInHg
        } else {
            s.deckInHg > t.crackInHg
        });
        let failed = i.failedL + i.failedR;
        let working = t.count - failed;
        let leak =
            |area: f64, to: f64| orifice(area, s.deckInHg * INHG, s.matC + 273.15, to * INHG);
        let relief = leak(s.reliefOpen * t.reliefArea, p);
        let loss = leak(
            i.inductionLeak * t.inductionArea + i.intercoolerLeaks * t.intercoolerArea,
            p,
        );
        if loss + relief > 0. || s.deckLossKgS.is_finite() {
            s.deckLossKgS = loss + relief;
        }
        let flow = s.air * LB / 3600. + relief + loss + leak(t.deadCompressorArea * failed, source);
        let exhaust = (s.air + s.fuel) * LB / 3600.;
        let area = t.count * t.turbineArea + unit(s.gate) * t.area + i.exhaustLeak * t.exhaustArea;
        let tit = (mean_egt - 32.) * 5. / 9. + 273.15;
        let below = |x: f64| orifice(area, x * INHG, tit, tail * INHG) < exhaust;
        let mut hi = tail * 1.5;
        for _ in 0..40 {
            if !below(hi) {
                break;
            }
            hi *= 1.5;
        }
        let inlet = if exhaust <= 0. {
            tail
        } else {
            bisect(tail, hi, 50, below)
        };
        let watts = exhaust
            * (working * t.turbineArea / area)
            * 1150.
            * tit
            * t.etaTurbine
            * (1. - (tail / inlet).powf(0.33 / 1.33));
        const K: f64 = 0.4 / 1.4;
        let outlet = |pr: f64| {
            let eff = if self.eta.0.is_empty() {
                1.
            } else {
                self.eta.limited(pr).max(0.01)
            };
            t1 * (1. + (pr.powf(K) - 1.) / (t.etaCompressor * eff))
        };
        let ratio = if flow <= 1e-4 || watts <= 0. {
            1.
        } else if self.eta.0.is_empty() {
            (1. + watts * t.etaCompressor / (flow * 1005. * t1)).powf(1. / K)
        } else {
            bisect(1., 20., 60, |pr| flow * 1005. * (outlet(pr) - t1) < watts)
        };
        let rho = s.deckInHg * INHG / (R * (s.compressorOutC + 273.15));
        let reference = if working > 0. {
            t.mRef * (working / t.count)
        } else {
            t.mRef
        };
        let drop = t.dpInHgRated * (flow / reference).powi(2) * (t.rhoRef / rho.max(0.001));
        s.deckInHg = approach(s.deckInHg, ratio * source - drop, dt, t.spoolTauS);
        let pr = ((s.deckInHg + drop) / source).max(1.);
        let t2 = outlet(pr);
        s.compressorOutC = t2 - 273.15;
        s.matC = t2 - t.effectiveness * (t2 - (s.oatC + 273.15 + t.coolRiseC)) - 273.15;
        let n = t.rpmRef * ((pr.powf(K) - 1.) / (t.prRef.powf(K) - 1.)).sqrt();
        s.turboL = n * (1. - i.failedL);
        s.turboR = n * (1. - i.failedR);
        s.turbineInletInHg = inlet;
        (s.deckInHg, s.matC, inlet)
    }

    fn carburetor(
        &self,
        s: &mut EngineState,
        i: &EngineInput,
        rho: f64,
        p: f64,
        pump: f64,
        dt: f64,
    ) -> f64 {
        let k = self.k;
        s.fuelPsi = (i.boost * k.inletPsi).max(pump * unit(s.rpm / 900.) * k.inletPsi);
        let refill = if s.fuelPsi > 0.3 {
            ((k.bowlLb - s.bowl) / 0.5).min(0.05 * (s.fuelPsi / k.inletPsi).sqrt())
        } else {
            0.
        };
        let bowl = (s.bowl + refill * dt).max(0.);
        let on = unit((s.meteredAir / k.ratedAir - 0.03) / 0.12);
        let valve = if i.mixture > 0.02 {
            i.mixture.min(1.)
        } else {
            0.
        };
        let main = s.meteredAir
            * (1. / (AFR * k.lambdaFullRich))
            * valve
            * (RHO / rho.max(0.2)).sqrt()
            * (1. + 0.5 * s.ice)
            * on;
        let idle = k.idleLbH * valve * unit((s.inletInHg - s.map) / s.inletInHg).sqrt() * (1. - on);
        let target = unit(i.throttle);
        let prev = s.plunger;
        s.plunger = approach(prev, target, dt, if target > prev { 0.6 } else { 0.15 });
        s.squirt = (k.accelLb * (s.plunger - prev - 0.12 * dt).max(0.)).min(bowl) / dt * 3600.;
        s.lastThrottle = i.throttle;
        let shot = s.squirt / 3600. * dt;
        s.fuel = (main + idle).min((bowl - shot) / dt * 3600.);
        s.bowl = (bowl - shot - s.fuel / 3600. * dt).max(0.);
        s.nozzlePsi = 0.;
        let far = if s.meteredAir > 1. {
            s.fuel / s.meteredAir
        } else {
            0.
        };
        let evap = 0.75 * 349. * far / 1.005;
        let expand =
            0.5 * (s.inletC + 273.15) * (1. - (s.map / s.inletInHg).clamp(0.05, 1.).powf(0.2857));
        let drop = if s.rpm > 20. {
            (evap + expand).min(k.maxDropF / 1.8)
        } else {
            0.
        };
        s.carbC = approach(s.carbC, s.inletC - drop, dt, 3.);
        let sat = |t: f64| 0.61094 * (17.625 * t / (t + 243.04)).exp();
        let mix = |p: f64, e: f64| 0.622 * e / (p * (INHG / 1000.) - e).max(1.);
        let water = (mix(p, unit(i.humidity) * sat(s.oatC)) - mix(s.map, sat(s.carbC))).max(0.);
        let sticks = unit(-s.carbC / 2.) * unit((s.oatC + 7.) / 3.);
        let build = s.air * LB / 3600. * water * k.iceCapture * sticks / k.iceKg;
        let rate = build - s.carbC.max(s.inletC - 20.).max(0.) / 15. / 40.;
        let prev = s.ice;
        s.ice = unit(s.ice + rate * (dt * i.thermal));
        let melt = if s.rpm > 100. {
            unit((prev - s.ice) / dt.max(1e-6) * 25.)
        } else {
            0.
        };
        s.melt = approach(s.melt, melt, dt, 2.);
        shot
    }

    fn inject(&self, s: &mut EngineState, i: &EngineInput, rho: f64, pump: f64, area: f64) -> f64 {
        let k = self.k;
        let continental = k.continental != 0.;
        let boost = i.boost != 0. || (i.highBoost != 0. && continental);
        s.highBoostOn = flag(
            continental
                && i.highBoost != 0.
                && ((s.map >= k.boostMap && i.altFt >= k.boostAlt) || s.rpm < k.boostRpm),
        );
        let psi = if !continental {
            unit(s.rpm / 900.) * k.pumpPsi
        } else if s.rpm <= 600. {
            k.pumpIdle * s.rpm.max(0.) / 600.
        } else {
            k.pumpIdle + (k.pumpPsi - k.pumpIdle) * (s.rpm - 600.) / (k.ratedRpm - 600.)
        };
        s.fuelPsi = (flag(boost) * k.boostPsi).max(pump * psi);
        let valve = if i.mixture > 0.02 {
            i.mixture.min(1.)
        } else {
            0.
        };
        let supply = flag(boost).max(pump);
        let mut rich = 0.;
        if continental {
            let deck = s.deckInHg.max(1e-3);
            let map = s.meterMapInHg * self.turbo.deckRated / deck;
            let air = |rpm| self.airflow(rpm, map, 15., P0 * 1.02) / LB * 3600.;
            let scale = deck / self.turbo.deckRated;
            let meter = air(s.rpm);
            let schedule = air(k.ratedRpm);
            let lambda = self.lambda.limited(schedule / k.ratedAir);
            rich = if s.air > 0. && meter > 0. {
                lambda * s.air / (meter * scale)
            } else {
                lambda
            };
            let prime = if s.rpm < k.boostRpm {
                s.highBoostOn * 30. * valve
            } else {
                0.
            };
            let flow = (meter / (AFR * lambda) * valve + valve) * supply * scale + prime;
            let reference = self.nozzle.at(k.nozzleRatedPsid);
            s.fuel = flow.min(reference * (s.fuelPsi / k.nozzleRatedPsid).sqrt() * area);
            let q = s.fuel / (area.max(0.05) * reference);
            s.nozzlePsi = (k.nozzleRatedPsid * q * q).min(s.fuelPsi);
        } else {
            let air = s.meteredAir.max(0.)
                * (1. / (AFR * k.lambdaFullRich))
                * (RHO / rho.max(0.2)).sqrt();
            let spring = 3.5 * 3.5 * (1. - (air / 20.).powi(2)).max(0.);
            let flow = (air * air + spring).sqrt() * valve * supply;
            s.fuel = flow.min(if s.fuelPsi <= 0. {
                0.
            } else {
                self.nozzle.at(s.fuelPsi) * area
            });
            if s.fuel > 0.5 {
                let target = s.fuel / area.max(0.05);
                s.nozzlePsi = bisect(0., 60., 40, |p| self.nozzle.at(p) < target).min(s.fuelPsi);
            }
        }
        if s.fuel <= 0.5 {
            s.nozzlePsi = 0.;
        }
        rich
    }
}

pub(super) fn step(mut data: &mut [f64]) -> Option<()> {
    let s = EngineState::take(&mut data)?;
    let i = EngineInput::take(&mut data)?;
    let k = EngineConfig::take(&mut data)?;
    let turbo = Turbo::take(&mut data)?;
    let n = k.cylinders as usize;
    if !(1..=12).contains(&n) || !i.dt.is_finite() || i.dt <= 0. {
        return None;
    }
    let cylinders = Cylinder::take_many(&mut data, n)?;
    let model = Model::read(k, turbo, data)?;
    let steps = (i.dt / (1. / 120.)).ceil() as usize;
    for _ in 0..steps {
        model.tick(s, i, cylinders, i.dt / steps as f64);
    }
    Some(())
}

impl Model<'_> {
    fn tick(&self, s: &mut EngineState, i: &EngineInput, cyl: &mut [Cylinder], dt: f64) {
        let k = self.k;
        let n = k.cylinders;
        let (p, std) = isa(i.altFt);
        let oat = std + i.isaDevC;
        let oat_f = fahrenheit(oat);
        let rho = p * INHG / (R * (oat + 273.15));
        let v = i.tasKt * KT;
        let mach = v / (G * R * (oat + 273.15)).sqrt();
        let ideal = p * (1. + (G - 1.) / 2. * mach * mach).powf(G / (G - 1.));
        let ram = p + k.ramEta * (ideal - p);
        let mean_egt = cyl.iter().map(|x| x.egt).sum::<f64>() / n;
        s.t += dt;
        s.oatC = oat;
        let open = k.idleArea + (1. - k.idleArea) * (1. - (unit(i.throttle) * (PI / 2.)).cos());
        let (source, inlet, area) = if k.carb != 0. {
            let heat = unit(i.carbHeat);
            let a = open * (1. - 0.92 * s.ice);
            (
                ram + (p - ram) * heat,
                oat + k.heatRiseC * heat * ((mean_egt - oat_f) / 1100.).clamp(0., 1.1),
                if i.filter != 0. {
                    series(a, 0.12 + 0.88 * heat)
                } else {
                    a
                },
            )
        } else if k.automatic != 0. {
            let flow = s.air * LB / 3600. + s.deckLossKgS.max(0.);
            let outlet = if i.filter != 0. && flow > 0. {
                bisect(0.2 * ram, ram, 40, |x| {
                    orifice(k.blocked * k.cdAFull, ram * INHG, oat + 273.15, x * INHG) > flow
                })
            } else {
                ram
            };
            let threshold = k.doorOpen * if s.altAirOpen != 0. { 0.5 } else { 1. };
            s.altAirOpen = flag((p - outlet) * INHG / 249.08891 > threshold);
            (
                if s.altAirOpen != 0. { p } else { outlet },
                oat + s.altAirOpen * k.altAirDeltaC,
                open,
            )
        } else {
            (
                if i.altAir != 0. { p } else { ram },
                oat + i.altAir * k.altAirDeltaC,
                if i.filter != 0. && i.altAir == 0. {
                    series(open, k.blocked)
                } else {
                    open
                },
            )
        };
        let area = area * k.cdAFull;
        let leak = |x: &Cylinder| k.cdAFull * 0.03 * unit(x.intakeLeak);
        let leaks = cyl.iter().map(leak).sum::<f64>();
        let turbo = self.turbo.count > 0.;
        let (deck, charge, ex) = if turbo {
            self.turbo_step(s, i, p, (source, inlet + 273.15), mean_egt, dt)
        } else {
            (source, inlet, p * 1.02)
        };
        let (map, air) = self.manifold(area + leaks, deck, charge, s.rpm, ex);
        s.map = map;
        s.inletInHg = source;
        s.inletC = inlet;
        s.air = air / LB * 3600.;
        s.meteredAir = if leaks > 0. {
            s.air * area / (area + leaks)
        } else {
            s.air
        };
        if turbo {
            s.meterMapInHg = if leaks > 0. {
                self.manifold(area, deck, charge, s.rpm, ex).0
            } else {
                map
            };
        }
        let inlet_rho = source * INHG / (R * (inlet + 273.15));
        let pump = if i.fuelPump != 0. {
            0.
        } else {
            unit((s.rpm - 60.) / 160.)
        };
        let share = |x: &Cylinder| x.fuelTrim * if k.carb != 0. { 1. } else { 1. - x.nozzle };
        let total = cyl.iter().map(share).sum::<f64>();
        let (shot, rich) = if k.carb != 0. {
            (self.carburetor(s, i, inlet_rho, p, pump, dt), 0.)
        } else {
            (0., self.inject(s, i, inlet_rho, pump, total / n))
        };
        let power_at = |l| power(l, k.lambdaBestPower, k.peakEgtPower, k.rich);
        let fr = if k.continental != 0. {
            power_at(rich)
        } else {
            1.
        };
        s.capWeight = if k.leanGainMax.is_finite() {
            self.weight(map)
        } else {
            0.
        };
        s.capWork = k.leanGainMax * fr;
        let bp = self.indicated(s, i, ex, charge, fr);
        let tau = 0.08 + 250. / s.rpm.max(20.);
        // Magneto mask: left=1, right=2. START follows the installation's retard magneto(s).
        let start = i.mags == 4.;
        let mask = if start { k.startMags } else { i.mags } as u8;
        let left = s.rpm >= k.minStartRpm * 0.6 && mask & 1 != 0 && i.magL == 0.;
        let right = s.rpm >= k.minStartRpm * 0.6 && mask & 2 != 0 && i.magR == 0.;
        let mut work = 0.;
        let mut worst: f64 = 0.;
        for x in cyl.iter_mut() {
            let fraction = if total > 0. { share(x) / total } else { 0. };
            let evap = if s.rpm > 20. { x.puddle / tau } else { 0. };
            x.puddle = (x.puddle
                + (s.fuel * fraction / 3600. - evap - x.puddle / 120.) * dt
                + shot * fraction)
                .max(0.);
            x.fuel = evap * 3600.;
            let air = s.meteredAir / n
                + if leaks > 0. {
                    s.air * leak(x) / (area + leaks)
                } else {
                    0.
                };
            x.lambda = if x.fuel > 1e-4 {
                air / (x.fuel * AFR)
            } else {
                f64::INFINITY
            };
            let (top, bottom) = if x.topLeft != 0. {
                (left, right)
            } else {
                (right, left)
            };
            x.plugs = flag(top && x.topFailed == 0.) + flag(bottom && x.bottomFailed == 0.);
            let mut w = if x.plugs > 0. { power_at(x.lambda) } else { 0. };
            if w > s.capWork {
                w -= s.capWeight * (w - s.capWork);
            }
            if x.plugs == 1. {
                w *= k.singlePlug;
            }
            if start {
                w *= 0.85;
            }
            x.work = w;
            x.hp = bp / n * w;
            work += w;
            let stab = if x.plugs > 0. {
                stability(x.lambda, k.rich)
            } else {
                0.
            };
            worst = worst
                .max(1. - stab)
                .max(if x.plugs == 1. { 0.15 } else { 0. });
        }
        let mean = work / n;
        let spread = (cyl.iter().map(|x| (x.work - mean).powi(2)).sum::<f64>() / n).sqrt();
        s.rough = unit(spread * 2.5 + worst.max(s.melt) * 0.5);
        s.running = flag(mean > 0.05 && s.rpm > 100.);
        let visc = (3691. * (1. / ((s.oilT - 32.) / 1.8 + 273.15) - 1. / 355.37)).exp();
        s.frictionHp = self.friction(s.rpm.max(1.), visc);
        s.gross = bp * mean;
        let pumping = self.pump(s.rpm.max(1.), map, ex);
        self.shaft(s, i, pumping, rho, v, dt);
        self.thermal(s, i, cyl, visc, rho, dt);
    }

    fn shaft(&self, s: &mut EngineState, i: &EngineInput, pump: f64, rho: f64, v: f64, dt: f64) {
        let k = self.k;
        let omega = s.rpm * 2. * PI / 60.;
        let loss = if s.rpm > 1. {
            (s.frictionHp + pump) * HP_W / omega.max(1.)
        } else {
            0.
        };
        let friction = loss * (s.rpm / 10.).min(1.);
        let gross = if omega > 0.5 {
            s.gross * HP_W / omega
        } else {
            0.
        };
        let cranking = (i.mags == 4. || i.starterStuck != 0.) && i.starter == 0.;
        s.starterEngaged = flag(cranking);
        s.starterS = if cranking { s.starterS + dt } else { 0. };
        let starter = if cranking {
            k.starterTorque * (1. - s.rpm / k.starterFreeRpm).max(0.)
        } else {
            0.
        };
        let d = k.diameter;
        let q = if k.propType == 0. {
            s.beta = k.fine;
            let n = s.rpm / 60.;
            k.staticCp * rho * d.powi(5) * (n * n - k.unloading * (v / d).powi(2)) / (2. * PI)
        } else {
            s.govRpm = if k.propType == 1. {
                k.ratedRpm
            } else {
                k.governorMin + unit(i.prop) * (k.ratedRpm - k.governorMin)
            };
            let err = (s.rpm - s.govRpm) / 100.;
            s.propInteg = (s.propInteg + err * dt).clamp(-20., 20.);
            let rate = (6. * err + 1.5 * s.propInteg).clamp(-12., 12. * unit((s.oilP - 10.) / 30.));
            s.beta = (s.beta + rate * dt).clamp(k.fine, k.coarse);
            if (s.beta <= k.fine && err < 0.) || (s.beta >= k.coarse && err > 0.) {
                s.propInteg *= 0.9;
            }
            s.governing = flag(s.beta > k.fine + 0.2 && (s.rpm - s.govRpm).abs() < 40.);
            let induced = if k.induced != 0. && s.hp > 0. {
                let target = 0.7 * (s.hp * HP_W) / (2. * rho * PI * (d / 2.).powi(2));
                bisect(0., 80., 30, |m| m * (v + m).powi(2) < target)
            } else {
                0.
            };
            prop_torque(s.beta, v + induced, s.rpm, d, rho) * k.cpScale
        };
        let net = if s.rpm < 1. && gross + starter < 40. {
            0.
        } else {
            gross + starter - friction - q
        };
        s.rpm = (s.rpm + net / k.inertia * dt * 60. / (2. * PI)).max(0.);
        if s.rpm < 5. && !cranking && gross < 1. {
            s.rpm = 0.;
        }
        s.crank = (s.crank + s.rpm * 6. * dt) % 720.;
        s.torque = if s.rpm > 1. { gross - friction } else { 0. };
        s.hp = if s.rpm > 1. {
            (gross - loss) * omega / HP_W
        } else {
            0.
        };
        s.pct = s.hp / k.ratedHp * 100.;
    }

    fn thermal(
        &self,
        s: &mut EngineState,
        i: &EngineInput,
        cyl: &mut [Cylinder],
        visc: f64,
        rho: f64,
        dt: f64,
    ) {
        let k = self.k;
        let t = self.turbo;
        let thermal = dt * i.thermal;
        let oat = fahrenheit(s.oatC);
        let cooling = |rated: f64| {
            let slip = rated * (s.hp.max(0.) / k.ratedHp).cbrt();
            (rho / RHO * (i.tasKt.powi(2) + slip.powi(2)).sqrt() / 100.)
                .powf(0.4)
                .max(0.15)
        };
        let air = cooling(k.slipKt);
        let oil = cooling(k.oilSlipKt);
        let mut bank = [0.; 2];
        let mut count = [0.; 2];
        for x in cyl.iter_mut() {
            let load = (x.hp * k.cylinders / k.ratedGross).max(0.);
            let firing = x.work > 0.02;
            let egt = if firing {
                k.egtBase
                    + k.egtGain * load.sqrt()
                    + egt_offset(x.lambda, k.rich)
                    + 60. * flag(x.plugs == 1.)
                    + 80. * flag(i.mags == 4.)
            } else if s.rpm > 50. {
                oat.max((x.cht + oat) / 2.)
            } else {
                oat
            };
            x.egt = approach(x.egt, egt, dt, if firing { 3. } else { 12. / i.thermal });
            let heat = if firing {
                k.chtRise * load.powf(0.6) * head_heat(x.lambda, k.lambdaBestPower, k.rich)
            } else {
                0.
            };
            let cool = air * x.coolingTrim;
            x.cht = approach(x.cht, oat + heat / cool, thermal, k.chtTau / cool);
            let side = usize::from(x.left == 0.);
            bank[side] += x.egt;
            count[side] += 1.;
        }
        let mut bearings = 0.;
        if t.count > 0. {
            let (l, r) = (bank[0] / count[0], bank[1] / count[1]);
            let target = |a: f64, b: f64| {
                oat + ((1. - k.titCrossover) * a + k.titCrossover * b - oat) * k.titGain
                    + k.titOffsetF
            };
            s.titL = approach(s.titL, target(l, r), dt, k.titTauS);
            s.titR = approach(s.titR, target(r, l), dt, k.titTauS);
            let over = |prev: f64, f: f64| if f > k.titLimit { prev + dt } else { 0. };
            s.titOverS = over(s.titOverS, s.titL.max(s.titR));
            s.overL = over(s.overL, s.titL);
            s.overR = over(s.overR, s.titR);
            let leaks = i.oilLeak + i.failedL + i.failedR;
            if leaks > 0. && s.oilP > 0.5 {
                s.oilLossQt = i.oilQt.min(s.oilLossQt + t.leakQtPerMin * leaks / 60. * dt);
            }
            bearings = [s.turboL, s.turboR]
                .iter()
                .map(|n| t.bearingHeatK * HP_W * (n / t.rpmRef).powi(2))
                .sum();
        }
        s.coolerValve = ((s.oilT - (k.thermostatF - 25.)) / 25.).clamp(0.15, 1.);
        let heat = |fric: f64, gross: f64| (0.35 * fric + 0.04 * (gross + fric)) * HP_W;
        let ua_ref = heat(self.friction(k.ratedRpm, 1.), k.ratedGross) / k.oilRise;
        let ua = ua_ref * (oil * (0.25 + 0.75 * s.coolerValve)).max(0.05);
        s.oilT = approach(
            s.oilT,
            oat + (heat(s.frictionHp, s.gross) + bearings) / ua,
            thermal,
            k.oilTau * ua_ref / ua,
        );
        s.coolerBtu = if s.rpm > 0. {
            ua_ref * oil * 0.75 * s.coolerValve * (s.oilT - oat).max(0.) * 0.056869
        } else {
            0.
        };
        let mut pressure = if s.rpm > 0. {
            k.oilPressPerRpm * (s.rpm / 1000.).powf(0.7) * visc.sqrt()
        } else {
            0.
        };
        if pressure > k.oilRelief {
            pressure = k.oilRelief + (pressure - k.oilRelief) * 0.12;
        }
        let sump = unit(((i.oilQt - s.oilLossQt).max(0.) - k.bare) / (k.covered - k.bare));
        if sump < 1. {
            pressure *= sump * (0.85 + 0.15 * (s.t * 7.).sin());
        }
        if t.count > 0. {
            pressure = (pressure - t.bleedPsi * unit(s.rpm / k.ratedRpm)).max(0.);
        }
        s.oilP = approach(s.oilP, pressure, dt, 0.4);
        if k.leanLimit.is_finite() {
            let above = (s.map * 10.).round() / 10. > k.leanLimit;
            s.leanOverS = if s.running != 0. && i.mixture < 0.99 {
                (s.leanOverS + if above { dt } else { -dt }).clamp(0., 3.)
            } else {
                0.
            };
            if s.leanOverS == 3. || s.leanOverS == 0. {
                s.leanOver = flag(s.leanOverS == 3.);
            }
        }
    }
}
