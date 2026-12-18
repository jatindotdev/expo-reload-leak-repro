#!/usr/bin/env bash
# Restarts the repro app N times in one process and records memory after each restart.
#
#   scripts/measure.sh android [restarts] [label]
#   scripts/measure.sh ios     [restarts] [label]
#
# Needs a release build of this app installed. Writes results/<platform>-<label>.csv.
# Env: ANDROID_SERIAL (adb device), IOS_UDID (simulator, default: the booted one),
#      SETTLE_SECONDS (wait after each restart before measuring, default 5),
#      CYCLE_TIMEOUT (seconds to wait for a restart, default 60),
#      IOS_RESTART_DELAY_MS (time between restarts on iOS, default 15000; keep it above
#      SETTLE_SECONDS plus a few seconds to measure).
set -euo pipefail

PLATFORM=${1:?usage: measure.sh android|ios [restarts] [label]}
RESTARTS=${2:-15}
LABEL=${3:-run}
APP_ID=com.example.expo55464
SETTLE_SECONDS=${SETTLE_SECONDS:-5}
CYCLE_TIMEOUT=${CYCLE_TIMEOUT:-60}

ROOT=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$ROOT/results"
OUT="$ROOT/results/$PLATFORM-$LABEL.csv"

wait_until() {
  local deadline=$((SECONDS + CYCLE_TIMEOUT))
  until "$@"; do
    if ((SECONDS >= deadline)); then
      echo "Timed out after ${CYCLE_TIMEOUT}s waiting for: $*" >&2
      exit 3
    fi
    sleep 1
  done
}

# ---------------------------------------------------------------- Android
adb_() { adb ${ANDROID_SERIAL:+-s "$ANDROID_SERIAL"} "$@"; }

android_reached() {
  adb_ logcat -d -s ReactNativeJS:V | grep -Eq "\[repro\] cycle $1[[:space:]]*$"
}

android_measure() {
  local cycle=$1 pid mem summary alloc pss threads
  pid=$(adb_ shell pidof "$APP_ID" | tr -d '\r')
  mem=$(adb_ shell dumpsys meminfo "$pid" | tr -d '\r')
  # App Summary line "Native Heap:  <Pss(KB)>  <Rss(KB)>" (the headline number).
  summary=$(awk '/^ *Native Heap: +[0-9]/ { print $3 "," $4; exit }' <<<"$mem")
  # Native Heap row of the main table: Heap Alloc is the second-to-last column (KB).
  alloc=$(awk '/^ *Native Heap +[0-9]/ { print $(NF-1); exit }' <<<"$mem")
  pss=$(awk '/TOTAL PSS:/ { print $3; exit } /^ *TOTAL +[0-9]/ { print $2; exit }' <<<"$mem")
  threads=$(adb_ shell ps -T -p "$pid" | tr -d '\r' | tail -n +2)
  printf '%s,%s,%s,%s,%s,%s,%s,%s,%s\n' "$cycle" "$pid" "$summary" "$alloc" "$pss" \
    "$(grep -c ncFunctionQueue <<<"$threads" || true)" \
    "$(grep -c hades <<<"$threads" || true)" \
    "$(grep -c mqt_v_js <<<"$threads" || true)" \
    "$(wc -l <<<"$threads" | tr -d ' ')"
}

run_android() {
  echo "cycle,pid,summary_native_heap_pss_kb,summary_native_heap_rss_kb,native_heap_alloc_kb,total_pss_kb,async_function_queue_threads,hades_threads,mqt_v_js_threads,total_threads" >"$OUT"
  adb_ shell am force-stop "$APP_ID"
  adb_ logcat -c
  adb_ shell am start -n "$APP_ID/.MainActivity" >/dev/null
  for ((cycle = 0; cycle <= RESTARTS; cycle++)); do
    if ((cycle > 0)); then
      adb_ shell am start -a android.intent.action.VIEW -d "expo55464://restart" "$APP_ID" >/dev/null
    fi
    wait_until android_reached "$cycle"
    sleep "$SETTLE_SECONDS"
    android_measure "$cycle" | tee -a "$OUT"
  done
}

