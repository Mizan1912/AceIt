# Hosting AceIt in the cloud, free, with no card

Checked 13 Dec 2026 against the providers' own pages ([Render free](https://render.com/docs/free),
[Render pricing](https://render.com/pricing), [Neon pricing](https://neon.com/pricing),
[Supabase pricing](https://supabase.com/pricing)). Free plans change, so look at
those pages again before you sign up.

Your laptop is not needed once this is set up. Everything runs in the cloud:
the app, the database, your files, the Telegram bot, reminders, and the heavy
jobs (reading scanned papers, collecting papers, checking official pages).

## What runs where

| Part                          | Where                                   | Free limits that matter                                                                                                                                                                                  |
| ----------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The app and API (one service) | **Render**, free web service, Singapore | 512 MB memory, 0.1 CPU, 750 hours a month (a month has at most 744, so one service runs all month). Sleeps after 15 minutes without visits; waking takes about a minute. Disk is wiped on every restart. |
| Database and your files       | **Neon**, free Postgres, Singapore      | 1 GB, never paused for being idle, no time limit, no card ("The Free plan is permanent (not a trial)"). 100 compute-hours a month; it pauses itself after 5 idle minutes and wakes on the next query.    |
| Heavy jobs (cloud worker)     | **GitHub Actions** in this repository   | Free for public repositories. Runs when you upload a scanned paper (within a minute or two) and twice a day on a schedule.                                                                               |
| Nightly backup                | **GitHub Actions**                      | Locked with your passphrase, kept 30 days.                                                                                                                                                               |
| Keep-awake ping               | **cron-job.org**, free                  | Calls `/api/health` every 10 minutes so the server does not sleep.                                                                                                                                       |
| Android app                   | GitHub Actions builds it                | See [ANDROID.md](ANDROID.md).                                                                                                                                                                            |

### Measured on this laptop (13 Dec 2026)

- The API uses about 190 MB at rest in development, and 345 MB in the cloud
  image while serving the app. The limit is 512 MB.
- Database: 19 MB. Your files (fetched papers, uploads): about 320 MB. Both
  together fit Neon's 1 GB with room to grow.
- Reading a scanned 38-page paper (OCR) peaks at about 700 MB. That is more
  than the free server has, so the cloud worker does it instead. A GitHub
  runner has several GB of memory.

### Why these pieces

- **Render's own free database is not used**: it is deleted 30 days after it is
  created ("Free Render Postgres databases expire 30 days after creation").
- **Files go into the database**, because Render's disk is wiped on every
  restart, redeploy and sleep. Setting `STUDYOS_FILES=db` makes this happen.
- **Supabase free** was the other database option. It pauses projects after 1
  week of inactivity and gives 500 MB, so Neon fits better.
- **Keep-awake pings**: Render's pages do not forbid them. They only warn about
  services that themselves send unusually heavy traffic. One ping every 10
  minutes keeps the server awake; 24 hours × 31 days = 744 hours is within the
  750 free hours. Do not create a second free web service in the same Render
  account, or the hours run out before the month ends.

### What it cannot do for free (honest limits)

- **Cold start**: if the ping stops, the first visit after a sleep waits about
  a minute while the server wakes.
- **Bandwidth**: about 5 GB a month on each of Render and Neon. That is plenty
  for one person; heavy video backgrounds would use it up faster. On the online
  server, background videos are limited to 25 MB each.
- **Rules can change**: free plans are changed by providers from time to time.
  If one goes away, the backup and the restore steps below move everything to
  another host, or back to the laptop, in a few minutes.
- **Render says free services are not for "production"**. For one student's
  study app it is fine; Render may restart it at any time, which only costs a
  minute.
- **Scheduled GitHub jobs** stop if the repository has no activity for 60 days.
  GitHub emails you first; one click on "Enable workflow" starts them again.
- **New exams** added in the app are written to the content folder, which the
  cloud server does not keep. Add new exams on the laptop and push them.

## Your steps

Accounts need only an email (or "Sign in with GitHub"). No card anywhere. Never
paste a password, key or connection string in chat: they go only into the
provider pages named below.

### 1. Neon: the database (5 minutes)

1. Open https://neon.com and click **Sign up**. Choose **Continue with GitHub**
   and sign in as Mizan1912, or use your email.
2. Create a project: name `aceit`, Postgres version as offered, region
   **AWS Asia Pacific (Singapore)**. Click **Create project**.
3. On the project page click **Connect**. Turn **Connection pooling off**, and
   copy the connection string (it starts with `postgresql://` and ends with
   `sslmode=require`).
4. On the laptop, create the file `D:\AceIt\deploy\cloud.env` with one line:
   `CLOUD_DATABASE_URL=` followed by that string. This file is never committed.
   Then tell me "cloud.env is ready", and I copy your laptop data into Neon
   (step 5). You can also run it yourself:

   ```powershell
   powershell -ExecutionPolicy Bypass -File D:\AceIt\deploy\move-to-cloud.ps1
   ```

### 2. GitHub secrets: for the worker, backups and the app (5 minutes)

On https://github.com/Mizan1912/AceIt go to **Settings → Secrets and variables
→ Actions → New repository secret**, and add each of these (name exactly as
written, value pasted into the box):

| Name                                                   | Value                                                                                                             |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                         | The same Neon connection string as in step 1                                                                      |
| `BACKUP_PASSPHRASE`                                    | A long sentence only you know, at least 12 characters. **Write it on paper**: without it no backup can be opened. |
| `ANDROID_KEY_PASSPHRASE`                               | The one line in `D:\AceIt\storage\android-signing\passphrase.txt`                                                 |
| `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` | Optional: the same AI keys as in the laptop's `.env`, so the worker can use AI                                    |

### 3. A token so the server can start the worker right away (3 minutes, optional)

Without it, uploaded scans are read at the next scheduled run (06:47 or 18:47
India time). With it, within a couple of minutes.

1. GitHub → your picture → **Settings → Developer settings → Personal access
   tokens → Fine-grained tokens → Generate new token**.
2. Name `aceit-worker`; expiration: the longest offered; **Repository access →
   Only select repositories → Mizan1912/AceIt**.
3. **Permissions → Repository permissions → Actions → Read and write**. Nothing
   else.
4. **Generate token** and copy it. It goes into Render in the next step, as
   `GITHUB_DISPATCH_TOKEN`.

### 4. Render: the server (10 minutes)

1. Open https://render.com, click **Get Started**, choose **GitHub** and sign in
   as Mizan1912. If Render asks for a card, stop and tell me: the plan is meant
   to need none.
2. Click **New → Blueprint**, connect the **Mizan1912/AceIt** repository, and
   click **Connect**. Render reads `render.yaml` and shows one free web service
   called `aceit`.
3. Fill in the values it asks for:
   - `DATABASE_URL`: the Neon connection string.
   - `GITHUB_DISPATCH_TOKEN`: the token from step 3 (or leave empty).
   - `TELEGRAM_BOT_TOKEN`: the same as in the laptop's `.env` (or leave empty).
   - `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`: the same as on the
     laptop (or leave empty).
   - `STUDYOS_SETUP_TOKEN` is made by Render itself.
4. Click **Apply**. The first build takes about 5–8 minutes. When it says
   **Live**, the address is at the top, like `https://aceit-xxxx.onrender.com`.
5. Open **aceit → Environment**, click the eye next to `STUDYOS_SETUP_TOKEN` and
   keep that page open: you need the code once, in step 7.

The laptop's own copy stops being the main one once you use the cloud. Use one
copy at a time.

### 5. Move your data (before the first sign-in)

Done by `deploy\move-to-cloud.ps1` (step 1.4). It copies the laptop database
into Neon and then your files (`pnpm files:to-db`). Run it again only if you
studied on the laptop in between; it replaces the cloud copy.

### 6. cron-job.org: keep it awake (3 minutes)

1. Open https://cron-job.org and sign up with your email (free, no card).
2. **Create cronjob**: title `AceIt awake`, URL
   `https://aceit-xxxx.onrender.com/api/ping` (your address; it answers with an
   empty "204", so it can never fail as "output too large"), schedule
   **every 5 minutes**. In **Advanced**: timeout **30 seconds**. In
   **Notifications**: turn on "the job fails" and "the job is disabled". Save,
   and check the job is **Enabled**.
3. If the server was down for a while, cron-job.org switches the job off by
   itself ("Inactive"). Turn it back on: **Edit → Enable job → Save**.
4. Check it works: open `https://aceit-xxxx.onrender.com/api/health`. Under
   `pings` you should see `cron-job.org` with `minutesBetween` around 5.

### 7. First sign-in

Open your Render address in the browser. It asks for the **setup code** (the
`STUDYOS_SETUP_TOKEN` from step 4.5) and a new password of at least 12
characters. After that you sign in with the password only, on the web and in
the Android app.

## Backups and "what if a free plan disappears?"

- **Every night** (03:10 India time) GitHub saves the whole cloud database,
  files included, locked with your `BACKUP_PASSPHRASE`: **Actions → Nightly
  backup → the latest run → Artifacts → aceit-backup**. Kept 30 days.
- **Any time**: in the app, **Setup → Your data → Download a backup** gives a
  file with your own progress.
- **Restore anywhere** (another free host, a new Neon project, or the laptop):
  1. Download and unzip the artifact, then unlock it:

     ```powershell
     $env:BACKUP_PASSPHRASE = Read-Host "Backup passphrase"; node D:\AceIt\scripts\backup-crypt.mjs unlock aceit-2026-12-14.dump.enc aceit.dump
     ```

  2. Load it into the new database (Docker Desktop running):

     ```powershell
     docker run --rm -v "${PWD}:/in" postgres:18 pg_restore --clean --if-exists --no-owner --no-privileges -d "NEW_DATABASE_URL" /in/aceit.dump
     ```

     For the laptop, `NEW_DATABASE_URL` is
     `postgres://studyos:studyos@host.docker.internal:5433/studyos`. Then add
     `STUDYOS_FILES=db` to the laptop's `.env`, so it reads the files from the
     database as the cloud server did, and start it as usual with `pnpm dev`.

## Updating

Every push to `main` makes Render rebuild and restart by itself (about 5
minutes). The database and files are untouched.

## The files behind this

- `render.yaml`: the Render Blueprint (one free Docker web service).
- `deploy/Dockerfile.cloud`: the image. One Node process serves the API and the
  built web app (`STUDYOS_WEB_DIR`), with files in the database
  (`STUDYOS_FILES=db`) and heavy jobs sent to the worker (`STUDYOS_HEAVY=worker`).
  Migrations and content are applied on each start.
- `backend/src/worker.ts` and `.github/workflows/cloud-worker.yml`: the cloud
  worker. Its public log shows only `[worker]` lines with job kinds and counts.
- `.github/workflows/backup.yml` and `scripts/backup-crypt.mjs`: nightly locked
  backups (AES-256-GCM, key from your passphrase).
- `deploy/move-to-cloud.ps1`: laptop → cloud, once.
- The older single-server setup (`deploy/Dockerfile`, `deploy/docker-compose.prod.yml`)
  still works on any always-on machine, but is not used in the plan above.

## Tested on this laptop

- The cloud image built and started against an empty database: migrations and
  content applied, web app served, sign-in required, 345 MB in use.
- Signed in as the Android app (token), uploaded a scanned 2023 paper: the
  server saved it and queued it; the worker read it (22 s) and added its
  questions.
- The phone app's origin is allowed by CORS and a random website is refused.
- Backup lock/unlock round trip, and a wrong passphrase is refused.
- Backend tests: 130 passed.
