#!/usr/bin/env bash
set -euo pipefail
# The integration pair is tiny and uses the real Deltos updater Java source.
# Only its isolated fixture app can use the emulator's host HTTP endpoint.
pkg=com.marcusdhaynes.deltos.stable
legacy=com.marcusdhaynes.deltos
w=$(mktemp -d)
server=
cleanup() {
  r=$?
  if ((r)); then
    adb logcat -d -s DeltosUpdates:I PackageInstaller:I AndroidRuntime:E '*:S' || true
    adb shell dumpsys jobscheduler "$pkg" || true
  fi
  if [[ -n "$server" ]]; then kill "$server" || true; fi
  rm -rf "$w"
}
trap cleanup EXIT
tools=$ANDROID_HOME/build-tools/36.0.0
jar=$ANDROID_HOME/platforms/android-36/android.jar
mkdir -p "$w/src" "$w/classes" "$w/dex" "$w/feed/deltos-android-feed" "$w/feed/deltos-android-2"
export FIXTURE_PASS
FIXTURE_PASS="$(openssl rand -hex 24)"
keytool -genkeypair -noprompt -keystore "$w/fixture.p12" -storetype PKCS12   -storepass:env FIXTURE_PASS -keypass:env FIXTURE_PASS -alias fixture   -keyalg RSA -keysize 3072 -validity 7 -dname "CN=Deltos updater emulator fixture"
pin=$(keytool -exportcert -keystore "$w/fixture.p12" -storepass:env FIXTURE_PASS -alias fixture | sha256sum | cut -d' ' -f1)
cp native/android/DeltosUpdates.java "$w/src/"
cat > "$w/src/DeltosUpdateConfig.java" <<EOF
package com.marcusdhaynes.updates;
final class DeltosUpdateConfig { static final String CERT = "$pin"; static final boolean FIXTURE = true; }
EOF
cat > "$w/src/FixtureActivity.java" <<'EOF'
package com.marcusdhaynes.updates;
import android.app.Activity;
import android.os.Bundle;
import android.widget.TextView;
public final class FixtureActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (!getPreferences(0).contains("original"))
            getPreferences(0).edit().putString("original", "Deltos QA marker").commit();
        TextView view = new TextView(this);
        view.setText(getPreferences(0).getString("original", ""));
        setContentView(view);
    }
}
EOF
cat > "$w/AndroidManifest.xml" <<EOF
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="$pkg">
  <uses-permission android:name="android.permission.INTERNET"/>
  <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE"/>
  <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES"/>
  <uses-permission android:name="android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION"/>
  <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED"/>
  <application android:label="Deltos Updater Fixture" android:usesCleartextTraffic="true">
    <provider android:name="com.marcusdhaynes.updates.DeltosUpdates" android:authorities="$pkg.update" android:exported="false"/>
    <service android:name="com.marcusdhaynes.updates.DeltosUpdates\$UpdateJob" android:permission="android.permission.BIND_JOB_SERVICE" android:exported="false"/>
    <receiver android:name="com.marcusdhaynes.updates.DeltosUpdates\$Result" android:exported="false"/>
    <activity android:name="com.marcusdhaynes.updates.FixtureActivity" android:exported="true"/>
  </application>
</manifest>
EOF
javac --release 8 -cp "$jar" -d "$w/classes" "$w/src/"*.java
(cd "$w/classes"; jar cf "$w/all.jar" .)
"$tools/d8" --lib "$jar" --min-api 31 --output "$w/dex" "$w/all.jar"
for version in 1 2; do
  raw="$w/raw-$version.apk"
  "$tools/aapt2" link -I "$jar" --manifest "$w/AndroidManifest.xml" -o "$raw" \
    --min-sdk-version 31 --target-sdk-version 36 --version-code "$version" --version-name "fixture-$version"
  zip -q -j "$raw" "$w/dex/classes.dex"
  "$tools/zipalign" -f -p 4 "$raw" "$w/aligned.apk"
  "$tools/apksigner" sign --ks "$w/fixture.p12" --ks-key-alias fixture \
    --ks-pass env:FIXTURE_PASS --key-pass env:FIXTURE_PASS --out "$w/$version.apk" "$w/aligned.apk"
  "$tools/apksigner" verify --verbose --print-certs "$w/$version.apk" > "$w/$version.signer"
  DELTOS_ANDROID_CERT_SHA256="$pin" node scripts/verify-android-signer.mjs "$w/$version.signer"
