# Airplane Systems for iPhone and iPad

The app runs offline on iOS and iPadOS 17 or later. It uses SwiftUI for navigation, forms, menus and sheets, and MetalKit for 3D rendering and picking. The app has no web view, local server or network requirement.

> Unofficial study aid. Always use the POH or AFM and supplements for your aircraft and serial number.

## Open in Xcode

Use Xcode 16 or later. If your download already contains `ios/Library/library.json` and the mesh files, open `ios/AirplaneSystems.xcodeproj` directly. Select **AirplaneSystems**, choose an iPhone or iPad simulator and run with ⌘R.

From a repository checkout, generate the local library first. Run these commands from the repository root with the Node and npm versions in the main README.

```sh
npm ci
npm run ios:build
npm run ios:test
open ios/AirplaneSystems.xcodeproj
```

For physical devices, select your development team in **Signing & Capabilities** and use a bundle identifier registered to that team. The project uses `com.andyfangdz.AirplaneSystems` by default. It contains no signing credentials.

## Study a system

- Choose a model in the library. Tap the title to choose a system. The inspector lists controls, alerts, readings, reference notes and any selected part.
- Drag the model to orbit, pinch to zoom, pan with two fingers or double-tap to reset. Tap a part to inspect it. The parts list and camera menu provide alternatives to direct manipulation.
- Use **Study options** for the walk-around, simulation reset and study guide. The model and system reopen on launch. The walk resumes at the last item until you finish it. Each open window keeps its own live simulation state.
- Press Space to pause or play, ⌘0 to reset the camera, ⌘F to find a part and ⌥⌘I to toggle the inspector.

The layout responds to the detail pane's available space. The inspector sits under the model in compact windows and beside it in larger windows. Very short windows use a horizontal layout. The Metal surface stays mounted as the layout changes. The overview camera fits the projected model bounds to the new viewport, retaining the user's orbit, pan and zoom.

## Implementation and scope

`npm run ios:build` assembles the existing scenes in Node and exports indexed meshes, painted liveries, part metadata, camera positions, sampled transforms, walk-around items and reference text. It also bundles the headless simulation code and precomputes settled engine presets. Run it again after changing the source catalogues, scenes or solvers. The generated `ios/Library/` folder is ignored by Git and copied into the app by Xcode.

At runtime, Apple's JavaScriptCore executes the bundled model logic in a local context. Swift sends control values and elapsed time, then decodes readings, available controls, alerts and motion. No HTML, CSS or browser renderer is involved. The renderer loads the selected model, interpolates rotations and translations in Swift and draws solid and translucent passes in Metal. A single-pixel ID pass identifies tapped parts.

This edition includes 20 models, 165 views and 453 preflight study items. It uses the default equipment configuration. The 3D finishes and moving assemblies are approximations. Some optional equipment is covered only in the notes. Walks show the current model and highlight mapped parts without performing checks or setting up a ramp scenario. The web edition's full instrument screens, wiring diagrams, flow particles, autopilot panels, parachute animations, some engine internals and optional configurations are outside this version. The C-5 replay is silent and omits terrain.

## Verify

After generating the library, run the native checks on macOS from the repository root.

```sh
npm run ios:test
swiftc ios/AirplaneSystems/{Library,Transforms}.swift ios/Tests/Verify.swift -o /tmp/verify-study
/tmp/verify-study
xcodebuild -project ios/AirplaneSystems.xcodeproj -scheme AirplaneSystems \
  -configuration Debug -destination 'generic/platform=iOS Simulator' \
  CODE_SIGNING_ALLOWED=NO build
```

The macOS workflow runs these checks. The JavaScript tests check mesh indices, part references, controls, preset resets, interlocks and motion tracks. The Swift checks exercise asset decoding, JavaScriptCore output, camera projection and layout. A Foundation-only subset can run on Linux by compiling just `Library.swift` and `Verify.swift`.

Before release, verify the app on Apple hardware or in Simulator.

1. Use an iPhone Duo simulator in a compatible Device Hub. Switch between outer and inner displays, rotate, try partial folds and resize Split View. Change a switch and zoom the model before resizing. Verify that the selection, switch and camera persist.
2. On iPad, resize the window with the library visible and hidden. Check all controls, sheets, keyboard shortcuts and the Home indicator area in both orientations.
3. Check VoiceOver, accessibility text sizes, Reduce Motion, light and dark appearances. Confirm that the parts list and camera presets work with no gestures on the model.
4. Test picking through X-ray, switching models, a preflight step, an engine preset and one flight replay offline. Profile the largest scenes on a physical device.
