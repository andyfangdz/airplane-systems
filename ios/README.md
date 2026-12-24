# Airplane Systems for Mac, iPhone and iPad

The app runs offline on macOS 14 or later and iOS and iPadOS 17 or later. SwiftUI owns navigation, inspectors, menus and controls. MetalKit draws the aircraft and handles picking. The app needs no web view, server or network connection.

> Unofficial study aid. Always use the POH or AFM and supplements for your aircraft and serial number.

## Build and run

Use Xcode 26 or later with the Metal toolchain installed. For the Duo fold and vertical toolbar APIs, build with the iOS 27.1 SDK or newer. This project was tested with Xcode 27.2. Install Rust with rustup and add the targets for the platforms you build. Xcode compiles the [shared Rust models](../simulation/README.md) offline with Cargo. The web module is already checked in.

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
# Needed when editing the Rust sources
rustup target add wasm32-unknown-unknown
# Download the locked dependencies once before using the offline Xcode build.
cargo fetch --locked --manifest-path simulation/Cargo.toml
```

The [validation notes](VALIDATION.md) list tested versions and remaining gaps. If an archive already includes the `simulation/` crate and a current `ios/Library/` folder, open `ios/AirplaneSystems.xcodeproj`, select **AirplaneSystemsMac** for My Mac or **AirplaneSystems** for an iOS simulator and press ⌘R.

From a checkout, first generate the offline library with the Node and npm versions in the [root README](../README.md). Run from the repository root and wait for the export to finish before starting Xcode. Xcode copies the entire directory into the application.

```sh
npm ci
npm run ios:build
npm run ios:test
open ios/AirplaneSystems.xcodeproj
```

If Xcode reports a missing Metal toolchain or simulator runtime, install the corresponding components in Xcode Settings. On the tested Xcode version, the command-line equivalents are `xcodebuild -downloadComponent MetalToolchain` and `xcodebuild -downloadPlatform iOS`.

The simulator build needs no development team. Device builds require the appropriate team and provisioning for the app identifier. The repository contains no credentials.

### Mac

The Mac target uses SwiftUI and AppKit with the same Metal shaders, native Rust library and exported studies as the mobile target. It runs directly on a Mac with Metal support. To run the hosted tests and open a local release build, use the repository root after generating the library.

```sh
xcodebuild -project ios/AirplaneSystems.xcodeproj -scheme AirplaneSystemsMac \
  -configuration Debug -destination 'platform=macOS' test
xcodebuild -project ios/AirplaneSystems.xcodeproj -scheme AirplaneSystemsMac \
  -configuration Release -destination 'platform=macOS' \
  -derivedDataPath "$TMPDIR/AirplaneSystemsMac" build
