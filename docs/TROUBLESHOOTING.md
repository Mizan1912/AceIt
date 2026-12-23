# If AceIt says "Can't reach your server"

Do the steps in order. Stop as soon as it works.

The free server goes to sleep when nobody uses it. Waking it takes up to
1 minute. The app now waits for it by itself and shows "Waking your server…".
So first, just wait 1 minute and tap **Try again**.

## 1. Is the phone online?

- Open any website (for example google.com) in the phone's browser.
- If it does not open: turn mobile data or Wi-Fi off and on again.

## 2. Is the server awake?

- In the phone's browser, open: **https://aceit-bec8.onrender.com/api/health**
- Wait up to 1 minute.
- You should see `{"ok":true}`.
  - You see it → go back to the app and tap **Try again**.
  - You don't see it after 2 minutes → go to step 4.

## 3. Is the address in the app right?

- In the app: **Setup** → **Server address**.
- It must say `https://aceit-bec8.onrender.com`.
- If it doesn't: tap **Change server address**, type `aceit-bec8.onrender.com`
  (no spaces), tap **Connect to my server**.

## 4. Restart the server (Render)

- On a computer, open https://dashboard.render.com and sign in.
- Click **aceit**.
- At the top: if it says "Failed" or "Suspended", or the health page never
  opened: click **Manual Deploy** → **Deploy latest commit**.
- Wait about 5 minutes until it says **Live**. Then do step 2 again.

## 5. Is the database awake? (Neon)

- Open https://console.neon.tech and sign in.
- Open the project. If it says "Suspended" or "Idle", that is normal: it wakes
  by itself. If it says the free limit is used up, tell Claude.

## 6. Are the keep-awake pings on?

- https://console.cron-job.org → **Cronjobs**: the AceIt job must not say
  **Inactive**. If it does: **Edit** → turn on **Enable job** → **Save**.
  (cron-job.org switches it off by itself after the server was down.)
- In **Edit**, check: URL `https://aceit-bec8.onrender.com/api/ping`, every
  **5 minutes**, **Advanced** → timeout **30 seconds**.
- To see it works: open https://aceit-bec8.onrender.com/api/health. Under
  `pings` there should be `cron-job.org` with `minutesBetween` around 5.
- GitHub → Mizan1912/AceIt → **Actions** → **Keep alive**: it may show some
  red runs. That is fine as long as step 2 works.

## 7. Last resort

- Download the newest app again from
  https://github.com/Mizan1912/AceIt/releases/latest and install it over the
  old one (your data stays).
- If still nothing works, tell Claude what step 2 showed.

While the server can't be reached, **Practise offline** still works with the
questions saved on the phone.
