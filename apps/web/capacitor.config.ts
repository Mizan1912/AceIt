import type { CapacitorConfig } from "@capacitor/cli";

/**
 * The Android app: the same web app, its pages and art shipped inside the APK
 * (served from https://localhost on the phone), talking to your server at the
 * address you type on first run. Built on GitHub: .github/workflows/android.yml.
 */
const config: CapacitorConfig = {
  appId: "app.aceit.study",
  appName: "AceIt",
  webDir: "dist",
  android: {
    // Your server must use https (Render does); no plain-http traffic.
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 2000,
      launchAutoHide: false,
      backgroundColor: "#14110d",
      showSpinner: false,
      androidScaleType: "CENTER_CROP",
    },
    Keyboard: { resizeOnFullScreen: true },
    LocalNotifications: { iconColor: "#c8a24a" },
  },
};

export default config;
