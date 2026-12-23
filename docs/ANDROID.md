# The AceIt Android app

The app is the same AceIt you use in the browser: the same theme, art,
characters, battle effects, transitions and menus. The pages and pictures are
inside the app, so they open instantly; your questions and progress come from
your server (see [HOSTING.md](HOSTING.md)).

Phone-only additions:

- **First run**: one screen asks for your server address (like
  `aceit-xxxx.onrender.com`). Change it later in **Setup → Server address**.
- **Sign-in** with your AceIt password; the app keeps you signed in for 30 days.
- **Can't reach the server**: a strip at the top says so, with a button to
  **Practise offline** (questions saved on the phone under Offline).
- **Notifications**: real Android notifications for reminders, while the app is
  open or in the background recently. Telegram reminders work even when the
  app is closed.
- **Back button** goes back a page; on Today it leaves the app.
- **Status bar** in the dark Scout colours; the keyboard no longer covers fields.
- **Effects**: phones with 4 or fewer processor cores start on **Light effects**
  (still scenes), so they stay smooth. Switch to **Full** in Setup →
  Appearance.
- Icon and splash screen made from Aya's art.

## Phone features and the permissions they ask for

| Feature | Where | Permission |
| --- | --- | --- |
| Notifications (prayer call, Exam Radar, reminders, quick question) | automatic | Notifications (asked once) |
| Prayer call at the exact minute | Setup → Prayer times | Alarms & reminders |
| Focus mode and the weekly phone-use report | Focus | Usage access, Display over other apps |
| App lock | Setup → Phone | your fingerprint, face or screen lock (nothing to allow) |
| Quick question at 7 pm | Setup → Phone | Notifications |
| Home-screen widget | long-press the home screen → Widgets → AceIt | none |
| Share → AceIt | the Share menu of any app | none |
| Camera scan of a question | AI tutor → Photo of a question | Camera (asked the first time) |

## Build it (free, on GitHub)

1. Add the secret `ANDROID_KEY_PASSPHRASE` (HOSTING.md step 2): the one line in
   `D:\AceIt\storage\android-signing\passphrase.txt`.
2. On https://github.com/Mizan1912/AceIt open **Actions → Android app → Run
   workflow → Run workflow** (green button). It takes about 8–12 minutes.
3. When it is green, open **Releases** (right side of the repository page): the
   newest "AceIt app 1.0.N" has the file `AceIt-1.0.N.apk`.

## Install it on your phone

1. On the phone, open https://github.com/Mizan1912/AceIt/releases/latest in
   Chrome and tap `AceIt-1.0.N.apk`.
2. If Chrome warns that the file can be harmful, tap **Download anyway**.
3. Tap **Open** when it finishes. The first time, Android asks to allow
   installing from Chrome: tap **Settings → Allow from this source**, go back,
   and tap **Install**.
4. If Play Protect asks, tap **Install anyway** (it does not know apps you build
   yourself).
5. Open AceIt, type your server address, sign in.

Updates: run the workflow again and install the new APK over the old one. Your
sign-in and offline questions stay.

## Keep the signing key safe

`D:\AceIt\storage\android-signing\` holds the app's signing key and its
passphrase. The repository has only a locked copy (`apps/web/android/release-key.enc`)
that the passphrase opens. If the passphrase is lost, a new key is needed and
the app must be uninstalled once before the next version installs. Keep a copy
of that folder (for example on a USB stick).

## For developers

- `apps/web/capacitor.config.ts`, `apps/web/android/` (Capacitor 9).
- Phone code: `apps/web/src/lib/native.ts` (loaded only in the app),
  `apps/web/src/lib/server.ts` (server address and token),
  `apps/web/src/components/ServerSetup.tsx`.
- The server accepts the app's session as `Authorization: Bearer` (and as
  `?access_token=` on pictures and videos only; the log hides it), and allows
  the app's origin `https://localhost` in CORS.
- Icons and splash: `node ../../scripts/app-icons.cjs` in `apps/web`, then
  `npx capacitor-assets generate --android`, then convert splash PNGs to WebP.
