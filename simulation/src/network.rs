//! Power sources and load balances. The host maps breaker names to the
//! published bus topology. Excitation latches belong to the runtime.
use super::{flag, unit};
fn round(x: f64) -> f64 {
    let n = x.floor();
    if x - n >= 0.5 {
        n + 1.
    } else {
        n
    }
}
fn tenth(x: f64) -> f64 {
    round(x * 10.) / 10.
}

record!(CirrusSupply {
    turbo,
    enabled1,
    enabled2,
    previous1,
    previous2,
    bat1,
    bat2,
    bat1Fail,
    bat2Breaker,
    essential,
    minutes,
    v1,
    v2
});
record!(CirrusBuses {
    mdb1,
    mdb2,
    edb,
    ess1,
    ess2,
    conv,
    alt1,
    alt2,
    bat1ok,
    bat2ok,
    bat1Dead,
    bat2Dead,
    bat1Charging,
    bat2Charging,
    bat2Supplying,
    a1,
    a2,
    b1
});
pub(super) fn cirrus(mut data: &mut [f64]) -> Option<()> {
    let b = CirrusBuses::take(&mut data)?;
    let i = CirrusSupply::take(&mut data)?;
    let turbo = i.turbo != 0.;
    let e1 = i.enabled1 != 0.;
    let e2 = i.enabled2 != 0.;
    let bat1 = i.bat1 != 0.;
    let bat2 = i.bat2 != 0.;
    let ess = i.essential != 0.;
    // SR22T POH 7-47, 7-49, 7-53, 3-17. An energized field sustains itself.
    // Check depletion before new excitation can mask a dead battery.
    let (a1, a2, d1, d2) = if turbo {
        let h1 = e1 && i.previous1 != 0.;
        let h2 = e2 && i.previous2 != 0.;
        let ok = bat1 && i.bat1Fail == 0.;
        let dead = !h1 && !h2 && !ok && i.minutes >= 30.;
        let first = e1 && (h1 || ok);
        (
            first,
            e2 && (h2 || ok || first || (bat2 && !dead && i.bat2Breaker != 0. && ess)),
            i.bat1Fail != 0.,
            dead,
        )
    } else {
        let first = e1 && bat1;
        let second = e2 && (bat1 || bat2);
        (
            first,
            second,
            i.bat1Fail != 0. || (!first && i.minutes >= if second { 30. } else { 15. }),
            // POH 3-13: BAT 2 alone lasts about 30 min, counted from when BAT 1 stops carrying the load.
            !first && !second && i.minutes >= 30. + 15. * flag(bat1 && i.bat1Fail == 0.),
        )
    };
    let ok1 = bat1 && !d1;
    let ok2 = bat2 && !d2 && i.bat2Breaker != 0.;
    // SR20 POH Fig 7-10. BAT 2 can feed EDB back through ESSENTIAL POWER.
    let main1 = (i.v1 * flag(a1)).max(24.3 * flag(ok1));
    let main2 = (i.v2 * flag(a2)).max(main1 - 0.7);
    let aux = 24.2 * flag(ok2);
    let edb = (main1.max(main2) - 0.7).max(aux * flag(ess));
    let ess1 = (edb * flag(ess)).max(aux);
    let precision = if turbo { 100. } else { 10. };
    let r = |v: f64| round(v * precision) / precision;
    b.mdb1 = r(main1);
    b.mdb2 = r(main2);
    b.edb = r(edb);
    b.ess1 = r(ess1);
    b.ess2 = r(edb);
    // SR20 Fig 7-10: BAT 1 ahead of its relay sees the charging voltage while ALT 1 charges it.
    b.conv = if d1 {
        0.
    } else if !turbo && a1 && ok1 {
        r(main1)
    } else {
        24.4
    };
    b.alt1 = flag(a1);
    b.alt2 = flag(a2);
    b.bat1ok = flag(ok1);
    b.bat2ok = flag(ok2);
    b.bat1Dead = flag(d1);
    b.bat2Dead = flag(d2);
    b.bat1Charging = flag(ok1 && main1 > 26.);
    b.bat2Charging = flag(ok2 && ess1 > 26.);
    b.bat2Supplying = flag(ok2 && ess1 < 26.);
    b.a1 = if !a1 {
        0.
    } else if a2 {
        23.
    } else {
        36.
    };
    b.a2 = if !a2 {
        0.
    } else if a1 {
        13.
    } else {
        22.
    };
    b.b1 = if !ok1 {
        0.
    } else if a1 {
        1.
    } else if a2 {
        -14.
    } else {
        -36.
    };
    Some(())
}