done
cp "$w/2.apk" "$w/feed/deltos-android-2/Deltos.apk"
python3 - "$w" "$pkg" "$pin" <<'PY'
import hashlib, json, sys
from pathlib import Path
root, package, pin = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
apk = root / 'feed/deltos-android-2/Deltos.apk'
(root / 'feed/deltos-android-feed/deltos-update.json').write_text(json.dumps(dict(
    packageName=package, signerSha256=pin, versionCode=2, size=apk.stat().st_size,
    sha256=hashlib.sha256(apk.read_bytes()).hexdigest(), tag='deltos-android-2', file=apk.name)))
PY
version_code() { adb shell dumpsys package "$pkg" | sed -n 's/.*versionCode=\([0-9]*\).*/\1/p' | head -1; }
install_time() { adb shell dumpsys package "$pkg" | grep firstInstallTime | head -1; }
focus() { adb shell dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity' || true; }
# Install exact existing beta into the clean emulator first. It must remain untouched.
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
  'https://github.com/marcusdhaynes/Deltos/releases/download/v0.1.239/Deltos-Android-Beta-195af98a51d5fb6417c35c45c08282d112798b32.apk' \
  -o "$w/legacy.apk"
echo "3ef4a69c0b2c6ab35a683e9a3f298ab196f3a502d5b3709d3c39c1ba93ba9356  $w/legacy.apk" | sha256sum -c
adb install "$w/legacy.apk"
legacy_state() { adb shell dumpsys package "$legacy" | grep -E 'versionCode=1239 |firstInstallTime='; }
legacy_initial="$(legacy_state)"
[[ "$legacy_initial" = *versionCode=1239* && "$legacy_initial" = *firstInstallTime=* ]]
legacy_marker="/sdcard/Android/data/$legacy/files/legacy-marker"
adb shell "mkdir -p /sdcard/Android/data/$legacy/files && echo legacy-keep > $legacy_marker"
# ADB installs only the legacy and new baseline, never the target.
adb install "$w/1.apk"
adb shell appops set --uid "$pkg" REQUEST_INSTALL_PACKAGES allow
adb logcat -c
adb shell am start -W -n "$pkg/com.marcusdhaynes.updates.FixtureActivity"
adb logcat -d -s DeltosUpdates:I '*:S' | grep 'Updater schedule result 1'
job_state=$(adb shell cmd jobscheduler get-job-state "$pkg" 21337)
echo "Android JobScheduler state: $job_state"
[[ "$job_state" = *waiting* || "$job_state" = *pending* || "$job_state" = *ready* ]]
marker="/sdcard/Android/data/$pkg/files/upgrade-marker"
adb shell "mkdir -p /sdcard/Android/data/$pkg/files && echo preserve-me > $marker"
initial=$(install_time)
test -n "$initial"
test "$(version_code)" = 1
adb shell input keyevent KEYCODE_HOME
for i in $(seq 1 20); do
  current_focus=$(focus)
  if [[ "$current_focus" = *launcher* ]]; then break; fi
  if [[ "$i" = 5 ]]; then adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.HOME; fi
  sleep 1
done
[[ "$current_focus" = *launcher* ]]
# A fixture-only minimum latency after initial launch leaves the usual two-minute
# quiet guard intact. Android schedules the job; no command forces it to run.
python3 -m http.server 8765 --bind 127.0.0.1 --directory "$w/feed" > "$w/server.log" 2>&1 &
server=$!
for i in $(seq 1 47); do
  current_focus=$(focus)
  [[ "$current_focus" = *launcher* ]]
  version=$(version_code)
  echo "Poll $i: version=$version, $current_focus"
  if [[ "$version" = 2 ]]; then
    test "$(install_time)" = "$initial"
    test "$(adb shell cat "$marker")" = preserve-me
    test "$(legacy_state)" = "$legacy_initial"
    test "$(adb shell cat "$legacy_marker")" = legacy-keep
    echo 'Legacy v0.1.239 coexists; its original install timestamp and data marker are unchanged.'
    adb logcat -d -s DeltosUpdates:I '*:S' > "$w/update.log"
    grep 'Android started update job 21337' "$w/update.log"
    grep 'Android install result 0 for version 2' "$w/update.log"
    adb shell dumpsys jobscheduler "$pkg"
    cat "$w/server.log"
    echo "PASS: Deltos updater installed the signed successor naturally in the background without installer interaction."
    exit 0
  fi
  test "$version" = 1
  sleep 15
done
cat "$w/server.log"
echo "Timed out without a verified update"
exit 1
