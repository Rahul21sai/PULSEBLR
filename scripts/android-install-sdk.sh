#!/usr/bin/env bash
# Both build workflows call this on the secret-free runner, after setup-android.
set -euo pipefail

sdk_root=$(realpath "${ANDROID_HOME:?setup-android did not expose ANDROID_HOME}")
sdkmanager_bin=$(realpath "$(command -v sdkmanager)")
tools_dir=$(dirname "$(dirname "$sdkmanager_bin")")
case "$tools_dir" in
  "$sdk_root"/cmdline-tools/*) ;;
  *) echo "sdkmanager is outside the configured Android SDK root" >&2; exit 1 ;;
esac
if ! grep -Fxq 'Pkg.Revision=16.0' "$tools_dir/source.properties" ||
   [[ -e "$tools_dir/bin/android" ]] || grep -q 'Android CLI' "$sdkmanager_bin"; then
  echo 'Expected classic Android command-line tools 16.0 (build 12266719)' >&2
  exit 1
fi

# Bounded input lets the pipe complete when all licenses have already been accepted.
# An unbounded yes process would exit 141 under pipefail on that successful path.
printf 'y\n%.0s' {1..32} | "$sdkmanager_bin" --sdk_root="$sdk_root" --licenses > /dev/null
"$sdkmanager_bin" --sdk_root="$sdk_root" --install "platform-tools" "platforms;android-36" "build-tools;36.0.0"

printf 'ANDROID_SDK_ROOT=%s\nSDKMANAGER_BIN=%s\n' "$sdk_root" "$sdkmanager_bin" >> "${GITHUB_ENV:?missing GitHub environment file}"
