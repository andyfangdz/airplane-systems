# Shared Rust simulation

The same Rust crate runs in the browser as WebAssembly and on Apple platforms as a native static library. Engine data, published chart points and per-installation calibration still come from the repository's model definitions. Change those values in the existing aircraft or engine source and retain the associated POH, AFM, maintenance manual or chart reference.

## Build and test

Ordinary website development uses the checked-in module. To edit Rust, install a recent stable Rust toolchain with rustup. The migration used Rust 1.96.0. From the repository root, run

```sh
rustup target add wasm32-unknown-unknown
(cd simulation && cargo fmt && cargo clippy --all-targets -- -D warnings && cargo test --locked)
npm run sim:build
npm run sim:check
npm run check
npm run build
```

Commit both generated TypeScript files with changes to Rust. The build reads the Rust declarations, generates the operation numbers and record field order, compiles the crate and rejects WebAssembly with host imports. The freshness check verifies the source digest, layout, binary digest and module validity without needing Cargo. It does not rebuild the binary. The generated module is inline so the offline pack, Node tests, server rendering and client all get the same bytes without a second network request. Browsers need WebAssembly support.

The renderer uses Serde and serde_json to decode variable-length display inputs. Fetch dependencies once with `cargo fetch --locked --manifest-path simulation/Cargo.toml` before building offline. For Apple builds, follow [the native build instructions](../ios/README.md). Run `npm run ios:build` after rebuilding the browser module. This prepares the offline assets and settled engine records. Xcode checks that the source digest and exported layout agree, then compiles the native library from source for its requested architectures. No Rust compiler or network access is needed at application runtime.

## Ownership and boundaries

| Module                                           | Calculations                                                                                                                                                                     |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/engine.rs`                                  | Four-stroke integration for the five engine studies, induction, performance tables, mixture, ignition, fuel distribution, oil, temperatures, propeller and turbocharger dynamics |
| `src/components.rs` and `src/pitot.rs`           | Cylinder bench, governor, SureFly timing, primer strokes, pitot-static pressure network and instruments                                                                          |
| `src/aircraft.rs`                                | The six aircraft powerplant teaching models, priming, starting, starvation, rotation, thermal response and related resource, warning and actuator timers                         |
| `src/network.rs`                                 | Electrical sources, excitation, bus voltages, standby transfer, current and battery calculations                                                                                 |
| `src/flight.rs`                                  | Flight dynamics, flight director commands, surface and trim response, stall behavior, M20C positive control, eights on pylons and C-5 interpolation                              |
| `src/autopilot.rs`                               | GFC 700 and KAP 140 automatic mode changes, captures, sensor loss, reversions, self-test, alert timing and KAP 140 autotrim                                                      |
| `src/gdu.rs`, `src/gdu_pfd.rs`, `src/gdu_mfd.rs` | Mini G1000 and Perspective+ flight instruments, AFCS and sensor annunciations, EIS, map projection and combined reversionary layout                                              |

Callers own the clocks, model instances and snapshots. Each numerical call lends a contiguous buffer of doubles to Rust for the duration of the call. The `record!` declarations in Rust define its field order. Flags use zero or one. Some optional fields use NaN for absence and the model uses infinity for selected limits. Raw engine presets preserve the original bits. Variable-length calibration curves follow their fixed records. Only the WebAssembly host uses the shared scratch buffer. It calls synchronously, without imports, and copies the result out before returning. The native host lends Swift storage or a JavaScriptCore typed array directly.

The SR20's point-mass performance model (`aircraft/sr20/flight.ts`), with its power, fuel flow, drag and airspeed fits to the POH tables, is TypeScript on both platforms. It calls `src/flight.rs` for bank, heading, vertical speed and position. Apple builds run it through the JavaScriptCore adapter.

On Apple platforms the five standalone engines, carburetor and injector run from Swift with native Rust and have no JavaScript dependency at runtime. Other studies still use a local JavaScriptCore adapter to connect the models to native controls. The migration leaves some model behavior in TypeScript, including cockpit switches and autopilot button handling, equipment and breaker-to-load rules, scenario setup, alert selection and some instrument and actuator logic. The browser also uses TypeScript for chart and cutaway helpers, checkpoints and scheduling. The numerical steps listed above have no JavaScript fallback.

### Glass cockpit

The browser and native aircraft bindings serialize the same `PfdData` or `MfdData` through `lib/avionics/g1000/inputs.ts`. Omission and explicit null are distinct for glideslope deviation and second gauge channels. Aircraft-specific formatter functions supply printed digits. The Rust renderer is stateless, including the blink phase derived from the supplied clock.

The separate `airplane_gdu` entry point consumes UTF-8 JSON and writes a bounded list of 32-bit words. A command consists of an operation number followed by coordinates (IEEE-754 binary32), colors (RRGGBBAA), counts or strings (UTF-8 byte length then bytes padded to a word). Rust lays out the 640 × 480 grid. The only players are `lib/avionics/g1000/player.ts` for Canvas and `ios/AirplaneSystems/G1000.swift` for Core Graphics. The numerical solver buffer is independent. The command buffer is window-local on Apple platforms and copied before drawing on the web.

## Regression checks

`tests/rust-simulation.test.ts` freezes six consecutive samples from each of the five engines before the migration. It covers throttle changes, a blocked filter, ignition and fuel faults, shutdown and restart. The turbocharger tests also compute expected intercooler drop and compressor temperature from independent reference functions for each substep. The Swift verification program exercises engine presets and controls against the native library. The hosted test `testRustEngineResponsesAndBeltContinuity` checks readings from the same pre-port build and continuous pulley rotation across a complete crank cycle.

The [native checks](../ios/README.md) compare the two builds. Run `npm run ios:test -- --trace /tmp/wasm-frames.json --gdu-trace /tmp/gdu.json` and pass both paths in that order to the Swift verification program. It replays the captured inputs through the linked native library and checks the output of every operation used by the Apple studies against WebAssembly, including nonfinite sentinels. The second trace compares native and WebAssembly display lists word for word. CI runs both comparisons on macOS. The primer operation is exercised separately by the web tests.