# ---------------------------------------------------------------- iOS
ios_state_file() {
  echo "$(xcrun simctl get_app_container "$IOS_UDID" "$APP_ID" data)/Documents/repro-state.json"
}

ios_reached() {
  grep -q "\"cycle\":$1,.*\"pendingReload\":false" "$(ios_state_file)" 2>/dev/null
}

ios_measure() {
  local cycle=$1 pid=$2 footprint threads
  # `footprint` prints e.g. "Footprint: 228 MB"; convert to KB.
  footprint=$(footprint "$pid" 2>/dev/null | awk '/Footprint:/ {
    for (i = 1; i <= NF; i++) if ($i == "Footprint:") { v = $(i + 1); u = $(i + 2) }
    if (u == "GB") v *= 1048576; else if (u == "MB") v *= 1024; else if (u == "B") v /= 1024
    printf "%d", v; exit }')
  threads=$(ps -M -p "$pid" | tail -n +2 | wc -l | tr -d ' ')
  printf '%s,%s,%s,%s,%s,%s\n' "$cycle" "$pid" "$footprint" "$threads" "$(ios_class_count "$pid")" \
    "$(ios_app_context_count "$pid")"
}

# Number of live Expo AppContext objects, from `heap` (one per React instance that is still alive).
ios_app_context_count() {
  heap "$1" 2>/dev/null |
    awk '$4 == "EXAppContext" || $4 ~ /^ExpoModulesCore\.AppContext$/ { n += $1 } END { print n + 0 }'
}

# Number of Objective-C classes in the process. Attaches lldb for a moment, then detaches.
# Set IOS_CLASS_COUNT=0 to skip.
ios_class_count() {
  [[ "${IOS_CLASS_COUNT:-1}" == 1 ]] || return 0
  lldb --batch -p "$1" -o 'expr (int)objc_getClassList(NULL, 0)' -o 'process detach' 2>/dev/null |
    awk '/^\(int\)/ { print $NF; exit }'
}

run_ios() {
  IOS_UDID=${IOS_UDID:-$(xcrun simctl list devices booted | sed -n 's/.*(\([0-9A-F-]\{36\}\)) (Booted).*/\1/p' | head -1)}
  [[ -n "$IOS_UDID" ]] || { echo "No booted simulator; set IOS_UDID" >&2; exit 1; }
  echo "cycle,pid,phys_footprint_kb,total_threads,objc_classes,app_contexts" >"$OUT"
  xcrun simctl terminate "$IOS_UDID" "$APP_ID" 2>/dev/null || true
  local pid
  pid=$(xcrun simctl launch "$IOS_UDID" "$APP_ID" | awk '{ print $NF }')
  # The simulator asks "Open in expo-55464?" for every link, so iOS sends one link and the
  # app restarts itself every IOS_RESTART_DELAY_MS. Tap Open when the dialog shows.
  for ((cycle = 0; cycle <= RESTARTS; cycle++)); do
    wait_until ios_reached "$cycle"
    sleep "$SETTLE_SECONDS"
    ios_measure "$cycle" "$pid" | tee -a "$OUT"
    if ((cycle == 0 && RESTARTS > 0)); then
      xcrun simctl openurl "$IOS_UDID" "expo55464://run?count=$RESTARTS&delayMs=${IOS_RESTART_DELAY_MS:-15000}"
      echo "Tap Open in the simulator's dialog" >&2
    fi
  done
}

case "$PLATFORM" in
  android) run_android ;;
  ios) run_ios ;;
  *) echo "usage: measure.sh android|ios [restarts] [label]" >&2; exit 1 ;;
esac

echo "Saved $OUT"
