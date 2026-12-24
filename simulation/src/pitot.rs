//! C172S pitot/static bench. Pressure nodes in Pa, conductances in 1/s.
//! Calibration rows come from both sheets of POH Figure 5-1.
use super::*;
const FT: f64 = 0.3048;
const P0: f64 = 101325.;
const INHG: f64 = 3386.389;
const R: f64 = 287.05;
const LAPSE: f64 = 0.0065;
const G: f64 = 9.80665;
const T: f64 = 288.15;
const EXP: f64 = G / (R * LAPSE);
fn sound(t: f64) -> f64 {
    (1.4 * R * t).sqrt()
}
fn qc(kt: f64) -> f64 {
    P0 * ((1. + 0.2 * (kt.max(0.) / (sound(T) / KT)).powi(2)).powf(3.5) - 1.)
}
fn speed(q: f64, p: f64, temp: f64) -> f64 {
    (5. * ((q / p + 1.).powf(2. / 7.) - 1.)).sqrt() * sound(temp) / KT
}
fn altitude(p: f64, setting: f64) -> f64 {
    T / LAPSE * (1. - (p.max(1.) / (setting * INHG)).powf(1. / EXP)) / FT
}
fn pa(p: f64) -> f64 {
    altitude(p, P0 / INHG)
}
fn lag(x: f64, to: f64, dt: f64, tau: f64) -> f64 {
    if dt == 0. {
        to
    } else {
        x + (to - x) * (dt / tau).min(1.)
    }
}
fn node(p: f64, links: &[(f64, f64)], dt: f64) -> f64 {
    let g = links.iter().map(|x| x.0).sum::<f64>();
    let gp = links.iter().map(|x| x.0 * x.1).sum::<f64>();
    if dt != 0. {
        (p + dt * gp) / (1. + dt * g)
    } else if g > 0. {
        gp / g
    } else {
        p
    }
}
fn cp(rows: &[f64], kt: f64) -> f64 {
    let value = |p: &[f64]| 1. - qc(p[0]) / qc(p[1]);
    if kt <= rows[1] {
        return value(rows);
    }
    for pts in rows.windows(4).step_by(2) {
        if kt <= pts[3] {
            let a = value(pts);
            return a + (kt - pts[1]) / (pts[3] - pts[1]) * (value(&pts[2..]) - a);
        }
    }
    value(&rows[rows.len() - 2..])
}
record!(Pitot {
    t,
    h,
    vs,
    kcas,
    ktas,
    oat,
    pa,
    pInf,
    pt,
    portL,
    portR,
    cabin,
    pitot,
    stat,
    vsiCase,
    heat,
    headC,
    iceRam,
    iceDrain,
    waterIce,
    ias,
    alt,
    vsi,
    modeC,
    vsiPegged,
    testAlt,
    testKt
});
record!(AirData {
    valid,
    ias,
    tas,
    alt,
    vs,
    iasTrend,
    pa
});
record!(Flows {
    ram,
    drain,
    pitotLeak,
    testPitot,
    portL,
    portR,
    alt,
    leak,
    testStatic,
    vsi,
    glass
});
record!(Leak {
    t0,
    alt0,
    ias0,
    testFt,
    staticFt,
    altLoss,
    iasLoss,
    done
});
record!(PitotInput {
    dt,
    kcas,
    alt,
    rate,
    slip,
    paired,
    six,
    test,
    sealed,
    testAlt,
    testKt,
    altStatic,
    ventsOpen,
    heatAir,
    pitotHeat,
    kollsman,
    baro,
    qnh,
    isaDev,
    moisture,
    ram,
    drain,
    portL,
    portR,
    pitotLeak,
    heater,
    vsiGlass,
    water,
    adc,
    leakG
});
record!(PitotConfig {
    tauRam,
    drainRatio,
    tauPort,
    tauAlt,
    tauVsi,
    vsiCase,
    glass,
    pitotLeakTau,
    min,
    max,
    periodS,
    freezeS,
    thawS,
    asi,
    alt,
    vsi,
    slipCp,
    vents,
    heatOff,
    rate,
    drainAfter,
    drainRate,
    heatRiseC,
    heaterTau,
    meltPerDegS,
    ktPerS,
    vsTau,
    levelOff,
    liftOffKcas,
    ftPerMin,
    testRate,
    testTau,
    adcTau,
    adcVs,
    trendTau,
    vsiStop,
    modeCft,
    leakTime,
    normal
});

