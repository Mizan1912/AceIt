/// <reference types="@capacitor/background-runner" />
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
    // The app page is https://localhost; a laptop on your own Wi-Fi answers on
    // plain http (http://192.168.x.x:5173), so the WebView must allow that.
    // The app accepts http only for private addresses (src/lib/server.ts).
    allowMixedContent: true,
  },
  plugins: {
    // Background check every 30 min, also with the app closed:
    // prayer times, Exam Radar changes, study reminders (public/runners/background.js).
    BackgroundRunner: {
      label: "app.aceit.study.check",
      src: "runners/background.js",
      event: "check",
      repeat: true,
      interval: 30,
      autoStart: true,
    },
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