open "$TMPDIR/AirplaneSystemsMac/Build/Products/Release/Airplane Systems.app"
```

Choose a model in the sidebar and a system in the toolbar. Click a part to inspect it, drag to orbit and Shift-drag to pan. Use two-finger scrolling to pan, the mouse wheel or a pinch to zoom, and double-click to reset the view. The **Study** menu controls the front window. Use ⌘N to compare models in separate windows, ⌘F to find a part, ⇧⌘X to toggle X-ray, and ⌥⌘I to show or hide the resizable inspector.

## Study a system

- Open the library with the books button on iPhone or the sidebar on iPad and Mac. Search by model, description or category. **Overview** lists the systems in study order with page references where available. Select a row to open a system. Use the back arrow to return to the list, or choose another system in the toolbar.
- **Controls** groups settings by function. In longer lists, use **Show** to narrow the list to one group. **Live** gives a cockpit display or electrical diagram its own page. Simpler systems show their readings and controls together. **Notes** contains the description, figures and references. The selected page survives hiding and reopening the inspector.
- Drag to orbit, pinch to zoom, pan with two fingers or double-tap to reset. The model keeps turning briefly after a flick. A trackpad can orbit the model. Tap a part to inspect it. VoiceOver users can adjust zoom on the 3D model.
- **Find** searches part names and notes, putting name matches first. Select a result or choose **Focus on part** to bring a component into view. Nearby surfaces fade so you can see through the airframe. Deselect the part to return to the previous camera position, or choose **Reset** to fit the system. The camera moves smoothly between views, and touching the model stops it. Reduce Motion switches views at once.
- An airplane overview starts with its painted exterior. Use X-ray to study internal parts. Selecting an engine group isolates and frames it. The layers button changes visibility while keeping your camera position. Reset the view to fit the complete assembly or the isolated group. The magnifying glass opens **Find a part**.
- Aircraft sit over a fading 1 m grid with a heavier line every 5 m. Standalone engines use 20 cm cells. In the IO-390, IO-360-L2A and IO-360-M1A studies, **Controls → Explode assemblies** moves the parts apart or back together, even with the crankshaft paused.
- On the SR20, the cockpit displays follow the power lever, mixture, flaps and yokes. Choose **Start from → Cruise** or **On the ground** to set up the flight. In **Engine**, turn on **Cold engine** with the engine stopped to practice priming and starting with the mixture in CUTOFF. In **Pitot-static**, hold an angle of attack to reach the stall warning, then choose **Release and fly level**.
- Open **Start from** to try a preset where available. A switch in **Pulled breakers** is on when the breaker is pulled. Equipment and failure controls depend on the current aircraft and system.
- Start **Preflight** from an overview or **Preflight walk-around** from the options menu. Select the station name to jump to another station. Previous, progress and Next stay on the model even if you hide the inspector. The camera menu includes X-ray during a walk. Use the close button to leave the walk. The walk uses exported ramp poses and pauses the current simulation. Ending the walk restores the previous camera, selection, X-ray setting and inspector visibility. Finishing clears the saved step. The two SR22T equipment configurations have separate progress.
- Space toggles playback, ⌘0 resets the camera, ⌘F opens part search, and ⌥⌘I toggles the inspector. Reduce Motion starts studies paused. Explicit playback is still available.
- The inspector moves below the stage on tall or compact windows. In wide windows it sits alongside the stage. Hide it for a full-size view. Each window owns its simulation and camera. The last model, system and walk progress persist across launches. Live switch settings and camera adjustments last for the session.

### iPhone Duo

On the cover in portrait and on the inner display in landscape, use the side toolbar for playback, X-ray, part search, reset and camera angles. Preflight keeps the walk controls together below the model.

Drag the small divider to give more room to the model or the inspector. Double-tap the divider to restore the default split. The window remembers separate splits for stacked and side-by-side layouts. The selected controls group also survives hiding and reopening the inspector.

Partially fold the Duo with the inspector visible to put the model and inspector on opposite sides of the fold. Rotate to switch between a book layout and a tabletop layout with controls below the model. Open the device flat to restore the adjustable split. The divider also appears on other iPhones and iPads when there’s room to resize both panes.

In the full-screen avionics viewer, **Both** puts one instrument on each side of the fold. Select **PFD** or **MFD** for a zoomable instrument on the left or top. The other instrument stays visible on the right or bottom. Tap it to swap the two.

### Mini G1000 and Perspective+

Open **Avionics** on the C172S, C182T, DA40, SR20 or SR22T. Tap either cockpit display to open it, or choose **PFD** or **MFD** on **Live** and tap its image. When there’s enough room, choose **Both** to compare the live instruments. Tap either display to focus on it. Pinch, double-tap or use the zoom buttons, then drag to pan. Choose **Fit display** to return to the whole instrument. **Done** returns to the inspector with the last focused display selected.

Expand **Flight readings** for numeric values. Under **Controls**, use the sliders for large changes and the adjacent − and + buttons to fine-tune settings such as heading and selected altitude.

- Try **Display backup** to combine flight and engine instruments. Disconnect a display using the failure controls or its electrical feeds. The failed screen goes black and the remaining one switches layout. Selecting a black screen does not restore power.
- The Cessnas and DA40 also show the instruments in **Autopilot**. Try changing the heading bug, selected altitude and CDI source. The C182T also has an EIS page selector in Avionics.
- In the **Pitot-static** component, change **Panel** from **Six-pack** to **G1000** for the single PFD, ADC failure and independent altimeter settings.

These are the website’s study displays. Terrain and waypoints are illustrative. The softkey labels depict the page, and the native controls operate the simulated selections. The app contains no navigation database.

## Development

`ios/Export/` assembles the repository's scenes in Node. It exports indexed meshes, paint atlases, part identities, camera positions, sampled transforms, walk poses and reference text. It also produces `engines.json` with the settled Rust engine states, controls and field offsets. The other studies use a local adapter in `solver.js`. After Rust changes, run `npm run sim:build` before exporting. Xcode checks the exported layout and builds the static library under DerivedData with `ios/build-rust.sh`. Regenerate the ignored `ios/Library/` after changing the catalogues, scenes, export code or solvers. Keep POH references and solver changes in their source modules.

`StudySession` uses Swift and native Rust directly for the standalone engine, carburetor and injector studies. Other studies load JavaScriptCore on demand for the remaining TypeScript model code and call the linked Rust library through `Simulation.swift`. WebAssembly is excluded from the app bundle. The [migration guide](../simulation/README.md) lists the remaining TypeScript responsibilities. The active window advances the simulation at a nominal 20 Hz. Each window sends motion directly to its Metal view. The inspector samples changed values up to five times per second and refreshes immediately after a user command, on pause or when reopened.

The aircraft adapter supplies display inputs, including the aircraft-specific gauge ranges, reference values and custom number formats. Swift passes this snapshot to the native Rust display renderer through `airplane_gdu`. `G1000.swift` paints its commands with Core Graphics and Core Text. The cockpit texture and enlarged display share the same pair of 1024 × 768 images. A background actor paints them, so text layout never holds up the interface. It redraws only the screen that changed and skips samples that a newer one has replaced. Changes in model time alone do not trigger another rasterization. The display sample rate follows the inspector, including while the cockpit is visible with the inspector closed.

While visible parts move, a display link targets 60 Hz. `MotionPlayback` keeps a short history and samples one simulation tick behind the display clock. The renderer interpolates the crank phase and other inputs before evaluating the authored transforms. This preserves fixed shaft pivots, turn counts and the direction of rotation. Manual scrubbing and pause use the exact current crank pose immediately. Exploding or reassembling an engine takes 0.7 seconds. The camera follows the assemblies, and reversing the switch starts from the displayed pose. Moves between systems, stations and focused parts take one second. Model switches discard the old history. Reduce Motion applies the destination immediately.

The clock stops while the scene is inactive or presenting the library, part finder or guide. While paused or in a walk it runs only for a camera move. It also stops when macOS reports that the window is fully covered. Each resumption starts a fresh clock without advancing through the hidden interval. During playback a camera gesture uses the same draw as the moving model. Static views redraw on demand.

`StudyView` uploads only the current model, interpolates sampled poses, and draws on demand with three in-flight material buffers. On iPhone and iPad, the drawable follows the active screen’s native pixel scale. Recalculate it on layout because the Duo’s panels can report the same UIKit scale but have different native scales. Round the final pixel dimensions, keeping gestures in points. The scene uses 4× multisampling. A separate one-pixel ID pass, without multisampling, resolves taps. Airplane systems that reach across the airframe fit the whole airplane to the stage. Smaller systems fit their own parts, and the cockpit keeps its authored close-up. A camera object owned by the study survives replacement of the Metal view during window or display changes.

For engine parts that rotate at a constant ratio, the exporter checks a fixed shaft axis and pivot against every sampled pose. The renderer rotates about that axis before applying any exploded assembly offset. The animation clock retains completed crank cycles so fractional drive ratios stay continuous as the slider passes 720°. Reciprocating and other compound motions retain their sampled tracks.

## Verify

Run the headless and generic simulator checks from the repository root after export.

```sh
npm run ios:test -- --trace /tmp/wasm-frames.json --gdu-trace /tmp/gdu.json
(cd simulation && cargo test --locked && cargo rustc --locked --lib --release --crate-type staticlib)
swiftc -import-objc-header ios/Simulation.h ios/AirplaneSystems/{Library,Transforms,Simulation}.swift \
  ios/Tests/Verify.swift simulation/target/release/libairplane_sim.a -o /tmp/verify-study
