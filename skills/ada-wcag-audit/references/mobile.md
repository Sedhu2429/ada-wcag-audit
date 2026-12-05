# Mobile testing

## Mobile web
`--device "iPhone 13"` (or "Pixel 7", "iPad (gen 7)") on `audit.mjs` or `agent.mjs start`. This is Chromium emulating size, touch and user agent, not Safari. Also check orientation (1.3.4), pinch zoom, and targets.

## Android apps
Needs `adb` (Android platform-tools; `ANDROID_HOME` or PATH) and a device with USB debugging, or an emulator.

**A connected phone may be someone's personal device.** Ask before the first command that reads the screen: dumps and screenshots capture whatever is shown. Ask the user to open the app under test and use a test account.

```
node <skill-dir>/scripts/mobile-android.mjs devices
node <skill-dir>/scripts/mobile-android.mjs scan --label "Home" --out a11y-android
node <skill-dir>/scripts/mobile-android.mjs list
node <skill-dir>/scripts/mobile-android.mjs tap "Settings"     # --approved only after the user agrees
node <skill-dir>/scripts/mobile-android.mjs type "shoes"
node <skill-dir>/scripts/mobile-android.mjs back
```

Checks: unnamed controls, possibly unlabelled fields, targets under 48dp, undescribed images, duplicate names, estimated text contrast, likely reading order. The tool cannot block network writes in a native app, so be careful what you tap.

TalkBack is not automated. Ask the user to enable it and swipe through the main journey: every control announced with name, role and state; order logical; dialogs hold focus; errors and changes announced; custom gestures have alternatives.

## iOS apps (experimental)
Needs a Mac with Xcode 15+ and iOS 17+. Add `scripts/mobile-ios/AccessibilityAuditTests.swift` to a UI test target, extend `walk`, then run for example:

```
xcodebuild test -scheme <App> -destination 'platform=iOS Simulator,name=iPhone 15' | grep A11Y-ISSUE
```

The file has not been compiled or run by the author. Follow with a manual VoiceOver pass and Xcode's Accessibility Inspector.
