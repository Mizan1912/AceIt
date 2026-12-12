/**
 * Prayer (namaz) times (PRD NOT-05, NOT-06, NOT-07). Optional and off until the
 * learner turns it on. Worked out on this computer with the open-source "adhan"
 * library (astronomical calculation, no internet or API key). Location is a
 * city picked from a list, or the browser's location only if the learner
 * presses "Use my location". The method, Asr school and time zone are shown
 * with the times.
 *
 * Reminders: one per prayer, a few minutes before it. Study reminders that
 * would land inside a prayer window wait until it is over.
 */
import type { FastifyInstance } from "fastify";
import {
  CalculationMethod,
  Coordinates,
  Madhab,
  PrayerTimes,
  type CalculationParameters,
} from "adhan";
import { z } from "zod";
import type { Db } from "../db/client";
import type { PrayerPrefs } from "../db/schema";
import { parse } from "../lib/http";
import { preferencesOf } from "./ai-tutor";

export const METHODS = {
  Karachi:
    "University of Islamic Sciences, Karachi (Fajr 18°, Isha 18°): common in India and Pakistan",
  MuslimWorldLeague: "Muslim World League (Fajr 18°, Isha 17°)",
  Egyptian: "Egyptian General Authority of Survey (Fajr 19.5°, Isha 17.5°)",
  UmmAlQura: "Umm al-Qura, Makkah (Isha 90 minutes after Maghrib)",
  Dubai: "Dubai (Fajr 18.2°, Isha 18.2°)",
  Kuwait: "Kuwait (Fajr 18°, Isha 17.5°)",
  Qatar: "Qatar (Isha 90 minutes after Maghrib)",
  Singapore: "Singapore (Fajr 20°, Isha 18°)",
  NorthAmerica: "ISNA, North America (Fajr 15°, Isha 15°)",
  MoonsightingCommittee: "Moonsighting Committee (season-adjusted)",
  Turkey: "Diyanet, Turkey",
  Tehran: "Institute of Geophysics, Tehran",
} as const;
export type MethodId = keyof typeof METHODS;

/** Cities offered without any location permission (lat, lng, time zone). */
export const CITIES: Record<string, [number, number, string]> = {
  Mumbai: [19.076, 72.8777, "Asia/Kolkata"],
  "Navi Mumbai": [19.033, 73.0297, "Asia/Kolkata"],
  Delhi: [28.6139, 77.209, "Asia/Kolkata"],
  Kolkata: [22.5726, 88.3639, "Asia/Kolkata"],
  Chennai: [13.0827, 80.2707, "Asia/Kolkata"],
  Bengaluru: [12.9716, 77.5946, "Asia/Kolkata"],
  Hyderabad: [17.385, 78.4867, "Asia/Kolkata"],
  Ahmedabad: [23.0225, 72.5714, "Asia/Kolkata"],
  Pune: [18.5204, 73.8567, "Asia/Kolkata"],
  Surat: [21.1702, 72.8311, "Asia/Kolkata"],
  Lucknow: [26.8467, 80.9462, "Asia/Kolkata"],
  Kanpur: [26.4499, 80.3319, "Asia/Kolkata"],
  Patna: [25.5941, 85.1376, "Asia/Kolkata"],
  Bhopal: [23.2599, 77.4126, "Asia/Kolkata"],
  Jaipur: [26.9124, 75.7873, "Asia/Kolkata"],
  Srinagar: [34.0837, 74.7973, "Asia/Kolkata"],
  Aligarh: [27.8974, 78.088, "Asia/Kolkata"],
  Moradabad: [28.8386, 78.7733, "Asia/Kolkata"],
  Bareilly: [28.367, 79.4304, "Asia/Kolkata"],
  Varanasi: [25.3176, 82.9739, "Asia/Kolkata"],
  Prayagraj: [25.4358, 81.8463, "Asia/Kolkata"],
  Ranchi: [23.3441, 85.3096, "Asia/Kolkata"],
  Guwahati: [26.1445, 91.7362, "Asia/Kolkata"],
  Bhubaneswar: [20.2961, 85.8245, "Asia/Kolkata"],
  Visakhapatnam: [17.6868, 83.2185, "Asia/Kolkata"],
  Kochi: [9.9312, 76.2673, "Asia/Kolkata"],
  Kozhikode: [11.2588, 75.7804, "Asia/Kolkata"],
  Thiruvananthapuram: [8.5241, 76.9366, "Asia/Kolkata"],
  Mangaluru: [12.9141, 74.856, "Asia/Kolkata"],
  "Goa (Panaji)": [15.4909, 73.8278, "Asia/Kolkata"],
  Nagpur: [21.1458, 79.0882, "Asia/Kolkata"],
  Aurangabad: [19.8762, 75.3433, "Asia/Kolkata"],
  Malegaon: [20.5579, 74.5287, "Asia/Kolkata"],
  Indore: [22.7196, 75.8577, "Asia/Kolkata"],
  Chandigarh: [30.7333, 76.7794, "Asia/Kolkata"],
  Dehradun: [30.3165, 78.0322, "Asia/Kolkata"],
  Vadodara: [22.3072, 73.1812, "Asia/Kolkata"],
  Rajkot: [22.3039, 70.8022, "Asia/Kolkata"],
  Madurai: [9.9252, 78.1198, "Asia/Kolkata"],
  Coimbatore: [11.0168, 76.9558, "Asia/Kolkata"],
  Dubai: [25.2048, 55.2708, "Asia/Dubai"],
  Dhaka: [23.8103, 90.4125, "Asia/Dhaka"],
  Karachi: [24.8607, 67.0011, "Asia/Karachi"],
};