impl Pitot {
    fn fly(&mut self, m: &PitotConfig, i: &PitotInput) {
        if i.test != 0. {
            self.kcas = 0.;
            self.vs = 0.;
            return;
        }
        let limit = m.ktPerS * i.dt;
        self.kcas += (i.kcas - self.kcas).clamp(-limit, limit);
        let rate = i.rate.abs();
        let cmd = if self.h <= 0. && self.kcas < m.liftOffKcas {
            0.
        } else {
            ((i.alt - self.h) * m.levelOff).clamp(-rate, rate)
        };
        self.vs = lag(self.vs, cmd, i.dt, m.vsTau);
        self.h = (self.h + self.vs / 60. * i.dt).max(0.);
        if self.h == 0. {
            self.vs = self.vs.max(0.);
        }
    }
    fn ice(&mut self, m: &PitotConfig, i: &PitotInput) {
        let dt = i.dt;
        self.heat = lag(
            self.heat,
            i.pitotHeat * (1. - i.heater) * (1. - i.test),
            dt,
            m.heaterTau,
        );
        self.headC = self.oat + m.heatRiseC * self.heat;
        if self.headC <= 0. && i.moisture != 0. && self.ktas > 30. {
            let r = m.rate * (self.ktas / 100.) * dt;
            self.iceRam = (self.iceRam + r).min(1.);
            if self.iceRam > m.drainAfter {
                self.iceDrain = (self.iceDrain + r * m.drainRate).min(1.);
            }
        } else if self.headC > 0. {
            let melt = self.headC * m.meltPerDegS * dt;
            self.iceRam = (self.iceRam - melt).max(0.);
            self.iceDrain = (self.iceDrain - melt).max(0.);
        }
        self.waterIce = if i.water == 0. {
            0.
        } else {
            unit(
                self.waterIce
                    + if self.oat <= 0. {
                        dt / m.freezeS
                    } else {
                        -dt / m.thawS
                    },
            )
        };
    }
    fn test_set(&mut self, l: &mut Leak, m: &PitotConfig, i: &PitotInput) {
        if i.test != 0. && i.sealed != 0. {
            if l.t0.is_nan() {
                l.t0 = self.t;
                l.alt0 = self.alt;
                l.ias0 = self.ias;
                l.testFt = self.testAlt;
                l.staticFt = pa(self.stat) - self.pa;
                l.done = 0.;
            }
            if l.done == 0. {
                l.altLoss = l.alt0 - self.alt;
                l.iasLoss = l.ias0 - self.ias;
                l.done = flag(self.t - l.t0 >= m.leakTime - 1e-9);
            }
        } else {
            l.t0 = f64::NAN;
            if i.test == 0. {
                self.testAlt = 0.;
                self.testKt = 0.;
                return;
            }
            let alt = m.ftPerMin / 60. * i.dt;
            let kt = m.testRate * i.dt;
            self.testAlt += (i.testAlt - self.testAlt).clamp(-alt, alt);
            self.testKt += (i.testKt - self.testKt).clamp(-kt, kt);
        }
    }
    fn network(&mut self, fl: &mut Flows, m: &PitotConfig, i: &PitotInput, local: f64) {
        let dt = i.dt;
        let ram = (1. - i.ram) * (1. - self.iceRam).powi(2);
        let drain = (1. - i.drain) * (1. - self.iceDrain).powi(2);
        let test = i.test * (1. - i.sealed);
        let ps = P0 * (1. - LAPSE * (self.pa + self.testAlt) * FT / T).powf(EXP);
        let pitot = [
            ((1. - i.test) * (1. / m.tauRam) * ram, self.pt),
            (
                (1. - i.test) * (1. / m.tauRam) * m.drainRatio * drain,
                local,
            ),
            (i.pitotLeak / m.pitotLeakTau, self.cabin),
            (
                test * (ram + m.drainRatio * drain) / m.testTau,
                ps + qc(self.testKt),
            ),
        ];
        let a = 2. * PI * self.t / m.periodS;
        let water = if i.water != 0. {
            (m.min + (m.max - m.min) * (0.5 + 0.5 * (a + 1.7 * (a * 2.7).sin()).sin()))
                * (1. - self.waterIce)
        } else {
            1.
        };
        let g = (1. - i.altStatic) * water / m.tauPort / (1. + i.paired);
        let gv = i.six * m.vsiCase / m.tauVsi;
        let glass = i.vsiGlass * m.glass * gv;
        let reach = ((1. - i.portL) + i.paired * (1. - i.portR)) / (1. + i.paired) * water;
        let stat = [
            ((1. - i.test) * (1. - i.portL) * g, self.portL),
            ((1. - i.test) * i.paired * (1. - i.portR) * g, self.portR),
            (i.altStatic / m.tauAlt, self.cabin),
            (i.leakG, self.cabin),
            (test * (1. - i.altStatic) * reach / m.testTau, ps),
            (gv, self.vsiCase),
        ];
        self.pitot = node(self.pitot, &pitot, dt);
        if dt == 0. {
            self.stat = node(self.stat, &stat[..5], 0.);
            self.vsiCase = self.stat;
            return;
        }
        self.stat = node(self.stat, &stat, dt);
        self.vsiCase = node(
            self.vsiCase,
            &[(gv / m.vsiCase, self.stat), (glass / m.vsiCase, self.cabin)],
            dt,
        );
        [fl.ram, fl.drain, fl.pitotLeak, fl.testPitot] = pitot.map(|(g, p)| g * (p - self.pitot));
        [fl.portL, fl.portR, fl.alt, fl.leak, fl.testStatic, _] =
            stat.map(|(g, p)| g * (p - self.stat));
        fl.vsi = gv / m.vsiCase * (self.stat - self.vsiCase);
        fl.glass = glass / m.vsiCase * (self.cabin - self.vsiCase);
        if i.six == 0. {
            self.vsiCase = self.stat;
        }
    }
    fn instruments(&mut self, adc: &mut AirData, m: &PitotConfig, i: &PitotInput) {
        let dt = i.dt;
        let pressure = pa(self.stat);
        let rho = self.stat / (R * (T - LAPSE * pressure * FT));
        let vsi = (self.vsiCase - self.stat) / (m.tauVsi * rho * G) * (60. / FT);
        let air = if self.pitot > self.stat {
            speed(self.pitot - self.stat, P0, T)
        } else {
            0.
        };
        self.ias = lag(self.ias, air, dt, m.asi);
        self.alt = lag(self.alt, altitude(self.stat, i.kollsman), dt, m.alt);
        self.vsiPegged = flag(vsi.abs() > m.vsiStop);
        self.vsi = lag(self.vsi, vsi.clamp(-m.vsiStop, m.vsiStop), dt, m.vsi);
        self.modeC = (pressure / m.modeCft + 0.5).floor() * m.modeCft;
        adc.valid = (1. - i.six) * (1. - i.adc);
        let before = adc.ias;
        adc.ias = lag(adc.ias, air, dt, m.adcTau);
        adc.alt = lag(adc.alt, altitude(self.stat, i.baro), dt, m.adcTau);
        adc.vs = if dt == 0. {
            0.
        } else {
            lag(adc.vs, (pressure - adc.pa) / dt * 60., dt, m.adcVs)
        };
        adc.iasTrend = if dt == 0. {
            0.
        } else {
            lag(adc.iasTrend, (adc.ias - before) / dt * 6., dt, m.trendTau)
        };
        adc.pa = pressure;
        adc.tas = speed(qc(adc.ias), self.stat, self.oat + 273.15);
    }
}
pub(super) fn step(mut data: &mut [f64]) -> Option<()> {
    let s = Pitot::take(&mut data)?;
    let adc = AirData::take(&mut data)?;
    let fl = Flows::take(&mut data)?;
    let l = Leak::take(&mut data)?;
    let i = PitotInput::take(&mut data)?;
    let m = PitotConfig::take(&mut data)?;
    let (a, b) = data.split_at_checked(m.normal as usize)?;
    if a.len() < 2 || b.len() < 2 {
        return None;
    }
    let moving = i.dt > 0.;
    s.t += i.dt;
    if moving {
        s.fly(m, i);
    }
    let temp = T + i.isaDev - LAPSE * s.h * FT;
    s.pInf = i.qnh * INHG * (temp / (T + i.isaDev)).powf(EXP);
    let q = qc(s.kcas);
    let share = m.drainRatio / (1. + m.drainRatio);
    let at = |c: f64| 1. - (1. - c) / (1. - share);
    let normal = at(cp(a, s.kcas));
    let alt = at(cp(b, s.kcas));
    let local = s.pInf + q * normal;
    let slip = m.slipCp * i.slip.clamp(-30., 30.) * q;
    s.pt = s.pInf + q;
    s.portL = local + slip;
    s.portR = local - slip;
    s.cabin = s.pInf
        + q * (normal
            + (1. + i.ventsOpen * m.vents + (1. - i.heatAir) * m.heatOff) * (alt - normal));
    s.oat = temp - 273.15;
    s.pa = pa(s.pInf);
    s.ktas = speed(q, s.pInf, temp);
    if moving {
        s.ice(m, i);
        s.test_set(l, m, i);
    }
    s.network(fl, m, i, local);
    s.instruments(adc, m, i);
    Some(())
}