/tmp/verify-study /tmp/wasm-frames.json /tmp/gdu.json
xcodebuild -project ios/AirplaneSystems.xcodeproj -scheme AirplaneSystems \
  -configuration Debug -destination 'generic/platform=iOS Simulator' \
  CODE_SIGNING_ALLOWED=NO build
```

The macOS workflow runs the above checks. Use ⌘U or the following command with an available simulator for the hosted Metal and UI suites. Use a fresh result bundle path each time.

```sh
xcrun simctl list devices available
xcodebuild -project ios/AirplaneSystems.xcodeproj -scheme AirplaneSystems \
  -configuration Debug -destination "platform=iOS Simulator,id=$SIMULATOR_UDID" \
  -parallel-testing-enabled NO -resultBundlePath /tmp/Study.xcresult test
xcrun xcresulttool export attachments --path /tmp/Study.xcresult --output-path /tmp/Study-images
```

The Metal test renders each system to a readable texture and keeps named attachments in the result bundle. Check them visually against the corresponding web scenes. A nonblank render alone cannot establish projection, material or simulation parity. The printed serial frame timings include command completion at 1280 × 960 offscreen. Use Instruments on hardware for sustained display pacing, power and thermal behavior.

The iOS test `testMetalDrawableMatchesActiveDisplay` checks the Metal texture against the current screen in two viewport sizes. Run it on each display when testing a change to rendering resolution.

For display changes, pause a study, select a part, change a switch and zoom. Use Device Hub to open, partially fold, rotate and close an iPhone Duo, or resize an iPad window. Confirm that the model, selection, switch, orbit and zoom persist. Capture the active display with `xcrun simctl io "$SIMULATOR_UDID" screenshot --display=ID output.png`. The tested Duo exposed display 1 outside and 3 inside.

To repeat the Duo transition test, start the simulator closed and upright. Run the following command from the repository root. In Device Hub, follow each `Duo ready for` prompt in the test log. The test waits up to 90 seconds for each pose.

```sh
xcodebuild -project ios/AirplaneSystems.xcodeproj -scheme AirplaneSystems \
  -configuration Debug -destination "platform=iOS Simulator,id=$SIMULATOR_UDID" \
  -parallel-testing-enabled NO -resultBundlePath /tmp/Duo.xcresult \
  -only-testing:AirplaneSystemsUITests/StudyUITests/testDuoPoseChanges \
  'OTHER_SWIFT_FLAGS=$(inherited) -DTEST_DUO_POSES' test