record!(NavSupply {
    rpm,
    wasOn,
    altAmps,
    socMain,
    socStby,
    bat,
    ext,
    alt,
    batFail,
    altFail,
    ov,
    ovSense,
    weak,
    test,
    arm,
    e1,
    e2,
    av1,
    av2,
    field
});
record!(NavPower {
    E1,
    E2,
    XF,
    ESS,
    AV1,
    AV2,
    node,
    mBatt,
    sBatt,
    altAmps,
    load,
    altOn,
    stbyOnline,
    testLamp,
    lowVolts,
    highVolts,
    acuTrip
});
record!(Breaker {
    bus,
    closed,
    load,
    powered
});
pub(super) fn nav(mut data: &mut [f64]) -> Option<()> {
    let b = NavPower::take(&mut data)?;
    let i = NavSupply::take(&mut data)?;
    let count = data.len() / 4;
    let breakers = Breaker::take_many(&mut data, count)?;
    if !data.is_empty() || breakers.iter().any(|c| !(0.0..6.0).contains(&c.bus)) {
        return None;
    }
    let relay = i.bat != 0.;
    let bat = if i.batFail != 0. {
        0.
    } else if i.socMain > 0.1 {
        23. + 2.2 * ((i.socMain - 0.1) / 0.9)
    } else {
        23. * (i.socMain.max(0.) / 0.1).sqrt()
    };
    let standby = if i.socStby <= 0.002 {
        0.
    } else {
        20.4 + 4.7 * i.socStby.powf(0.35) - i.weak * 2.
    };
    let source = bat.max(i.ext * 28.);
    let set = if i.ov != 0. { 33.6 } else { 28. };
    let buses = |node: f64| {
        let a = node * i.e1;
        let b = node * i.e2;
        let cross = if a.max(b) > 0. { a.max(b) - 0.25 } else { 0. };
        [a, b, cross, cross, a * i.av1, b * i.av2]
    };
    let online = |c: &Breaker, v: &[f64; 6]| c.closed != 0. && v[c.bus as usize] >= 16.;
    let sum = |v: &[f64; 6]| {
        let mut total = 0.;
        let mut essential = 0.;
        for c in breakers.iter().filter(|c| online(c, v)) {
            total += c.load;
            if c.bus == 3. {
                essential += c.load;
            }
        }
        (total, essential)
    };
    // C172S and C182T Fig 7-7. Solve nominal demand first, then repeat
    // with voltage sag, current limiting and standby transfer (POH 3-17, 3-19).
    let sustain = i.altFail == 0. && (i.rpm > 1500. || (i.wasOn != 0. && i.rpm > 500.));
    let field =
        relay && i.alt != 0. && i.field != 0. && buses(source.max(set * flag(sustain)))[2] >= 16.;
    let cap = i.altAmps * unit((i.rpm - 550.) / 1100.);
    let can = field && i.altFail == 0. && i.rpm > 500. && (source > 8. || sustain);
    let nominal = sum(&buses(if relay {
        source.max(set * flag(can))
    } else {
        0.
    }))
    .0;
    let alt = can && cap >= nominal;
    let terminal = (bat - 0.12 * nominal.min(25.)).max(0.);
    let node = if relay {
        (28. * i.ext).max(if alt { set } else { terminal })
    } else {
        0.
    };
    let mut v = buses(node);
    let backup = i.arm != 0. && standby > 0. && v[3] < 20.;
    if backup {
        v[3] = standby;
    }
    let (load, ess) = sum(&v);
    let main = load - if backup { ess } else { 0. };
    let mut charge = if relay && i.batFail == 0. {
        (0.4 + 26. * (1. - i.socMain).powf(1.6)).min(14.)
    } else {
        0.
    };
    if alt && charge > 0. {
        charge += (set - 28.5).max(0.) * 8.5;
    }
    let mut aux = if i.arm != 0. && !backup && v[3] > standby {
        (0.08 + 3. * (1. - i.socStby).powf(1.5)).min(1.2)
    } else {
        0.
    };
    let mut amps = 0.;
    let current = if alt {
        let spare = (cap - main).max(0.);
        aux = aux.min(spare);
        let current = charge.min(spare - aux);
        amps = main + current + aux;
        current
    } else if relay && i.ext != 0. {
        charge
    } else if relay && bat > 0. {
        -(main + aux)
    } else {
        0.
    };
    for c in breakers {
        c.powered = flag(online(c, &v));
    }
    [b.E1, b.E2, b.XF, b.ESS, b.AV1, b.AV2] = v.map(tenth);
    b.node = tenth(node);
    b.mBatt = tenth(current);
    b.sBatt = tenth(if backup { -ess } else { aux });
    b.altAmps = tenth(amps);
    b.load = tenth(load);
    b.altOn = flag(alt);
    b.stbyOnline = flag(backup);
    b.testLamp = flag(i.test != 0. && i.weak == 0. && i.socStby > 0.55);
    b.lowVolts = flag(if node > 0. { node < 24.5 } else { backup });
    b.highVolts = flag(v[0].max(v[1]).max(v[3]) > 32.);
    b.acuTrip = flag(alt && set > 31.75 && i.ovSense == 0.);
    Some(())
}

