// Release-build hardening that must survive `expo prebuild` (android/ is regenerated and gitignored).
//
// v1.0.0 crashed on launch: R8 stripped the no-arg constructor of androidx.work.impl.WorkDatabase_Impl, which
// WorkManager (pulled in by expo-background-task / expo-notifications) reflects on during androidx.startup at process
// start. Fix:
//   1. Turn R8 minification and resource shrinking off for release. This app loads many reflective native modules
//      (Mobile Wallet Adapter, Nitro / quick-crypto, Expo modules, Firebase messaging, WorkManager) and a size saving is
//      not worth another startup crash. It is the primary fix.
//   2. Also append keep rules, so that if minification is switched back on the known reflective entry points survive.
const { withGradleProperties, withDangerousMod } = require('@expo/config-plugins')
const fs = require('fs')
const path = require('path')

const MARK = '# --- anchorlimit release hardening (managed by plugins/with-release-hardening.js) ---'
const RULES = `${MARK}
# Room generates <Name>_Impl classes that are created by reflection through their no-arg constructor.
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class androidx.work.impl.** { *; }
-keep class androidx.work.** { *; }
-keep class androidx.startup.** { *; }
-keepnames class * extends androidx.startup.Initializer
# Mobile Wallet Adapter
-keep class com.solana.mobilewalletadapter.** { *; }
-keep class com.solanamobile.** { *; }
# Nitro modules and react-native-quick-crypto (JNI)
-keep class com.margelo.nitro.** { *; }
-keep class com.margelo.** { *; }
-keepclasseswithmembernames class * { native <methods>; }
# Expo modules, task manager, notifications, secure store
-keep class expo.modules.** { *; }
-keep class com.google.firebase.** { *; }
-dontwarn com.google.firebase.**
# --- end anchorlimit release hardening ---
`

const PROPS = {
  'android.enableMinifyInReleaseBuilds': 'false',
  'android.enableShrinkResourcesInReleaseBuilds': 'false',
}

module.exports = function withReleaseHardening(config) {
  config = withGradleProperties(config, (c) => {
    for (const [key, value] of Object.entries(PROPS)) {
      const hit = c.modResults.find((p) => p.type === 'property' && p.key === key)
      if (hit) hit.value = value
      else c.modResults.push({ type: 'property', key, value })
    }
    return c
  })
  config = withDangerousMod(config, [
    'android',
    async (c) => {
      const file = path.join(c.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro')
      const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
      if (!cur.includes(MARK)) fs.writeFileSync(file, `${cur.replace(/\s*$/, '\n')}\n${RULES}`)
      return c
    },
  ])
  return config
}
