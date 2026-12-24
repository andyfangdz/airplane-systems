//! Stateless numerical kernels. The caller owns every timer, latch and cylinder.
//! The same contiguous 64-bit records are passed by the native and Wasm hosts.
use std::f64::consts::PI;

const HP_W: f64 = 745.6999;
const KT: f64 = 0.514444;
const RHO: f64 = 1.225;

fn unit(x: f64) -> f64 {
    x.clamp(0., 1.)
}
fn flag(v: bool) -> f64 {
    if v {
        1.
    } else {
        0.
    }
}
fn approach(x: f64, target: f64, dt: f64, tau: f64) -> f64 {
    x + (target - x) * (1. - (-dt / tau).exp())
}
fn bisect(mut lo: f64, mut hi: f64, n: usize, below: impl Fn(f64) -> bool) -> f64 {
    for _ in 0..n {
        let x = (lo + hi) / 2.;
        if below(x) {
            lo = x;
        } else {
            hi = x;
        }
    }
    (lo + hi) / 2.
}
fn prop_torque(beta: f64, v: f64, rpm: f64, d: f64, rho: f64) -> f64 {
    let n = rpm.max(0.) / 60.;
    if n < 0.02 {
        return 0.;
    }
    let alpha = beta - v.atan2(0.75 * PI * n * d) / (PI / 180.);
    let cp = if alpha < -6. {
        0.012 + 0.0045 * alpha
    } else {
        (0.012 + 0.0045 * alpha.clamp(-6., 18.) + 0.002 * (alpha - 16.).max(0.)).max(0.004)
    };
    cp * rho * n.powi(3) * d.powi(5) / (2. * PI * n)
}

// Only arrays of f64 are valid record members. Field order is also read by
// build.mjs to generate the corresponding named host-side layouts.
macro_rules! record {
    ($name:ident { $($field:ident),+ $(,)? }) => {
        #[repr(C)]
        #[allow(non_snake_case)]
        struct $name { $( $field: f64 ),+ }
        impl $name {
            #[allow(dead_code)] // Repeated records only use take_many.
            fn take<'a>(data: &mut &'a mut [f64]) -> Option<&'a mut Self> {
                Self::take_many(data, 1)?.first_mut()
            }
            fn take_many<'a>(data: &mut &'a mut [f64], n: usize) -> Option<&'a mut [Self]> {
                let words = (std::mem::size_of::<Self>()/8).checked_mul(n)?;
                let (record, tail) = std::mem::take(data).split_at_mut_checked(words)?;
                *data=tail;
                // SAFETY: repr(C) of only f64s has exactly this size, alignment
                // and bit validity. split_at_mut gives this borrow exclusive use.
                Some(unsafe {std::slice::from_raw_parts_mut(record.as_mut_ptr().cast::<Self>(),n)})
            }
        }
    }
}
mod aircraft;
mod autopilot;
mod components;
mod engine;
mod flight;
mod gdu;
mod network;
mod pitot;

const CAPACITY: usize = 4096;
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn scratch() -> *mut f64 {
    static mut WORDS: [f64; CAPACITY] = [0.; CAPACITY];
    std::ptr::addr_of_mut!(WORDS).cast()
}

/// # Safety
/// The host must exclusively lend `count` aligned, initialized doubles for this call.
/// No reference or pointer into the caller's memory is retained.
#[no_mangle]
pub unsafe extern "C" fn airplane_sim(op: u32, ptr: *mut f64, count: usize) -> i32 {
    if ptr.is_null() || !ptr.is_aligned() || count == 0 || count > CAPACITY {
        return 0;
    }
    let data = unsafe { std::slice::from_raw_parts_mut(ptr, count) };
    match op {
        1 => engine::step(data),
        2 => components::bench(data),
        3 => components::governor(data),
        4 => components::ignition(data),
        5 => pitot::step(data),
        6 => flight::fly(data),
        7 => flight::pattern(data),
        8 => flight::replay(data),
        9 => aircraft::cessna(data),
        10 => aircraft::cirrus(data),
        11 => aircraft::battery(data),
        12 => aircraft::lycoming(data),
        13 => aircraft::resources(data),
        14 => flight::guidance(data),
        15 => network::cirrus(data),
        16 => network::nav(data),
        17 => network::diamond(data),
        18 => network::mooney(data),
        19 => components::primer(data),
        20 => flight::servos(data),
        21 => flight::pc(data),
        22 => aircraft::diamond(data),
        23 => autopilot::gfc(data),
        24 => autopilot::kap(data),
        _ => None,
    }
    .is_some() as i32
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_frames_are_rejected() {
        let mut data = [0.; 3];
        unsafe {
            assert_eq!(airplane_sim(1, std::ptr::null_mut(), 3), 0);
            assert_eq!(airplane_sim(1, data.as_mut_ptr(), 3), 0);
            assert_eq!(airplane_sim(999, data.as_mut_ptr(), 3), 0);
        }
    }
}
