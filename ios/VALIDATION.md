# Native port validation

Tested December 11, 2026 on Apple silicon using Xcode 27.2 (27B52), the iOS 27.2 SDK, the Metal toolchain and iOS 27.2 simulators. The starting point was the Linux port at `2c73961` based on `c054393`. The [build and test instructions](README.md) include the screenshot comparison workflow.

## iPhone Duo workspace

Reviewed December 12, 2026 in Device Hub with Xcode 27.2 and the iOS 27.2 simulator. The physical Duo was unavailable. The layout follows [Apple’s iPhone Duo guidance](https://developer.apple.com/design/human-interface-guidelines/designing-for-iphone-duo) using the system toolbar edge and reserved fold region.

On the portrait [cover](Validation/duo-study-cover.jpg), moving the 64-point study bar to the side increased the default SR20 Metal view from about 206 to 259 points high. The [IO-390 drives](Validation/duo-study-drives.jpg) leave the instruments visible. The shorter [landscape cover](Validation/duo-study-cover-wide.jpg) keeps the study bar under the model. Part search and the [library](Validation/duo-study-library.jpg) now open with visible search fields. The first run exposed a second search button on the vertical toolbar.

The [pose test](README.md#iphone-duo) started with the SR20 paused and the right cabin door selected. It checked the selection, zoom and paused state in six consecutive poses, including the return to the cover. The app used the system’s 80-point reserved area, including margins, to clear the fold. The split became adjustable again when the device opened flat.

| Duo position           | Aircraft study                                                                                    | Paired instruments                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Partly open, landscape | [Book](Validation/duo-study-book.jpg)                                                             | [One display per side](Validation/duo-study-pair-fold.jpg)  |
| Partly open, portrait  | [Tabletop](Validation/duo-study-tabletop.jpg)                                                     | [One display per half](Validation/duo-study-pair-table.jpg) |
| Open flat              | [Portrait](Validation/duo-study-portrait.jpg) and [landscape](Validation/duo-study-landscape.jpg) | [Side by side](Validation/duo-study-pair-wide.jpg)          |

The full-screen avionics viewer stacks the instruments on the [portrait cover](Validation/duo-study-paired.jpg) and gives each instrument about 428 points of width in flat landscape, up from 326 points in the first sheet prototype. In [book mode with the PFD zoomed](Validation/duo-study-zoom.jpg), the other pane keeps the MFD visible. A hosted test changed the heading bug and advanced the simulation for six ticks. The instrument image changed without sending refreshes to the covered 3D cockpit.

All 16 hosted tests passed on Duo and 14 passed on Mac. All nine applicable iPhone UI workflows passed across the Duo runs. The landscape cover run skipped the divider check because the short window has a fixed split. The divider passed separately on the portrait cover and the open landscape display. The IO-390 menu test initially missed the last row on the landscape cover and passed after scrolling within the menu. The iPad-only window test skips on phones. Four targeted workflows passed on iPhone 18 Pro Simulator. Its first part-search run left the prior query in the field. The retry passed, and the UI test now waits for the empty result to disappear before entering the next query.

A clean `npm ci`, `npm run ios:build` and `npm run ios:test` reproduced all 73 library files byte for byte. Verification covered 20 models, 165 views, 1,276 control changes and 1,818 display pages. The repository checks passed 5,502 unit tests, 141 compiled React tests, 99 trusted-preview tests and 33 offline deployment tests.

The simulator reported 3× on both screens. The Metal test verified color and depth attachments at 960 × 540 and 540 × 960 pixels on each. The Duo Debug test rendered 50 offscreen 1280 × 960 orbit frames per model. Median and 95th percentile times through GPU completion were 1.51 and 10.62 ms for the SR22T and 3.17 and 15.25 ms for the IO-390. These timings exclude interactive presentation. Physical display scaling, sustained frame pacing and battery impact require hardware checks on this build.

### Linux Duo regression run

Tested December 12–13, 2026 on a separate iPhone Duo simulator using x86Sim 0.13.2 and iOS 27.2. In light appearance on the cover, the UI tests switched models, recovered from an empty search with the study still paused, and navigated preflight stations and the system menu. In dark appearance on the inner display, the tests resized the inspector, retained a part selection through rotation, adjusted the heading bug by one degree, and switched, enlarged and zoomed the cockpit displays.

The first enlarged-display run timed out while XCTest was reading the preview label. The captured screen and accessibility tree both showed the selected MFD. Waiting for the preview’s full label passed with the simulation running.

On the portrait cover, tapping the BAT 2 label or the space between it and the switch originally left the battery on. After expanding the label’s tap area, taps on the label, the switch and the middle of the row each changed its value once. The six-pose test retained the paused SR20, selected right cabin door and 122% zoom. On returning to the cover, BAT 2 was still off and the inspector still showed the Power group.

On the 678 × 466 point landscape cover, the SR20 avionics toolbar fit beneath the cockpit and the display picker remained visible in the inspector. In the enlarged viewer, **Both** stayed selected from flat to book to tabletop, with one instrument on each side of the fold. x86Sim occasionally blurred one half after a direct fold. Rotating the folded simulator cleared it. XCTest also waited for animation completion after closing the device before it delivered the next tap.

## Study navigation

Reviewed December 12, 2026 with Xcode 27.2. The [Mac release](Validation/navigation-mac.png) and [iPhone 18 Pro overview](Validation/navigation-home.jpg) show the SR20 systems in study order. [Flight controls](Validation/navigation-pitch.jpg) puts the three readings in one row above the sliders. The Falcon 6X opens directly to its controls because that model has no instrument readings.

On the [iPhone Duo outer display](Validation/navigation-duo.jpg), the SR22T preview kept the compass and softkey row in view in both appearances. The C172S UI tests switched between PFD and MFD, opened and zoomed the display, changed the heading bug by one degree and checked that the value survived switching control groups. These checks used Simulator. The physical Duo was unavailable.

On the [13-inch iPad Pro](Validation/navigation-ipad.jpg), all 15 SR20 systems fit in two columns in portrait. The [C172S avionics page](Validation/navigation-ipad-live.jpg) shows the display and readings side by side. On the 11-inch iPad Pro, resizing from 834 × 1,210 to 375 × 768 and 375 × 486 points preserved the selected part, zoom and paused state. After deselecting the part in the [short window](Validation/navigation-window.jpg), the test could open Flight controls and reach the pitch slider. The inspector uses a single column and initially collapses the readings in that space.

All seven applicable iPhone UI tests passed. They covered part search and rotation, switching studies, recovering from an empty library search, adjusting a slider and reopening the inspector, switching preflight stations and the two avionics workflows. The resize test runs on iPad.

The Mac and iPhone hosted suites passed 13 and 14 tests respectively, including the Metal sweep of all 165 views. The camera tests now cover successive part searches, returning from a walk while focused on a part, preserving a hidden inspector and reframing a moved engine group. The offline check exercised all 20 models, 1,276 control changes and 1,818 display pages.

The Mac Debug test rendered 50 offscreen orbit frames per model at 1280 × 960. Median time through GPU completion was 3.26 ms for the SR22T and 2.97 ms for the IO-390. The 95th percentiles were 9.19 and 7.97 ms respectively. This test excludes SwiftUI layout and presentation to the display, so it cannot establish the interactive frame rate.

The first repository run timed out on one IO-390 test during concurrent builds. All 45 tests in that file passed in isolation. The full `npm run check` rerun passed 5,502 unit tests, 141 compiled React tests and 99 trusted-preview tests. All 33 offline deployment tests passed separately.

## Smoother camera and background displays

Tested December 24, 2026 with Xcode 27.3 on an iPhone 18 Pro simulator and Apple silicon Mac. No physical device was used, so frame rate, battery use and the Duo's own layouts are unmeasured for this change.

The scene now uses 4× multisampling. Moves between systems, stations and focused parts ease over one second, a touch stops them, and a flick keeps turning the model briefly. A new test checks that all seven airplanes keep the framed parts in view at phone, tall phone and square shapes. Flight controls, fuel, lighting and structure views show the whole airplane.

A background actor now paints the cockpit displays. An optimized Mac harness timed 200 simulation updates on the main thread for each view, before and after the change on the same machine:

| Update on the main thread, avionics and autopilot views | Before       | After      |
| ------------------------------------------------------- | ------------ | ---------- |
| 95th percentile                                         | 19.4–20.3 ms | 1.2–1.5 ms |
| Longest                                                 | 21.1–23.0 ms | 2.4–4.2 ms |

All 19 iPhone and 15 Mac hosted tests passed. Eight of nine applicable iPhone UI tests passed. `testInspectorAndPartSelectionSurviveRotation` still fails while clearing the part search, as it did before this change.

### Cockpits with X-ray off

The SR20 glareshield was a thick block that covered the top of the PFD, on the web as well. It is now a thin lip fitted by eye to the N594M photograph. A test checks sight lines to both screens from the avionics view and from up to 30 cm above it.

The export had marked interior trim, some engine parts and bare-metal spinners as exterior skin, so they turned white with X-ray off. They now use their web colors. Offscreen renders of the SR20, SR22T, C172S, C182T, DA40 and Falcon 6X overviews and cockpits, and the M20C overview, were reviewed.

A second pass on December 24, 2026 covered all seven airplanes from the Avionics view and from above, the side, the footwell and the doors:

- The SR20 panel was a slab whose corners rose through the new glareshield, and the windshield diffuser stood on top of it. The SR22T had the original thick glareshield. Both now share one panel and glareshield, with the diffuser set into it. The other airplanes' defroster outlets are dark, and the DA40 and M20C outlets sit lower and no longer overhang their glareshields.
- The C172S front shoulder harness now passes outboard of both displays. A test checks sight lines from the Avionics view to both displays of the five G1000 airplanes against every fixed part. It fails with the previous harness.
- Painted doors show plain trim on the cabin side, as on the web, instead of reversed livery. The trim color now matches the cabin lining in both apps.
- The SR22T gained the fixed cabin lining, floor covering and footwell trim. The C172S, C182T, M20C and DA40 linings now reach the firewall, so exterior white no longer shows in the footwells. The M20C nose wheel well is closed at its aft end.
- The Falcon 6X wing fairing no longer pokes through the cabin wall, and its head-up display glass is translucent.

A third pass the same day compared each cabin with photographs of the real airplane:

- Wiring, ducts, flow lines and control runs behind finished trim are hidden with X-ray off, in both apps. X-ray still shows them.
- The DA40 panel and glareshield were rebuilt as one shape. The M20C and both Cessnas use the same construction. A test checks that every glareshield covers the top of its panel; it caught Cessna panel corners standing up to 2.5 cm above the cover.
- Every gauge and display is now drawn on iPhone and Mac with X-ray off: the M20C gauges and radios, all Falcon 6X displays, the MD302, the Cessna and DA40 round standby instruments, and the PFD and MFD in place on the panel. The app replays the web drawing code through a small canvas recorder. The library check replays every face of all seven airplanes and confirms that a paused airplane sends nothing new.
- Seats have shaped cushions, backs and head cushions. The SR22T shares the SR20's keypads, pedals, air vents, climate knobs, flap knob and parking brake handle. The C172S belts are flat black webbing.
- Windshields and windows are clear from inside instead of tinted by the livery.
- A follow-up closed a gap in the DA40 roof and seated its GPS antennas, gave the canopy window a seal and catch, shortened the M20C gear lever so its socket sits below the panel instead of over it, and shared the SR20's levers and extinguisher with the SR22T. It also toned down the Falcon 6X stairs and hid under-floor parts and C182T stringers that showed through the trim.

Seats, trim and panel layouts are visual fits, not measurements. The control wheels overlap the bottom of the PFD in the C172S and C182T, as in the real airplanes.

## Mini G1000 and Perspective+

On December 12, 2026, the C172S Avionics view ran in the [Mac Release app](Validation/g1000-mac.png) and on [iPhone 18 Pro Simulator](Validation/g1000-iphone.jpg). The [SR22T on iPhone Duo Simulator](Validation/g1000-duo.jpg) shows the Perspective+ layout. The [two screen images](Validation/g1000-perspective.jpg) show the native rendering before Metal projects it onto the panel. On the [11-inch iPad Pro in portrait](Validation/g1000-ipad.jpg), placing the readings beside the display keeps the compass and softkey row visible at the same time.

- A browser comparison held time and flight inputs fixed across 63 pages at 640 × 480. All 6,164 labels matched the previous TypeScript renderer in text and color, with position and size within 0.1 pixel. Of 19,353,600 pixels, 196 differed by one level in an 8-bit color channel. All five Avionics route comparisons also passed the repository screenshot check. Playwright passed the desktop and phone pitot-static workflows, including selection of the G1000 panel and loss of air data.
- The offline library check covered 20 models, 165 views, 1,276 control changes and 1,818 display pages. Swift replayed 481 distinct display samples through the linked Rust library. Every command word matched WebAssembly. For 888 numerical records across 23 operations, the largest absolute difference was 1.14 × 10⁻¹³. Swift also checked 1,328 native engine control changes.
- All 13 hosted tests on macOS and 14 on iPhone 18 Pro Simulator passed. They cover the five aircraft, display backup, loss of one or both displays, reuse of unchanged images, autopilot selections and the pitot-static component's ADC failure. Five iPhone UI tests passed, including switching displays, opening the MFD, zooming and returning to the inspector. On the iPhone Duo simulator, the two display tests and the full screen-switching and zoom workflow passed. The 11-inch iPad Pro simulator passed both the [enlarged MFD](Validation/g1000-mfd.jpg) and window resize tests. The iPad-only resize test was skipped on iPhone.

Rust unit tests, Clippy, `npm run check` and all 33 offline deployment tests passed. The production web build verified 16 route graphs and generated an 819-file offline pack. Next.js 16.4.2 stopped the first build with a security advisory and continued on retry. The dependency version is unchanged.

These comparisons check the study model. The moving map is schematic and the drawn softkey labels are illustrative. The aircraft adapter still supplies inputs and handles switch actions through JavaScriptCore. The Rust renderer produces the display commands and Swift paints them. Automatic screen updates follow the inspector at up to 5 Hz, with immediate updates for controls. The physical Duo was unavailable for this run. Sustained GPU load and energy use with both screens active remain unmeasured.

## Native design review

On December 12, 2026, the [SR20 overview](Validation/design-iphone-overview.jpg) and [dark study library](Validation/design-library-dark.jpg) were reviewed on iPhone 18 Pro Simulator. The library uses 20 transparent previews rendered from the bundled models. A second export produced identical PNGs. The [IO-390 accessory drives](Validation/design-duo-drives.jpg) were checked on the outer iPhone Duo display at standard and accessibility text sizes. The toolbar switches to “Drives” at larger sizes while the inspector retains the complete system name.

The four phone UI tests passed. They covered changing models, recovering from an empty search without restarting a paused engine, rotating with a selected part, and navigating preflight with the inspector hidden. Reviewing the recording revealed that the instrument panel could hide the [focused GSU 75](Validation/design-iphone-focus.jpg). The Metal test now checks which part a tap at the center of that close-up selects.

The 11-inch iPad Pro simulator passed the window resize UI test. After a pinch and part selection, shrinking the window preserved the selection, zoom and paused state. The [13-inch iPad Pro](Validation/design-ipad.jpg) showed the attitude indicator beside the flight readouts. In a narrow window, the readouts moved below the indicator. The [iPad mini](Validation/design-ipad-mini.jpg) showed all ten SR22T readings in portrait.

All 12 iPhone hosted tests passed, including the 165-view Metal sweep, native drawable resolution and the new IO-390 camera test. The resize test checks the camera, model and circuit breaker state through a walk-around and back. It now verifies that leaving the walk restores the focused part.

All 11 macOS hosted tests passed. The installed [Mac Release build](Validation/design-mac.png) opened with the SR20 overview, library sidebar and inspector visible. The Mac Debug test measured median and 95th percentile offscreen completion times of 2.99 and 6.92 ms for an IO-390 orbit at 1280 × 960. These timings include waiting for GPU completion and do not measure display frame pacing.

`npm run ios:test` covered 20 models, 165 views and 1,220 control changes. Two engine tests exceeded their time limits while Simulator was running. With Simulator shut down, `npm run check` passed all 5,501 unit, 141 compiled React and 99 trusted-preview tests using the same time limits.

The iPhone and iPad captures are from simulators. The physical Duo was unavailable for this design review. The earlier device and performance measurements below refer to their respective builds.

## Native display resolution

On December 12, 2026, all 11 hosted tests passed on the iPhone Duo simulator. The [IO-390 screenshot](Validation/duo-retina-io390.png) shows the outer display at 1398 × 2034 pixels. The new test renders the engine, resizes the same Metal view and checks both the color and depth textures. A 320 × 180 point viewport produced 960 × 540 pixels at 3× and 540 × 960 pixels after resizing to 180 × 320 points. The old 1.5× cap produced 480 × 270 pixels in the first viewport.

The same test passed on the physical Duo’s inner panel at a native scale of approximately 2.807×. Both textures measured 898 × 505 pixels, then 505 × 898 pixels. These checks cover resolution and resizing. Sustained frame rate and power use at the higher resolution remain unmeasured.

## Animation pacing

On December 12, 2026, a follow-up on the same Mac measured the actual animation. A temporary optimized build captured each submitted IO-390 crank phase (including completed cycles) and the drawable's Metal presentation time. Counting changes in phase catches repeated poses even when camera updates are frequent. Each five-second trial used a 1280 × 820 point window with the inspector open. CPU is process CPU time divided by wall time, with 100% equal to one logical core.

| Trial                                | Crank movements | Median crank step | Presented fps |   CPU |
| ------------------------------------ | --------------: | ----------------: | ------------: | ----: |
| Stationary camera at `4f4807c`       |              98 |             3.60° |          30.6 | 17.7% |
| Stationary camera with interpolation |             295 |             1.20° |          59.2 | 11.3% |
| Scripted orbit at `4f4807c`          |              98 |             3.60° |          59.5 | 18.9% |
| Scripted orbit with interpolation    |             296 |             1.20° |          59.4 | 12.5% |

With interpolation the 95th percentile presentation gap was 16.7 ms in both trials. The solver ran 100 times in each. A separate four-second IO-390 drives trial presented 60.0 fps. The C172S autopilot view was slower at 55.5 fps with a 33.3 ms 95th percentile gap. These short runs do not establish sustained frame rate or device battery life.

With the IO-390 crankcase isolated and all moving parts hidden, 80 simulation ticks caused zero draws. Pausing, covering or minimizing the window stopped both ticks and draws. On uncovering, it presented 59.9 fps. The Mac slider sent 330°, 710°, 0°, 720° and 650° while paused. All five matched the displayed and simulated positions. Resuming at 650° produced 240 distinct phase changes in four seconds across the wrap.

Ten hosted tests passed on both macOS and iPhone 18 Pro Simulator, including uneven sample timing, rotation seams and three crank poses per solver tick. All three phone UI tests passed. The Mac Release build, unsigned generic simulator build, `npm run check` and `npm run ios:test` passed. An Instruments Metal Application capture attached to the installed Mac build recorded no command-buffer errors.

## macOS window performance

On December 11, 2026, Time Profiler showed repeated SwiftUI form layout while the IO-390 crank was moving. In two Instruments captures of the installed Mac Release app with the inspector open, SwiftUI update records fell from 119,038 to 23,535 over the same nine-second interval (seconds 1 through 10). These counts include framework work and do not measure frames.

A temporary instrumented build compared `cf81034` with the updated app on this Mac using Swift whole-module optimization, the same native Rust library, a 1280 × 820 point window and an initial 1400 × 1428 pixel Metal surface. CPU is process CPU time divided by wall time, where 100% is one logical core. Each row is one short run per version.

| Study                    | Duration | Previous CPU | Updated CPU |
| ------------------------ | -------: | -----------: | ----------: |
| IO-390 Overview, running |      5 s |        27.6% |       13.0% |
| IO-390, scripted orbit   |      5 s |        33.1% |       19.8% |
| IO-390, inspector hidden |      3 s |        31.0% |        5.0% |
| IO-390, paused           |      3 s |         3.5% |        0.2% |
| C172S autopilot          |      4 s |        38.9% |       16.5% |
| SR20 Overview            |      4 s |         7.5% |        5.9% |

The orbit called the camera drag handler at a requested 60 Hz. Metal drawable presentation times measured 58.0 fps before and 59.5 fps after, with a 16.7 ms 95th percentile gap in both runs. Simulation updates during the orbit rose from 78 to 100. Without input the new IO-390 run presented 20.0 fps with a 50 ms median gap and an 83.3 ms 95th percentile gap. These samples do not establish sustained frame rate or physical input latency.

Covering the updated window fully for two seconds and minimizing it for three seconds produced zero ticks and zero draws in both trials. Uncovering it restored 40 ticks over two seconds. The original switch from SR20 to IO-390 could crash in an inspector row referencing a previous model's index. The same switch completed with the updated inspector.

The Mac Debug tests and Release build passed. All eight hosted tests passed on both Mac and iPhone 18 Pro Simulator, including the 165-view Metal render sweep, independent inspector and motion updates, and suppression of draws for hidden engine motion. The three iPhone UI workflows passed. The unsigned generic simulator build, `npm run check`, `npm run ios:test` and all 33 offline deployment tests passed.

## SR20 flight state and Rust start sequence

Tested December 23, 2026 with Xcode 27.3 (27C47) and iOS 27.3 simulators, after rebasing onto main at `4227644`.

- All 17 hosted tests passed on iPhone Duo and 14 passed on Mac. The UI workflows passed on iPhone Air (9 run, 1 iPad-only test skipped) and 11-inch iPad Pro (8 run, 2 phone-only tests skipped).
- On iPhone 18 Pro, the SR20 opened in cruise at 134 KIAS, 4,500 feet and 70% power. **Start from → On the ground** idled the engine at 700 RPM. The PFD dashed the airspeed and showed the transponder in GND, and the MFD agreed on power, RPM and fuel flow.
- The export checks cover the cold start, priming, the stall warning and flap overspeed. These were not repeated by hand in the simulator.
- The Rust electrical solver matched main's TypeScript in 32,768 configurations. In 90,000 random steps, RPM differed by up to 14 when the engine stopped with the key held in START, and the flaps by one step of travel.
- The SR20 performance fit in `aircraft/sr20/flight.ts` still runs in JavaScriptCore.

## Shared Rust simulation

The [Rust implementation](../simulation/README.md) was built with Rust 1.96.0 for WebAssembly, the iOS simulator, unsigned arm64 iOS Release and universal macOS. The Mac app ran on Apple silicon. Both macOS and iPhone 18 Pro passed six hosted tests each, including reading all five engines after a throttle change, checking rotation across the crank wrap, and rendering all 165 Metal views. The Mac release was also launched outside Xcode.

- The engine regression tests use readings captured at `952a4cc`. Across six successive samples per engine, the largest absolute difference in the unrounded engine states was below 0.000000001 degrees of crank rotation.
- During migration the 275 serialized live snapshots across 11 C172S, C182T, DA40 and M20C scenarios were unchanged by the servo and instrument port. Another comparison of 3,200 GFC 700 and 3,200 KAP 140 automatic transitions found no differences in state values. These were local differential checks. The repository keeps the engine checkpoints and existing aircraft and autopilot suites.
- The Apple export checks exercised 1,220 control changes through the adapter and 1,328 directly from Swift. The Swift harness replayed 887 WebAssembly records through native Rust across all 23 operations used by the Apple apps. The largest absolute difference was 9.83 × 10⁻¹⁰ or less. CI checks each finite word against a tolerance of `1e-9 * max(1, abs(expected))` and compares nonfinite values separately.
- A local timing run replayed 439 engine records with 50 ms of simulated time each, once to warm up and nine times for measurement. Across 3,951 calls the median and 95th percentile were 31 and 51 µs for optimized Swift calling native Rust, and 68 and 132 µs for Node 24 calling WebAssembly. The WebAssembly times include copying both ways through the shared buffer. Both measurements exclude building the input records, UI updates and rendering. They describe this Mac under development load.
- The IO-390 offscreen orbit test at 1280 × 960 measured median and 95th percentile frame completion times of 3.44 and 8.17 ms on the Mac, and 4.31 and 10.24 ms in iPhone 18 Pro Simulator. These timings include synchronous GPU completion. They cannot establish hardware display pacing or battery cost.
- Chromium reached Rust on all 19 animated study routes. The Falcon 6X is a static pose study. Eight engine UI workflows passed. After disconnecting the browser network, the IO-390 went from 671 RPM at warm idle to 2,699 RPM at takeoff and back to 671 RPM.

The final `npm run check` passed 5,501 unit tests, 141 compiled React tests and 99 trusted-preview tests. Three tests hit their five-second timeouts during a concurrent simulator run. All passed with the simulators shut down and the original timeouts. All 33 deployment checks passed. The production build passed on retry and produced an 820-file, 37.5 MiB offline pack. The Next.js 16.4.2 security warning remains unresolved.

The three iPhone 18 Pro UI tests passed. The library test explicitly opens the IO-390 overview, selects the starter and alternator view and verifies its live idle reading. The test previously depended on the last system saved for that engine.

| C172S autopilot on iPhone Duo                                                                                                | IO-390 on 11-inch iPad Pro                                                                             | IO-390 drives on iPhone 18 Pro                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| [![Flight instruments and C172S on the outer display](Validation/duo-rust-autopilot.jpg)](Validation/duo-rust-autopilot.jpg) | [![Engine overview and instruments](Validation/ipad-rust-engine.jpg)](Validation/ipad-rust-engine.jpg) | [![Starter and alternator drive at warm idle](Validation/iphone-rust-drives.jpg)](Validation/iphone-rust-drives.jpg) |

The earlier device captures, comparison sheets and Instruments samples below predate the Rust migration. See [the migration boundaries](../simulation/README.md#ownership-and-boundaries) for the remaining TypeScript and JavaScriptCore code.

## Initial build and regression results

The additional **AirplaneSystemsMac** scheme passed both Debug and Release builds on macOS 27.2.1 with Xcode 27.2. All five hosted Mac tests passed, including rendering the 165 views and checking picking with and without X-ray. The universal release executable contains arm64 and x86_64 slices. Only Apple silicon was exercised. Manual checks included selecting the SR20 cabin window, pausing with Space, switching to the IO-390, hiding the inspector, opening part search and toggling X-ray. With search focused, Escape first leaves the field and a second Escape dismisses the sheet. The iOS simulator target also rebuilt successfully after the Mac changes.

| Check                                                                                  | Result                                                                                                                                                                   |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm ci`, `npm run ios:build`, `npm run ios:test`                                      | Passed with Node 24.19.0 and npm 11.17.0. A repeat export matched all 21 JSON checksums.                                                                                 |
| Swift verification, strict Swift formatting and unsigned generic simulator Debug build | Passed. Xcode skipped optional App Intents metadata extraction.                                                                                                          |
| XCTest and XCUITest                                                                    | Five hosted tests passed on iPhone 18 Pro. The earlier four passed on iPhone Duo. Three UI tests passed on iPhone 18 Pro and the window test passed on iPad Pro 11-inch. |
| `npm run check`                                                                        | Passed with `VITEST_MAX_WORKERS=3`. All 5,496 unit, 141 compiled React and 99 trusted-preview tests passed.                                                              |
| `npm run test:deploy`                                                                  | All 33 offline tests passed.                                                                                                                                             |
| `npm run build`                                                                        | Passed on retry. Verified 16 route graphs and an 817-file offline pack. Next.js 16.4.2 emitted a security advisory. The iOS changes leave web dependencies unchanged.    |

The first web test runs timed out in two unit tests and one deploy test under concurrent simulator, browser and profiling load. The affected suites and the complete checks passed when run separately. The web build initially stopped at the framework's security warning. The warning remains unresolved.

The six existing fleet browser cases passed across separate runs. Four Chromium layouts used Metal through ANGLE after the initial software-rendered run stalled. Both WebKit layouts initially skipped the offline Retry button on Tab. A minimal link and button reproduced the behavior. Both layouts passed with full keyboard navigation enabled just for the WebKit process (`-AppleKeyboardUIMode 3`). The tests, web source, system preferences and repository Playwright settings were unchanged. The production `npm run shot` checks for SR20 flight controls and the DA40 engine also passed. The full visual inventory below uses the dedicated comparison script.

## Render and simulation coverage

The offline library contains seven airplanes, five engines, six components, one flight replay and one maneuver. The two SR22T walk configurations have 95 steps each. Two instructions change with ice protection. The default fleet total is 453 items.

- The headless bridge tests exercise 2,548 control changes plus dedicated scenarios for equipment, failures, electrical feeds, autopilot modes, moving parts, replay and presets. Swift separately checks JavaScriptCore decoding, camera projection and adaptive layout.
- The Metal suite draws each of 165 views, checks command completion, verifies nonblank color output, checks the picking pass and attaches the rendered images. Other tests preserve a two-breaker configuration, selection, pan, rotation and zoom through size changes, check preflight restoration, and exercise engine, equipment, replay and wind changes.
- Three simulator UI tests on iPhone 18 Pro passed. They search the study library and load the IO-390, inspect a part, rotate the phone, hide and restore the inspector, advance and end a preflight and switch to Electrical. A fourth test passed on the 11-inch iPad Pro using a pinch and a real window resize. The right cabin door stayed selected, the model stayed paused and the camera retained its zoom.
- The browser comparison visited all 20 models and captured the 165 matching rail selections, engine group filters and other studies on loopback. The captures pair equivalent subjects at different viewport sizes and animation phases. This is a visual review and a smoke test. It does not prove that every part, control state or motion sample is identical.

### Alternator motion

At 7.5° of crank rotation, halfway between exported poses, the IO-390 pulley centers used to move 20.3 mm and 22.0 mm off axis in model coordinates. The [Metal comparison](Validation/comparisons/io390-alternator.png) shows the first pulley at 0°, 7.5° and 15°. With fixed-axis rotation, all [seven drives on the five engines](Validation/comparisons/alternator-drives.png) stayed within 0.001 mm of their axes. These figures measure animation error in the model.

`testAlternatorsTurnOnTheirHousingAxes` checks the motion against the stationary housings and the ratios in the source models, including the illustrated TSIO-550-K belt ratio. It covers the assembled and exploded settings, crank samples, midpoints and the transition to the next cycle. The test passed on macOS and iPhone 18 Pro Simulator. The JavaScriptCore bundle test also checks the crank slider at 720°, the following tick and reset.

### Visual comparison

Each pair shows Metal on the left and the local web application on the right. The review exposed inspection patches obscuring the cowling in ordinary study, notably on the DA40 and M20C. The export now probes the source spotlight callbacks. Metal shows those patches only when highlighted, preserves the metal finishes on engine covers and gives internal parts priority over the X-ray shell when picking. The final images include those fixes.

| Views                                              | Models                                                  |
| -------------------------------------------------- | ------------------------------------------------------- |
| [1–24](Validation/comparisons/comparison-1.jpg)    | SR20 and SR22T                                          |
| [25–48](Validation/comparisons/comparison-2.jpg)   | SR22T and C172S                                         |
| [49–72](Validation/comparisons/comparison-3.jpg)   | C172S, C182T and DA40                                   |
| [73–96](Validation/comparisons/comparison-4.jpg)   | DA40 and M20C                                           |
| [97–120](Validation/comparisons/comparison-5.jpg)  | M20C, Falcon 6X, IO-390 and O-360                       |
| [121–144](Validation/comparisons/comparison-6.jpg) | O-360, TSIO-550-K and IO-360-L2A                        |
| [145–165](Validation/comparisons/comparison-7.jpg) | IO-360-L2A, IO-360-M1A, components, replay and maneuver |

## Simulator evidence

On iPhone Duo, opening the device initially brought the library sidebar over the model. The phone now presents the library in a sheet. On retest in Device Hub, the SR20 stayed paused with the right cabin door selected through partial opening, full opening, rotation and closing. The screenshots show the active display as a flat image. They do not capture the hinge angle.

| Device                | Exercise                                                                                                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iPhone Duo            | [Outer](Validation/duo-outer.jpg), [partial fold](Validation/duo-partial.jpg), inner [portrait](Validation/duo-inner-portrait.jpg) and [landscape](Validation/duo-inner-landscape.jpg) |
| iPhone 18 Pro         | [SR20 avionics](Validation/iphone-avionics.jpg), [accessibility text size](Validation/iphone-accessibility.jpg), part search, rotation and preflight                                   |
| iPad mini             | SR22T [exterior](Validation/ipad-mini.jpg) and [ice protection](Validation/ipad-mini-ice.jpg) in dark appearance                                                                       |
| iPad Pro 11-inch (M5) | [DA40 autopilot](Validation/ipad-11-autopilot.jpg), portrait and landscape, [resized SR20](Validation/ipad-window.jpg)                                                                 |
| iPad Pro 13-inch (M5) | [IO-390](Validation/ipad-13-engine.jpg) and C172S electrical distribution in dark appearance                                                                                           |

## Profiling

The Debug XCTest rendered 50 consecutive orbit frames per model at 1280 × 960 offscreen, waiting for each command to finish. Each time includes CPU submission and completion latency. These samples omit SwiftUI layout, physical display presentation and gesture handling.

| Simulator             | Study  |  Median | 95th percentile |
| --------------------- | ------ | ------: | --------------: |
| iPhone Duo            | SR22T  | 2.30 ms |        12.04 ms |
| iPhone Duo            | IO-390 | 3.33 ms |         9.99 ms |
| iPhone 18 Pro         | SR22T  | 2.07 ms |         9.82 ms |
| iPhone 18 Pro         | IO-390 | 3.35 ms |         9.61 ms |
| iPhone 18 Pro, repeat | SR22T  | 3.15 ms |         9.01 ms |
| iPhone 18 Pro, repeat | IO-390 | 5.07 ms |        20.31 ms |

The repeat followed the final appearance and picking changes. The IO-390 exceeded the 16.7 ms budget for 60 fps at the 95th percentile on that run. Model loads on that run also varied from 15 to 507 ms. Simulator timing varied considerably with host load. A physical device run is needed to separate rendering costs from scheduling delays.

On Duo the 20 model loads, including mesh decoding and GPU setup, took 12–234 ms with a 91.5 ms median. This excludes the transition to the first presented frame. The renderer draws on demand, skips the transparent pass when possible, and updates only changed animation tracks. These initial measurements used a 1.5 pixels-per-point cap for the 3D drawable. The current renderer uses the active display’s native scale.

Time Profiler on a 14-second simulator launch showed launch and Swift runtime work concentrated in the first few seconds. In seconds 5 through 13 there were 46–78 running-thread samples per second at a 1 ms sampling interval. JavaScriptCore calls and decoding appeared in the profile. The bridge now skips unchanged panel data while continuing to update moving parts and bind current handlers.

On the 13-inch iPad Pro simulator with Metal API validation enabled, an animated IO-390 used 3.29 seconds of process CPU time over 10 seconds. Six seconds after opening Settings, it used 0.83 seconds of CPU time over the next 10 seconds. This measurement includes the simulator runtime and cannot establish physical power consumption or distinguish the app's work from system services in its process.

The SwiftUI template could not record Hitches. Retrying SwiftUI alone alongside Time Profiler produced an empty update table. Core Animation FPS reported that the simulator was unsupported. The Metal System Trace produced system GPU events without usable application command-buffer timing. These traces leave SwiftUI invalidation counts, on-device GPU utilization and frame pacing unverified.

A simulator `leaks` snapshot of the C172S autopilot study reported a 58.5 MB physical footprint and 130.2 MB peak. Two unclassified 32-byte allocations remained. A separate earlier Duo sample reported 70.1 MB, a 137.2 MB peak and three such allocations. The tool restricted inspection of process memory. The samples were taken before the last display changes and cannot establish whether the app leaks or how much memory hardware needs.

## Scope and remaining work

- **Displays and wiring.** The five glass cockpits use the shared mini G1000 and Perspective+ renderer. The Cirrus cruise pictures and the schematic moving map follow the web study model. The app omits a real navigation database, full Garmin menus and interactive softkey pages. The power panel shows documented source descriptions and solved bus voltages. It does not reproduce the complete interactive wiring schematics.
- **Systems.** The C172S and DA40 expose GFC 700 keys and the C182T exposes KAP 140 keys through the existing simulation handlers. Full hardware bezels, all long presses, optional installations, failure combinations and the M20C autopilot interface remain incomplete.
- **Rendering.** Solid liveries, X-ray, animated transforms and group isolation are native. Lighting and transparency are approximate. The web renderer has additional material detail, part labels, flow particles, clipped fluids, light effects, parachute sequences and internal engine views. The C-5 reconstruction has no terrain or audio.
- **Walks.** Exported ramp poses and highlights support guided study. A walk does not evaluate a real inspection or simulate every action. Progress is separate from the live simulation.
- **Hardware.** Verify sustained 60 fps during interaction, full-resolution GPU and energy use, memory growth over repeated switches and SwiftUI invalidation counts on hardware. Complete a VoiceOver walkthrough and test Reduce Motion, keyboard shortcuts and pointer behavior with physical accessories. The simulator checks cover accessibility identifiers, adjustment and larger text only in part. No release signing or distribution was performed.
