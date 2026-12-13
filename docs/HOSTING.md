# Hosting StudyOS for free (so it works when the laptop is off)

Checked 13 Dec 2026 against the providers' own pages. Free tiers change, so check
the live page before signing up.

## What StudyOS needs from a host

- Node (Fastify API) running all the time: the Telegram bot, the 12-hour Exam
  Radar and the daily current-affairs refresh are background jobs. A host that
  sleeps stops them.
- Postgres with pgvector, about 1 GB to start (database ~0.1 GB today).
- A disk for files: about 320 MB today (fetched papers, uploads, figures,
  characters), growing.
- HTTPS and an address that does not change.
- No surprise bills (PRD: zero spend, no paid fallback).

## The options

| Option | Always on? | Database | File storage | Card needed | Catch |
| --- | --- | --- | --- | --- | --- |
| **Oracle Cloud Always Free (Ampere A1 VM)** | Yes | Our own Postgres on the VM | 200 GB block storage | Yes (identity check) | Arm VM allowance was reported cut to 2 CPU / 12 GB from 18 Aug 2026 (Oracle's page still shows 4 / 24); sign-up often refused or "out of capacity"; stay on the free account type, not Pay As You Go |
| **Google Cloud e2-micro (Always Free)** | Yes | Our own Postgres on the VM | 30 GB disk | Yes (billing account) | Only 1 GB RAM (needs a swap file); US regions only (us-west1, us-central1, us-east1), so slower from India; 1 GB/month outbound data free; anything outside the free shape is billed |
| Render free | **No**, sleeps after 15 min idle (about 1 min to wake) | Free Postgres **deleted after 30 days**, 1 GB, no backups | Lost on every sleep | No | Bot and schedules stop when asleep |
| Koyeb free | Free instance 512 MB, may scale to zero | Free Postgres only 5 compute-hours a month | No persistent disk | No | Too small for this app |
| Fly.io | No free allowance for new accounts (trial only) | — | — | Yes | Not free |
| Supabase free (database only) | Paused after 7 days of low activity | 500 MB | 1 GB files | No | Still needs a separate always-on app host |

Sources: [Oracle Always Free resources](https://docs.oracle.com/iaas/Content/FreeTier/resourceref.htm),
[report of the Oracle A1 cut](https://linuxiac.com/?p=214114),
[Google Cloud free e2-micro](https://cloud.google.com/free/docs/compute-getting-started),
[Render free](https://render.com/docs/free),
[Render Postgres 30-day expiry](https://render.com/changelog/free-postgresql-instances-now-expire-after-30-days-previously-90),
[Koyeb databases](https://www.koyeb.com/docs/databases),
[Fly.io billing](https://fly.io/docs/about/billing/),
[Supabase pausing](https://supabase.com/docs/guides/platform/free-project-pausing).

## Recommendation

**One always-free virtual machine running the whole app with Docker.**

1. **First choice: Oracle Cloud Always Free, Ampere A1 VM** (2 CPU, 12 GB RAM,
   Mumbai or Hyderabad region). It is plenty for StudyOS, it is in India, and it
   never sleeps.
2. **If Oracle refuses the sign-up or has no capacity: Google Cloud e2-micro**
   in us-central1. It is small but works with a 2 GB swap file; pages will feel a
   little slower from India.

Why not the app platforms: they either sleep (the Telegram bot and schedules
stop), delete the free database after a month, or have no lasting disk for
your files.

**To stay at zero cost:** use only the always-free shapes above, keep Oracle on
the free account type (do not upgrade to Pay As You Go), set a budget alert
of ₹1 on either provider, and do not add paid extras (bigger VM, load
balancer, extra disks, static IP on Google is free only while attached).

## What is in this repository for the server

- `deploy/docker-compose.prod.yml` runs four containers:
  - **db**: Postgres 17 with pgvector, not reachable from the internet.
  - **api**: the StudyOS server. On every start it applies database
    migrations and the content files, then serves `/api`. Health check:
    `/api/health`.
  - **proxy**: Caddy. It serves the web app, passes `/api` to the API, and
    gets and renews the HTTPS certificate by itself.
  - **backup**: every 24 hours, a database dump and a copy of your files in a
    `backups` volume, keeping 14 days.
- `deploy/.env.example`: the settings. You copy it to `deploy/.env` on the
  server and fill it in there. Secrets live only in that file.
- `deploy/restore.sh`: loads the data from your laptop into the server.
- `scripts/export-for-server.ps1`: makes the two export files on your laptop.

### Sign-in (on the server only)

The server copy always requires a login (`STUDYOS_AUTH=required`):

- First visit: you type the **setup code** (`STUDYOS_SETUP_TOKEN` from
  `deploy/.env`) and choose a password of at least 12 characters. Without the
  code, nobody who finds the address first can claim it.
- The password is stored only as a salted scrypt hash.
- Login tries are limited (5 per 15 minutes per address, 30 overall).
- The session cookie is httpOnly, Secure and SameSite=Strict, valid 30 days.
- Every request that changes something must come from the app itself (the
  `X-StudyOS` header), which blocks cross-site request forgery.
- Every `/api` route except health and sign-in needs the login.
- AI and Telegram keys stay on the server and are never sent to the browser.
- Setup has a "Sign-in" card to change the password (this signs out other
  devices) and to sign out.

On your PC nothing changes: sign-in stays off there.

## Moving your data, and which copy is "the real one"

Once the server is running, **the server is the only real copy.** Use the
web address on your phone and on the laptop. Do not keep studying in the old
laptop app, because the two copies do not sync; anything done on the laptop
after the move stays on the laptop only.

The move is one-time:

1. On the laptop, run `scripts/export-for-server.ps1`. It makes
   `exports/studyos-<date>.dump` (your database, ~1 MB) and
   `exports/storage-<date>.tar.gz` (your files, ~170 MB).
2. Copy both files to the server and run `deploy/restore.sh` (steps below).

To move back later, use a nightly backup from the server the same way.

## Your steps (only you can do these)

I will not create accounts or deploy anything; each step below is yours, and
you never need to paste a password or key into a chat.

### A. Free address (DuckDNS, 2 minutes)

1. Open https://www.duckdns.org and sign in with Google or GitHub.
2. Type a name (for example `mizan-aceit`) and click **add domain**.
   Your address is `mizan-aceit.duckdns.org`.
3. Leave the page open; you will paste the server's IP there in step B7.

### B. The server (Oracle Cloud Always Free)

1. Open https://www.oracle.com/cloud/free/ and click **Start for free**.
   Choose **India West (Mumbai)** or **India South (Hyderabad)** as home
   region (this cannot be changed later). The card is only for an identity
   check; keep the account on the Free Tier.
2. In the console: **Billing & Cost Management → Budgets → Create Budget**,
   amount 1, alert at 100%, your email.
3. **Compute → Instances → Create instance.**
   - Image: **Canonical Ubuntu 24.04**.
   - Shape: **Ampere → VM.Standard.A1.Flex**, 2 OCPU, 12 GB memory (the badge
     must say "Always Free-eligible").
   - Networking: keep "Assign a public IPv4 address".
   - SSH keys: **Generate a key pair** and click **Save private key**. Keep the
     file safe; it is your key to the server.
   - Boot volume: 100 GB is still free (up to 200 GB total).
   - Click **Create**. If it says "Out of capacity", try another
     availability domain or try again later, or use plan C below.
4. Open the instance → **Subnet → Default security list → Add ingress
   rules**: source `0.0.0.0/0`, TCP, destination ports `80,443`.
5. Copy the **Public IP address** from the instance page.
6. On your PC, connect (PowerShell):

   ```powershell
   ssh -i $HOME\Downloads\ssh-key-*.key ubuntu@YOUR_SERVER_IP
   ```

7. In DuckDNS, paste the IP into your domain and click **update ip**.

### C. Plan B: Google Cloud e2-micro (only if Oracle fails)

1. https://cloud.google.com/free → **Get started for free**, create a billing
   account, then **Billing → Budgets & alerts**: budget ₹1 with alerts.
2. **Compute Engine → VM instances → Create**: region **us-central1**,
   machine **e2-micro**, boot disk **Ubuntu 24.04, Standard persistent disk,
   30 GB**, tick **Allow HTTP** and **Allow HTTPS**. Create.
3. Click **SSH** next to the VM (opens in the browser). Copy the
   **External IP** into DuckDNS.
4. Add a 2 GB swap file first (the VM has only 1 GB memory):

   ```sh
   sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```

### D. Install and start StudyOS on the server (copy-paste)

On the server (Ubuntu), run these one at a time:

```sh
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && exit
```

Connect again (step B6), then:

```sh
git clone https://github.com/Mizan1912/AceIt.git && cd AceIt
cp deploy/.env.example deploy/.env
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" >> deploy/.env
echo "STUDYOS_SETUP_TOKEN=$(openssl rand -hex 16)" >> deploy/.env
nano deploy/.env
```

In the editor: set `STUDYOS_DOMAIN=` to your DuckDNS address, and paste your AI
and Telegram keys if you want them (the database password and setup code are
already filled in at the bottom).
Save with Ctrl+O, Enter, Ctrl+X. (If the GitHub repository is private, GitHub
will ask you to sign in for the clone; use a GitHub token you create yourself.)

Start it (the first build takes about 5–10 minutes):

```sh
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
```

### E. Move your data (before you set the password)

1. On the laptop, in PowerShell:

   ```powershell
   cd D:\AceIt; .\scripts\export-for-server.ps1
   ```

2. Copy the two files to the server (replace the date and IP):

   ```powershell
   scp -i $HOME\Downloads\ssh-key-*.key D:\AceIt\exports\studyos-2026-12-13.dump D:\AceIt\exports\storage-2026-12-13.tar.gz ubuntu@YOUR_SERVER_IP:AceIt/
   ```

3. On the server:

   ```sh
   cd ~/AceIt && sh deploy/restore.sh studyos-2026-12-13.dump storage-2026-12-13.tar.gz
   ```

### F. First sign-in

1. On the server, show your setup code: `grep SETUP deploy/.env`
2. Open `https://your-name.duckdns.org` on your phone. Type the setup code and
   choose your password (12+ characters).
3. On the phone's browser menu choose **Add to Home screen**.
4. If you use the Telegram bot: stop StudyOS on the laptop first (only one copy
   can run the bot), then send `/start` to the bot again.

### Updating later

```sh
cd ~/AceIt && git pull && docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
```

### Getting a backup off the server

```sh
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env exec backup ls -lh /backups
```

Copy one to the laptop with `docker cp` and `scp` the same way as step E,
in reverse.

## Tested on this PC

The whole production setup was run on the laptop with `STUDYOS_DOMAIN=localhost`
(Caddy's local certificate) and throwaway test values: HTTPS and the
http→https redirect, health check, a backup run, sign-in required on every API
route, first-run setup with the code, the secure cookie, sign-out, wrong
password, the CSRF block, and a full restore of the laptop data (same row
counts, all files).
