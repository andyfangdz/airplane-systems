#!/bin/bash
# Xcode builds every requested architecture. Keep products in DerivedData and
# never install a toolchain, contact a registry or sign anything in this phase.
set -euo pipefail
export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"
cd "$SRCROOT/../simulation"
if ! command -v cargo >/dev/null; then
  echo "error: Install Rust and Apple targets as described in ios/README.md" >&2
  exit 1
fi
# Match build.mjs without requiring Node in Xcode or in a standalone archive.
# A matching pair of old generated files is insufficient after a Rust edit.
export LC_ALL=C
source_digest=$({
  cat Cargo.toml Cargo.lock
  separator=''
  for source in src/*.rs; do
    printf '%s' "$separator"
    cat "$source"
    separator=$'\n'
  done
} | shasum -a 256 | cut -d' ' -f1)
if ! cmp -s layout.generated.ts "$SRCROOT/Library/simulation.layout" ||
   [[ "$(head -n 1 layout.generated.ts)" != *"Source SHA-256 $source_digest" ]]; then
  echo "error: Rebuild the Rust layouts and native studies with npm run sim:build && npm run ios:build." >&2
  exit 1
fi
target_dir="$PROJECT_TEMP_DIR/airplane-rust"
slices=()
for arch in $ARCHS; do
  case "$PLATFORM_NAME/$arch" in
    macosx/arm64) target=aarch64-apple-darwin ;;
    macosx/x86_64) target=x86_64-apple-darwin ;;
    iphonesimulator/arm64) target=aarch64-apple-ios-sim ;;
    iphonesimulator/x86_64) target=x86_64-apple-ios ;;
    iphoneos/arm64) target=aarch64-apple-ios ;;
    *) echo "error: Unsupported simulation target $PLATFORM_NAME/$arch" >&2; exit 1 ;;
  esac
  cargo rustc --offline --locked --lib --release --target "$target" --target-dir "$target_dir" --crate-type staticlib
  slices+=("$target_dir/$target/release/libairplane_sim.a")
done
xcrun lipo -create "${slices[@]}" -output "$DERIVED_FILE_DIR/libairplane_sim.a"
