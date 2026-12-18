# Expo reload leak repro

A blank Expo app that recreates its React instance in the same process, over and over, and measures native memory after each restart. Repro for [expo/expo#55464](https://github.com/expo/expo/issues/55464).

Found in an app I'm making, where a long-lived Android process ended in an out-of-memory abort after enough restarts.

## What it shows

Every reload (`reloadAppAsync()`, an `expo-updates` restart, a dev reload) registers the Expo views again, and the old ones are never freed.

- **Android:** each reload registers every Expo Fabric view again under a new component handle, and leaks one `expo.modules.AsyncFunctionQueue` thread. Native Heap grows about 2.5 MB per reload. The patch in `patches/` fixes both.
- **iOS, SDK 58:** each reload creates a new Objective-C class for every Expo view (about 150 classes per reload here). Fixed in SDK 59 by [expo/expo#51024](https://github.com/expo/expo/pull/51024).
- **iOS, both SDKs:** phys_footprint still grows about 4 to 5 MB per reload, with flat classes (on 59) and one live `AppContext`. Cause not found yet.

## What's in it

| Folder | expo | react-native | expo-modules-core | @expo/ui | expo-image |
|---|---|---|---|---|---|
| [`sdk59/`](sdk59) (beta) | 59.0.4 | 0.89.1 | 59.0.4 | 59.0.4 | 59.0.3 |
| [`sdk58/`](sdk58) | 58.1.4 | 0.88.2 | 58.2.3 | 58.2.0 | 58.0.19 |

The two apps are the same code; only the versions differ.

- New Architecture, Hermes, release builds
- One screen: a few `@expo/ui` views (Jetpack Compose on Android, SwiftUI on iOS) and an `expo-image` view
- No other libraries: no navigation, no Reanimated, no Sentry
- `src/app.tsx`: the screen and the restart loop
- `src/cycle-state.ts`: the cycle count, kept in a file so it survives restarts
- `scripts/measure.sh`: runs N restarts and writes one CSV row per restart to `results/`
- `scripts/fix.mjs` and `patches/`: the suggested Android fix, off by default
- `results/`: the runs below

## How it restarts

- `reloadAppAsync()` from `expo`, which works in release builds:
  - Android: `ReactDelegate.reload()`, a new React instance in the same process
  - iOS: `RCTTriggerReloadCommandListeners`
- This is the path an `expo-updates` restart takes, without an update server.
- Each instance logs `[repro] cycle N` and shows N on screen. A cold start is cycle 0.
- Ways to restart:
  - `expo55464://restart`: once (what `measure.sh` sends on Android)
  - `expo55464://run?count=15&delayMs=5000`: 15 times on its own
  - the **Restart once** and **Run 15 restarts** buttons
  - `EXPO_PUBLIC_RESTARTS=15` at build time: a cold start runs 15 restarts on its own

## Run it

Needs pnpm 12, Node LTS, the Android SDK with an emulator or device, and Xcode with a simulator. Run everything inside `sdk59/` or `sdk58/`.

```sh
cd sdk59
pnpm install
pnpm typecheck
pnpm fix status    # expo-modules-core fix: OFF
```

`sdk59/pnpm-workspace.yaml` lists the SDK 59 beta packages under `minimumReleaseAgeExclude`, so pnpm installs them even if your config holds back packages published in the last few days.

### Android

```sh
pnpm android:release                    # release build, signed with the debug key
scripts/measure.sh android 15 unpatched
```

- For an emulator only, `ORG_GRADLE_PROJECT_reactNativeArchitectures=arm64-v8a` speeds up the build.
- `measure.sh` cold-starts the app, then for each cycle sends `expo55464://restart`, waits for `[repro] cycle N` in logcat, waits 5 s (`SETTLE_SECONDS`), and records:
  - `dumpsys meminfo`: App Summary `Native Heap:` Pss and Rss, the Native Heap Heap Alloc, and TOTAL PSS
  - threads from `ps -T`: `ncFunctionQueue` (`ps` keeps the last 15 characters of `expo.modules.AsyncFunctionQueue`), `hades`, `mqt_v_js`, and the total
  - the pid, to show every cycle ran in one process
- Check by hand:

  ```sh
  adb shell dumpsys meminfo com.example.expo55464 | grep "Native Heap:"
  adb shell ps -T -p $(adb shell pidof com.example.expo55464) | grep -c ncFunctionQueue
  ```

### iOS

```sh
pnpm ios:release --device "<simulator name>"
scripts/measure.sh ios 15 unpatched
```

- The simulator asks "Open in expo-55464?" for every link, so the script sends one `run` link (tap **Open**) and the app restarts itself every 15 s (`IOS_RESTART_DELAY_MS`).
- Release builds don't print `console.log`, so the script reads the cycle from the app's state file in the simulator container.
- It records `footprint` (phys_footprint), the thread count, the number of Objective-C classes (`objc_getClassList`, by attaching `lldb` for a moment; `IOS_CLASS_COUNT=0` skips it), and live Expo `AppContext` objects from `heap`.

## The fix (Android)

`patches/expo-modules-core@<version>.patch`, the fix suggested in #55464. It changes two files:

- `FabricComponentsRegistry.cpp`: one flavor string per component name for the whole process, so the component handle stays the same and React Native's shared provider registry skips repeats
- `AppContext.kt`: keeps the `HandlerThread` and calls `quitSafely()` in `onDestroy()`

Switch it on and off:

```sh
pnpm fix on                 # adds patchedDependencies to pnpm-workspace.yaml and reinstalls
pnpm android:release        # rebuilds expo-modules-core from source
scripts/measure.sh android 15 patched
pnpm fix off                # back to the published package
```

Changing the C++ makes Gradle build `expo-modules-core` from source instead of the prebuilt library, so the first patched build is slower.

## Results

One CSV per run in each app's `results/`, one row per restart. Cycle 0 is the cold start. MB here is KB from the CSV divided by 1024.

- Android: release build, Android 16 emulator (API 36, arm64-v8a)
- iOS: Release build, iPhone 18 Pro simulator, iOS 27.3

### Android, SDK 59 beta

| Restart | Native Heap, no fix (MB) | Native Heap, with fix (MB) | `AsyncFunctionQueue` threads, no fix | with fix |
|---|---|---|---|---|
| 0 (cold start) | 15.5 | 15.4 | 1 | 1 |
| 1 | 19.3 | 17.2 | 2 | 1 |
| 2 | 23.0 | 18.4 | 3 | 1 |
| 3 | 25.2 | 18.3 | 4 | 1 |
| 4 | 27.4 | 18.4 | 5 | 1 |
| 5 | 29.8 | 18.4 | 6 | 1 |
| 10 | 41.3 | 18.5 | 11 | 1 |
| 15 | 53.0 | 18.6 | 16 | 1 |

### Android, SDK 58

| Restart | Native Heap, no fix (MB) | Native Heap, with fix (MB) | `AsyncFunctionQueue` threads, no fix | with fix |
|---|---|---|---|---|
| 0 (cold start) | 16.5 | 16.5 | 1 | 1 |
| 1 | 19.6 | 17.4 | 2 | 1 |
| 2 | 22.9 | 18.2 | 3 | 1 |
| 3 | 25.2 | 18.0 | 4 | 1 |
| 4 | 27.6 | 18.1 | 5 | 1 |
| 5 | 30.2 | 18.2 | 6 | 1 |
| 10 | 42.4 | 18.3 | 11 | 1 |
| 15 | 54.7 | 18.5 | 16 | 1 |

- Native Heap is the App Summary `Native Heap:` Pss.
- `hades` and `mqt_v_js` thread counts stay the same in every run.

### iOS, SDK 59 beta (no fix)

| Restart | phys_footprint (MB) | Objective-C classes | Live `AppContext`s |
|---|---|---|---|
| 0 (cold start) | 35 | 100,368 | 1 |
| 1 | 71 | 100,617 | 1 |
| 2 | 75 | 100,622 | 1 |
| 5 | 85 | 100,622 | 1 |
| 10 | 104 | 100,622 | 1 |
| 15 | 123 | 100,622 | 1 |

- Classes stop growing after the second restart: #51024 works.
- phys_footprint still grows about 3.7 MB per restart.

### iOS, SDK 58 (no fix)

| Restart | phys_footprint (MB) | Objective-C classes | Live `AppContext`s |
|---|---|---|---|
| 0 (cold start) | 36 | 100,471 | 1 |
| 1 | 71 | 100,871 | 1 |
| 2 | 78 | 101,024 | 1 |
| 5 | 98 | 101,468 | 1 |
| 10 | 126 | 102,208 | 1 |
| 15 | 144 | 102,948 | 1 |

- Classes grow by about 150 per restart (148 from the third on) and are never freed.
- phys_footprint grows about 5 MB per restart.

### Other runs

- `sdk58/results/ios-unpatched-run1.csv`: an earlier run without the `AppContext` count, same growth.
- `sdk59/results/ios-unpatched-first-try.csv`: an earlier run with less time between restarts, stopped after 11, same growth.

## License

[MIT](LICENSE)