record!(DiamondSupply {
    capacity,
    usedAh,
    external,
    bat,
    batFail,
    batBreaker,
    tie,
    essBus,
    master,
    excited,
    enabled,
    altBreaker,
    avionics
});
record!(DiamondBuses {
    bar,
    batOk,
    batDead,
    altOn,
    altFeed,
    essAlt,
    essBat,
    essOn,
    mainOn,
    avOn,
    mstr,
    tieClosed,
    batCharging
});
record!(DiamondLoads {
    ess,
    main,
    av,
    recharge
});
record!(DiamondMeters {
    ess,
    main,
    av,
    batFrac,
    amps,
    load,
    endurance,
    batLoad
});
pub(super) fn diamond(mut data: &mut [f64]) -> Option<()> {
    let b = DiamondBuses::take(&mut data)?;
    let i = DiamondSupply::take(&mut data)?;
    let bat = i.bat != 0. && i.batFail == 0.;
    let ext = i.external != 0.;
    let charging = bat && i.usedAh < i.capacity;
    let bar = charging || ext;
    let ess = bar && i.batBreaker != 0.;
    let tie = i.tie != 0.;
    let master = i.master != 0.;
    let main = ess && tie && !(i.essBus != 0. && master);
    let field = main || (i.excited != 0. && i.altBreaker != 0.);
    let alt = i.enabled != 0. && field;
    let feed = alt && i.altBreaker != 0.;
    let bypass = feed && tie;
    let on = ess || bypass;
    let mstr = on && master;
    let closed = !(i.essBus != 0. && mstr);
    let main_on = feed || (ess && tie && closed);
    b.bar = flag(bar);
    b.batOk = flag(charging);
    b.batDead = flag(bat && !charging);
    b.altOn = flag(alt);
    b.altFeed = flag(feed);
    b.essAlt = flag(bypass);
    b.essBat = flag(ess);
    b.mstr = flag(mstr);
    b.tieClosed = flag(closed);
    b.essOn = flag(on);
    b.mainOn = flag(main_on);
    b.avOn = flag(main_on && i.avionics != 0. && master);
    b.batCharging = flag(bat && i.batBreaker != 0. && (bypass || ext));
    if data.is_empty() {
        return Some(());
    }
    let l = DiamondLoads::take(&mut data)?;
    let m = DiamondMeters::take(&mut data)?;
    let load = if ess && !bypass && !ext {
        l.ess + if main_on && !feed { l.main + l.av } else { 0. }
    } else {
        0.
    };
    let frac = (i.usedAh / i.capacity).min(1.);
    let ess_v = if !on {
        0.
    } else if bypass && !closed {
        28. - 0.7
    } else if bypass || ext {
        28.
    } else {
        24.8 - 2.6 * frac
    };
    let main_v = if !main_on {
        0.
    } else if feed {
        28.
    } else {
        ess_v
    };
    let recharge = if b.batCharging != 0. && bypass {
        if i.usedAh > 0. {
            l.recharge
        } else {
            1.5
        }
    } else {
        0.
    };
    m.ess = tenth(ess_v);
    m.main = tenth(main_v);
    m.av = m.main * b.avOn;
    m.batFrac = frac;
    m.amps = if feed {
        round(l.main + l.av + if bypass { l.ess } else { 0. } + recharge)
    } else {
        0.
    };
    m.load = tenth(l.ess + l.main + l.av);
    m.endurance = if load > 0. {
        round((i.capacity - i.usedAh) / load * 60.)
    } else {
        0.
    };
    m.batLoad = tenth(load);
    Some(())
}