xcrun xcresulttool export attachments --path /tmp/Duo.xcresult --output-path /tmp/Duo-images
```

Choose **Partially Open** for Book, **Rotate Right** for Tabletop, **Open** for Open portrait, **Rotate Right** for Open landscape, then **Closed** and rotate back to upright. The test checks selection, zoom and playback at each step. Back on the cover, it checks that BAT 2 is still off and the Power control group is still selected. Its attachments include the active screen at each step.

On Linux with x86Sim, boot an iPhone Duo that is free for testing and run `ios/Tests/duo-poses.sh DEVICE` with its name. The script builds the opt-in suite in separate DerivedData, installs it on that simulator and drives the hinge and rotation from the XCTest activity log. It finishes on the upright cover. The x86Sim results directory printed at the end contains the screenshots and JUnit report.

### Refresh library previews

The library and Mac sidebar use transparent previews in the shared asset catalog. Browsing does not load an extra aircraft. After changing a model’s geometry, paint or overview camera, regenerate the offline library, then run the Mac render test from the repository root.

```sh
xcodebuild -project ios/AirplaneSystems.xcodeproj -scheme AirplaneSystemsMac \
  -configuration Debug -destination 'platform=macOS' \
  -only-testing:AirplaneSystemsMacTests/StudyTests/testEveryBundledViewRendersInMetal \
  'SWIFT_ACTIVE_COMPILATION_CONDITIONS=$(inherited) EXPORT_LIBRARY_PREVIEWS' test
```

Open the temporary directory printed after `Library previews` in the test log. Review the transparent PNGs and copy the updated `preview-*.imageset` directories into `ios/AirplaneSystems/Assets.xcassets/`. This opt-in export uses the solid overview at 840 × 640 pixels. It crops transparent margins and scales to fit 192 × 144 pixels.

## Compare with the web application

Build and start the existing site on loopback in another terminal. After the hosted tests finish, export the result attachments as above. The comparison tool uses Playwright only on the development Mac. It selects the web system rail for aircraft and the corresponding part visibility controls for engines, then pairs the captures with Metal images by model and system ID.

```sh
npx playwright install chromium
node ios/Tests/compare.mjs /tmp/Study-images http://127.0.0.1:3000/
# After a renderer-only change, reuse the web captures in the same output directory.
node ios/Tests/compare.mjs /tmp/New-Study-images --reuse
```

Review the sheets under `.shots/ios-comparison/`. Each pair has Metal on the left and the web viewport on the right. Screenshots can differ in framing, overlay text and animation phase. Re-capture both sets when the source scenes change.

## Profile a study

Run the app once from Xcode to install it on the simulator. For an Instruments capture, use a fresh output path and a booted simulator. This example launches the IO-390. Replace the model and its matching system argument together to profile another study.

```sh
xcrun xctrace record --template 'Time Profiler' --instrument SwiftUI \
  --device "$SIMULATOR_UDID" --time-limit 20s --output /tmp/Engine.trace \
  --launch -- com.andyfangdz.AirplaneSystems -model io390 -system.io390 overview
open /tmp/Engine.trace
```

For the Mac, launch the Release app, select IO-390 Overview and leave the inspector open. Keep the same window size and display scale across runs. Use the process ID from Activity Monitor to capture the live app.

```sh
xcrun xctrace record --template 'Time Profiler' --instrument SwiftUI \
  --attach "$APP_PID" --time-limit 10s --output /tmp/StudyMac.trace
open /tmp/StudyMac.trace
```

Compare equal time ranges in the SwiftUI update table. For animation checks, record both the presented time and the crank phase of each drawable. Repeat with the camera stationary and orbiting. Multiple frames with the same phase can mask a slow animation. Then hide the inspector, pause and fully cover the window in separate trials. Check that the clock resumes without skipping when the window returns. [Mac measurements](VALIDATION.md#animation-pacing) include a scripted camera orbit.

The tested simulator produced CPU samples but no SwiftUI update records. Use Product → Profile on hardware to measure invalidations and frame pacing. Compare a moving study with the same study paused, then repeat while switching models and resizing. Inspect frame intervals and camera response separately from the 20 Hz simulation updates. Enable Metal API Validation in the scheme diagnostics for correctness checks and disable it when collecting performance numbers.