export const DEFAULT_PRAYER: Required<Omit<PrayerPrefs, "lat" | "lng" | "city">> & {
  city: string | null;
  lat: number | null;
  lng: number | null;
} = {
  on: false,
  city: null,
  lat: null,
  lng: null,
  timeZone: "Asia/Kolkata",
  method: "Karachi",
  madhab: "hanafi",
  remindBefore: 10,
  remind: true,
  /** Minutes kept free after the prayer time for wudu and salah. */
  window: 25,
};

export const PRAYER_NAMES = ["fajr", "dhuhr", "asr", "maghrib", "isha"] as const;
export type PrayerName = (typeof PRAYER_NAMES)[number];
export const LABEL: Record<PrayerName | "sunrise", string> = {
  fajr: "Fajr",
  sunrise: "Sunrise",
  dhuhr: "Dhuhr",
  asr: "Asr",
  maghrib: "Maghrib",
  isha: "Isha",
};

function params(p: typeof DEFAULT_PRAYER): CalculationParameters {
  const m = (CalculationMethod as unknown as Record<string, () => CalculationParameters>)[p.method];
  const c = (m ?? CalculationMethod.Karachi)();
  c.madhab = p.madhab === "shafi" ? Madhab.Shafi : Madhab.Hanafi;
  return c;
}

const ymdIn = (d: Date, tz: string) => d.toLocaleDateString("en-CA", { timeZone: tz });
const hmIn = (d: Date, tz: string) =>
  d.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" });

/** The calendar day `ymd` (in the learner's zone) as the Date adhan expects (its y/m/d are read). */
function dayFor(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y!, m! - 1, d!, 12);
}

export function settingsOf(prefs: PrayerPrefs | undefined) {
  const p = { ...DEFAULT_PRAYER, ...prefs };
  if (p.city && CITIES[p.city] && (p.lat === null || p.lng === null)) {
    const [lat, lng, tz] = CITIES[p.city]!;
    return { ...p, lat, lng, timeZone: prefs?.timeZone ?? tz };
  }
  return p;
}

/** Prayer times on one day; null when it is off or has no location. */
export function prayerDay(prefs: PrayerPrefs | undefined, now = new Date(), offsetDays = 0) {
  const p = settingsOf(prefs);
  if (!p.on || p.lat === null || p.lng === null) return null;
  const base = new Date(now.getTime() + offsetDays * 86_400_000);
  const ymd = ymdIn(base, p.timeZone);
  const t = new PrayerTimes(new Coordinates(p.lat, p.lng), dayFor(ymd), params(p));
  const times = (["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"] as const).map((k) => ({
    name: k,
    label: LABEL[k],
    at: t[k].toISOString(),
    time: hmIn(t[k], p.timeZone),
  }));
  return { date: ymd, times, settings: p };
}

