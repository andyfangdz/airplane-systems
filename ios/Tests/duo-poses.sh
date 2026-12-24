#!/usr/bin/env bash
# Run the opt-in XCTest on a booted x86Sim iPhone Duo.
set -euo pipefail
phone=${1:?Usage: duo-poses.sh DEVICE}
cd "$(dirname "$0")/../.."
derived="${XDG_CACHE_HOME:-$HOME/.cache}/airplane-systems/duo-poses"
mkdir -p "$derived"

(
  eval "$(x86sim dev env)"
  export PATH="$PATH:/usr/bin/core_perl"
  x86sim tool xcodebuild -project ios/AirplaneSystems.xcodeproj -scheme AirplaneSystems \
    -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath "$derived" \
    CODE_SIGNING_ALLOWED=NO ENABLE_DEBUG_DYLIB=NO CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER=/usr/bin/gcc \
    "OTHER_SWIFT_FLAGS=\$(inherited) -DTEST_DUO_POSES" build-for-testing
) >"$derived/build.log" 2>&1 || { tail -60 "$derived/build.log" >&2; exit 1; }

sim() { x86sim --phone "$phone" "$@"; }
hinge() { sim raw "hinge $1 700"; }

wait_for_screen() {
  local display=$1 shape=$2 state attempt
  for ((attempt = 0; attempt < 20; attempt++)); do
    state=$(sim snapshot 2>/dev/null) || state=''
    if [[ $state =~ ([0-9]+)x([0-9]+)" pt · $display screen" ]]; then
      local width=${BASH_REMATCH[1]} height=${BASH_REMATCH[2]}
      if [[ $shape == wide ]] && ((width > height)); then return; fi
      if [[ $shape == tall ]] && ((height > width)); then return; fi
    fi
    sleep 1
  done
  echo "Timed out waiting for the $shape $display screen" >&2
  return 1
}

# The test selects and zooms a part on the upright cover before its first prompt.
sim orientation portrait
hinge 0
sim test --xctestrun "$derived"/Build/Products/AirplaneSystems_iphonesimulator*-arm64.xctestrun \
  --only-testing AirplaneSystemsUITests/StudyUITests/testDuoPoseChanges --no-screen-recording 2>&1 |
  while IFS= read -r line; do
    printf '%s\n' "$line"
    case "$line" in
      *'Duo ready for Book')
        # Rotating after the inner screen takes over clears x86Sim's stale
        # blur. Approach Book from Tabletop so XCTest captures the final pose.
        sim orientation landscapeLeft
        wait_for_screen outer wide
        hinge 135
        wait_for_screen inner tall
        sim orientation portrait
        ;;
      *'Duo ready for Tabletop') sim orientation landscapeLeft ;;
      *'Duo ready for Open portrait') hinge 180 ;;
      *'Duo ready for Open landscape') sim orientation portrait ;;
      *'Duo ready for Closed again') hinge 0 ;;
    esac
  done
