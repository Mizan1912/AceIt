import cors from "@fastify/cors";
import Fastify from "fastify";
import type { Db } from "./db/client";
import { serveWebApp } from "./lib/web-static";
import { HttpError } from "./lib/http";
import { acquisitionRoutes } from "./modules/acquisition";
import { attemptRoutes } from "./modules/attempts";
import { bankRoutes } from "./modules/bank";
import { todayRoutes } from "./modules/today";
import { progressRoutes } from "./modules/progress";
import { offlineRoutes } from "./modules/offline";
import { radarRoutes } from "./modules/radar";
import { newExamRoutes } from "./modules/newexam";
import { tutorRoutes } from "./modules/tutor";
import { aiTutorRoutes } from "./modules/ai-tutor";
import { reminderRoutes } from "./modules/reminders";
import { libraryRoutes } from "./modules/library";
import { cardRoutes } from "./modules/cards";
import { insightRoutes } from "./modules/insights";
import { xpRoutes } from "./modules/xp";
import { telegramRoutes } from "./modules/telegram";
import { classifyRoutes } from "./modules/classify";
import { sortingRoutes } from "./modules/sorting";
import { analyticsRoutes } from "./modules/analytics";
import { paperRoutes } from "./modules/papers";
import { examSummaryRoutes } from "./modules/exam-summary";
import { unitRoutes } from "./modules/units";
import { answerRoutes } from "./modules/answers";
import { prayerRoutes } from "./modules/prayer";
import { aiReviewRoutes } from "./modules/ai-review";
import { milestoneRoutes } from "./modules/milestones";
import { gameRoutes } from "./modules/game";
import { customTopicRoutes } from "./modules/custom-topics";
import { currentAffairsRoutes } from "./modules/current-affairs";
import { characterRoutes } from "./modules/characters";
import { authRoutes } from "./modules/auth";
import { backgroundRoutes } from "./modules/backgrounds";
import { focusRoutes } from "./modules/focus";
import { plannerRoutes } from "./modules/planner";
import { backupRoutes } from "./modules/backup";
import { dashboardRoutes } from "./modules/dashboard";
import { examRoutes } from "./modules/exams";
import { mistakeRoutes } from "./modules/mistakes";
import { profileRoutes } from "./modules/profile";

export async function buildApp(db: Db, opts: { logger?: boolean } = {}) {
  // Behind the HTTPS proxy in production (TRUST_PROXY=1): real client address and https.
  const app = Fastify({
    // The Android app may put its session in ?access_token= on pictures: never log it.
    logger: opts.logger
      ? {
          serializers: {
            req: (r) => ({
              method: r.method,
              url: r.url.replace(/([?&]access_token=)[^&]*/g, "$1[hidden]"),
            }),
          },
        }
      : false,
    trustProxy: process.env.TRUST_PROXY === "1",
  });
  // The dev web app on this machine, and the Android app (its pages are served
  // from https://localhost inside the app). A website elsewhere is refused.
  await app.register(cors, {
    origin: [
      /^http:\/\/localhost:\d+$/,
      /^http:\/\/127\.0\.0\.1:\d+$/,
      "https://localhost",
      "capacitor://localhost",
    ],
    // The default allows only GET/HEAD/POST: the app's saves (PUT, PATCH, DELETE)
    // were refused by the phone as "can't reach the server".
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
    maxAge: 86_400,
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ error: err.code, message: err.message });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return reply.code(status).send({ error: "bad_request", message: (err as Error).message });
    }
    app.log.error(err);
    return reply
      .code(500)
      .send({ error: "internal", message: "Something went wrong on the server." });
  });

  // Who keeps the free server awake: the last pings per caller (cron-job.org,
  // GitHub, a browser) and how long the server has been running without a
  // sleep. Only counts and times, nothing private.
  const pings = new Map<string, { count: number; last: string; gaps: number[] }>();
  const count = (req: { headers: Record<string, unknown> }) => {
    const ua = String(req.headers["user-agent"] ?? "");
    const who = /cron-job/i.test(ua)
      ? "cron-job.org"
      : /curl/i.test(ua)
        ? "curl (GitHub keep-alive or a test)"
        : /okhttp|android|iphone|mobile/i.test(ua)
          ? "phone app"
          : "browser or other";
    const now = new Date();
    const p = pings.get(who) ?? { count: 0, last: "", gaps: [] };
    if (p.last) p.gaps = [...p.gaps, Math.round((+now - +new Date(p.last)) / 60_000)].slice(-6);
    p.count += 1;
    p.last = now.toISOString();
    pings.set(who, p);
  };
  // For keep-awake services (cron-job.org): an empty "204 No Content", so the
  // answer can never be "too large", and no database work.
  app.get("/api/ping", async (req, reply) => {
    count(req);
    return reply.code(204).send();
  });
  app.get("/api/health", async (req) => {
    count(req);
    return {
      ok: true,
      awakeForMinutes: Math.round(process.uptime() / 60),
      pings: Object.fromEntries(
        [...pings].map(([k, v]) => [k, { count: v.count, last: v.last, minutesBetween: v.gaps }]),
      ),
    };
  });
  serveWebApp(app);
  // Must come first: it guards every other route when sign-in is required.
  authRoutes(app, db);
  profileRoutes(app, db);
  examRoutes(app, db);
  attemptRoutes(app, db);
  mistakeRoutes(app, db);
  dashboardRoutes(app, db);
  acquisitionRoutes(app, db);
  bankRoutes(app, db);
  todayRoutes(app, db);
  progressRoutes(app, db);
  offlineRoutes(app, db);
  radarRoutes(app, db);
  newExamRoutes(app, db);
  tutorRoutes(app, db);
  aiTutorRoutes(app, db);
  reminderRoutes(app, db);
  libraryRoutes(app, db);
  cardRoutes(app, db);
  insightRoutes(app, db);
  xpRoutes(app, db);
  telegramRoutes(app, db);
  classifyRoutes(app, db);
  sortingRoutes(app, db);
  analyticsRoutes(app, db);
  paperRoutes(app, db);
  examSummaryRoutes(app, db);
  unitRoutes(app, db);
  answerRoutes(app, db);
  prayerRoutes(app, db);
  aiReviewRoutes(app, db);
  milestoneRoutes(app, db);
  gameRoutes(app, db);
  customTopicRoutes(app, db);
  currentAffairsRoutes(app, db);
  backgroundRoutes(app, db);
  characterRoutes(app, db);
  focusRoutes(app, db);
  plannerRoutes(app, db);
  backupRoutes(app, db);
  return app;
}
