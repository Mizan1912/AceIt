import { buildApp } from "./app";
import { createDb } from "./db/client";
import { currentProfile } from "./lib/user";
import { startJob } from "./modules/acquisition";
import { startTelegramBot } from "./modules/telegram";
import { refreshCurrentAffairs } from "./modules/current-affairs";
import { heavyOnWorker } from "./lib/heavy";

const { db } = createDb();
const app = await buildApp(db, { logger: true });
const port = Number(process.env.API_PORT ?? 3001);
// On this PC only the local web app talks to the API. In the server container
// API_HOST=0.0.0.0, and only the HTTPS proxy in front of it is public.
await app.listen({ port, host: process.env.API_HOST ?? "127.0.0.1" });

// Exam Radar (PRD v1.1 U6): check official pages on a schedule while the app runs.
// STUDYOS_RADAR_HOURS=0 turns it off. A crawl can also run on a schedule with STUDYOS_CRAWL_HOURS.
const hours = (name: string, def: number) => {
  const v = Number(process.env[name] ?? def);
  return Number.isFinite(v) && v > 0 ? v : 0;
};
const schedule = (kind: "radar" | "acquire", h: number, firstDelayMin: number) => {
  // On a small cloud server the cloud worker runs these on its own schedule.
  if (!h || heavyOnWorker()) return;
  const tick = async () => {
    try {
      const examId = (await currentProfile(db))?.examId;
      if (examId) startJob(db, examId, kind);
    } catch (e) {
      app.log.info(`Scheduled ${kind} skipped: ${(e as Error).message}`);
    }
  };
  setTimeout(() => void tick(), firstDelayMin * 60_000).unref();
  setInterval(() => void tick(), h * 3_600_000).unref();
};
schedule("radar", hours("STUDYOS_RADAR_HOURS", 12), 2);
// Your own Telegram bot (PRD TEL-02/03): runs when TELEGRAM_BOT_TOKEN is set.
startTelegramBot(db, (m) => app.log.info(m));
schedule("acquire", hours("STUDYOS_CRAWL_HOURS", 0), 10);
// Current affairs for GK (RAD-09): read once a day while the app runs. STUDYOS_NEWS_HOURS=0 turns it off.
const newsHours = hours("STUDYOS_NEWS_HOURS", 24);
if (newsHours) {
  const news = () =>
    void refreshCurrentAffairs(db).catch((e) =>
      app.log.info(`Current affairs skipped: ${(e as Error).message}`),
    );
  setTimeout(news, 5 * 60_000).unref();
  setInterval(news, newsHours * 3_600_000).unref();
}

// Question sorting (Content → Topic mapping → Sort questions): continue queued
// runs and runs paused for the free AI limit. Light enough for the small server.
// Then answers for questions whose paper printed none (your bank first, then two
// AIs that must agree), a batch at a time within the free AI limits.
const sorts = () =>
  void import("./modules/sorting").then(async ({ pumpSorts }) => {
    await pumpSorts(db, 25).catch((e) => app.log.info(`Sorting skipped: ${(e as Error).message}`));
    if (process.env.STUDYOS_AUTO_ANSWERS === "0") return;
    const examId = (await currentProfile(db).catch(() => null))?.examId;
    if (!examId) return;
    const { fillAnswers } = await import("./acquire/answer-fill");
    await fillAnswers(db, examId, { limit: 25 }).catch((e) =>
      app.log.info(`Answers skipped: ${(e as Error).message}`),
    );
  });
setTimeout(sorts, 60_000).unref();
// Every 30 min, not more: each check wakes the free database (Neon counts awake hours).
setInterval(sorts, 30 * 60_000).unref();