record!(MooneySupply {
    bat,
    available,
    excitation,
    excited,
    field,
    enabled,
    minutes,
    capacity,
    load
});
record!(MooneyMeters {
    bus,
    genOn,
    batOk,
    batDead,
    batFrac,
    amps,
    load,
    batLoad,
    endurance
});
pub(super) fn mooney(mut data: &mut [f64]) -> Option<()> {
    let m = MooneyMeters::take(&mut data)?;
    let i = MooneySupply::take(&mut data)?;
    let bat = i.bat != 0. && i.available != 0.;
    let field = i.field != 0. && ((i.excitation != 0. && bat) || i.excited != 0.);
    let alt = i.enabled != 0. && field;
    let load = if bat && !alt { i.load } else { 0. };
    let endurance = i.capacity / load.max(1.) * 60.;
    let frac = if bat && !alt {
        (i.minutes / endurance).min(1.)
    } else {
        0.
    };
    m.bus = if alt {
        14.
    } else if bat {
        tenth(12.6 - 1.8 * frac)
    } else {
        0.
    };
    m.genOn = flag(alt);
    m.batOk = flag(bat);
    m.batDead = flag(i.bat != 0. && !bat);
    m.batFrac = frac;
    m.amps = if alt && bat {
        if i.minutes > 0. {
            8.
        } else {
            2.
        }
    } else {
        round(-load)
    };
    m.load = tenth(i.load);
    m.batLoad = tenth(load);
    m.endurance = round(endurance);
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;
    /// SR20 with both alternators off the line unless `alt1`; returns (BAT 2 dead, CONV volts).
    fn sr20(alt1: f64, bat1: f64, minutes: f64) -> (f64, f64) {
        let mut data = [0.; 31];
        data[18..].copy_from_slice(&[
            0., alt1, 0., 0., 0., bat1, 1., 0., 1., 1., minutes, 28., 28.7,
        ]);
        cirrus(&mut data).unwrap();
        (data[11], data[5])
    }
    #[test]
    fn sr20_battery_two_lasts_thirty_minutes_after_battery_one() {
        assert_eq!(sr20(0., 1., 44.9).0, 0.);
        assert_eq!(sr20(0., 1., 45.).0, 1.);
        assert_eq!(sr20(0., 0., 29.9).0, 0.);
        assert_eq!(sr20(0., 0., 30.).0, 1.);
    }
    #[test]
    fn sr20_convenience_bus_sees_the_charging_voltage() {
        assert_eq!(sr20(1., 1., 0.).1, 28.);
        assert_eq!(sr20(0., 1., 0.).1, 24.4);
        assert_eq!(sr20(0., 1., 20.).1, 0.);
    }
}