/** Is `at` inside a prayer window (a few minutes before, until `window` minutes after)? */
export function prayerWindowAt(prefs: PrayerPrefs | undefined, at: Date) {
  const day = prayerDay(prefs, at);
  if (!day) return null;
  const p = day.settings;
  for (const t of day.times) {
    if (t.name === "sunrise") continue;
    const start = new Date(t.at).getTime() - p.remindBefore * 60_000;
    const end = new Date(t.at).getTime() + p.window * 60_000;
    if (at.getTime() >= start && at.getTime() < end)
      return {
        name: t.name as PrayerName,
        label: t.label,
        time: t.time,
        endsAt: new Date(end).toISOString(),
      };
  }
  return null;
}

/** The prayer reminder due now, if any (shown once per prayer per day). */
export function prayerReminder(prefs: PrayerPrefs | undefined, now = new Date()) {
  const p = settingsOf(prefs);
  if (!p.on || !p.remind) return null;
  const day = prayerDay(prefs, now);
  if (!day) return null;
  for (const t of day.times) {
    if (t.name === "sunrise") continue;
    const at = new Date(t.at).getTime();
    if (now.getTime() >= at - p.remindBefore * 60_000 && now.getTime() < at + 15 * 60_000) {
      const mins = Math.round((at - now.getTime()) / 60_000);
      return {
        id: `prayer:${day.date}:${t.name}`,
        category: "prayer" as const,
        confidence: "high" as const,
        title:
          mins > 0 ? `${t.label} in ${mins} min (${t.time})` : `Time for ${t.label} (${t.time})`,
        body: "Your study timer can wait. Come back after salah.",
        link: "/",
        source: `Calculated: ${METHODS[p.method as MethodId] ?? p.method}, ${p.madhab === "shafi" ? "Shafi" : "Hanafi"} Asr, ${p.city ?? "your location"}`,
      };
    }
  }
  return null;
}

/** Today's times, the next prayer and how they were worked out. */
export function prayerToday(prefs: PrayerPrefs | undefined, now = new Date()) {
  const p = settingsOf(prefs);
  const today = prayerDay(prefs, now);
  if (!today) return { on: p.on, ready: false as const, settings: p };
  const tomorrow = prayerDay(prefs, now, 1)!;
  const upcoming = [...today.times, ...tomorrow.times.map((t) => ({ ...t, tomorrow: true }))].find(
    (t) => t.name !== "sunrise" && new Date(t.at).getTime() > now.getTime(),
  );
  return {
    on: true,
    ready: true as const,
    date: today.date,
    times: today.times,
    next: upcoming ?? null,
    inWindow: prayerWindowAt(prefs, now),
    settings: p,
    method: {
      name: METHODS[p.method as MethodId] ?? p.method,
      asr: p.madhab === "shafi" ? "Shafi, Maliki, Hanbali (shadow 1×)" : "Hanafi (shadow 2×)",
      timeZone: p.timeZone,
      place:
        p.city ??
        `your location (${p.lat!.toFixed(3)}, ${p.lng!.toFixed(3)}), kept on this computer only`,
      source:
        "Calculated on this computer from the sun's position with the open-source adhan library. No internet needed. Your local masjid's times may differ by a few minutes.",
    },
  };
}

export const prayerBody = z
  .object({
    on: z.boolean(),
    city: z.string().max(60).nullable(),
    lat: z.number().min(-90).max(90).nullable(),
    lng: z.number().min(-180).max(180).nullable(),
    timeZone: z.string().max(60),
    method: z.enum(Object.keys(METHODS) as [MethodId, ...MethodId[]]),
    madhab: z.enum(["hanafi", "shafi"]),
    remindBefore: z.number().int().min(0).max(60),
    remind: z.boolean(),
    window: z.number().int().min(5).max(60),
  })
  .partial()
  .strict();

export function prayerRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/prayer", async () => {
    const prefs = await preferencesOf(db);
    return {
      ...prayerToday(prefs.prayer),
      cities: Object.keys(CITIES),
      methods: Object.entries(METHODS).map(([id, label]) => ({ id, label })),
    };
  });
  /** Times for any settings, before saving (so Setup can preview). */
  app.post("/api/prayer/preview", async (req) => {
    const b = parse(prayerBody, req.body);
    return prayerToday({ ...b, on: true });
  });
}
