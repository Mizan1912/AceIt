/**
 * Your own StudyOS Telegram bot (PRD 8.15: TEL-02, TEL-03, TEL-08).
 *
 * - It starts when TELEGRAM_BOT_TOKEN is in .env, and waits for it otherwise.
 * - It answers only the one Telegram account linked with a one-time code shown
 *   in StudyOS. Everyone else is told the bot is private.
 * - You forward it a post, a link, a note or a PDF; it lands in Library →
 *   From Telegram as "waiting", and only becomes study material when you
 *   confirm it there.
 * - It never joins or searches groups or channels, never scrapes, never reads
 *   anything you did not send it, and nothing is used to train AI.
 *
 * It polls Telegram (getUpdates), so it works on a laptop with no public address.
 */
import type { FastifyInstance } from "fastify";
import { randomBytes } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { savedLinks, studyDocs, telegramItems, telegramLinks } from "../db/schema";
import { extract } from "../acquire/extract";
import { HttpError, notFound, parse } from "../lib/http";
import { currentProfile, requireProfile } from "../lib/user";
import { sourceOf } from "./library";

export const TELEGRAM_EXPLAINER =
  "This is your private StudyOS bot. Forward it a post, a link, a short note or a PDF and it goes to " +
  "StudyOS → Library → From Telegram, where you confirm or reject it. It only sees what you send it. " +
  "It does not join, read or search any group or channel, does not collect anything on its own, and " +
  "nothing you send is used to train AI. Telegram's own terms still apply to what you forward.";

const PDF_MAX = 20 * 1024 * 1024; // Telegram bots can download files up to 20 MB.

export type BotState = "waiting_for_token" | "starting" | "not_linked" | "ready" | "error";
const bot = {
  state: "waiting_for_token" as BotState,
  username: null as string | null,
  error: null as string | null,
  pairCode: null as string | null,
};

const apiBase = () =>
  (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/+$/, "");
const token = () => process.env.TELEGRAM_BOT_TOKEN?.trim() || null;

async function tg<T>(method: string, body?: object, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${apiBase()}/bot${token()}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
    signal: signal ?? AbortSignal.timeout(40_000),
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    result?: T;
    description?: string;
  };
  if (!json.ok) throw new Error(json.description ?? `Telegram answered ${res.status}`);
  return json.result as T;
}

export interface TgMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: { id: number; username?: string; first_name?: string };
  text?: string;
  caption?: string;
  entities?: { type: string; offset: number; length: number; url?: string }[];
  caption_entities?: { type: string; offset: number; length: number; url?: string }[];
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
  photo?: unknown[];
  video?: unknown;
  forward_origin?: {
    type: string;
    chat?: { username?: string; title?: string };
    sender_user?: { username?: string; first_name?: string };
    sender_user_name?: string;
    message_id?: number;
  };
}

/** The first link in a message, from its text or its link entities. */
export function firstUrl(m: TgMessage): string | null {
  const body = m.text ?? m.caption ?? "";
  for (const e of [...(m.entities ?? []), ...(m.caption_entities ?? [])]) {
    if (e.type === "text_link" && e.url) return e.url;
    if (e.type === "url") {
      const u = body.slice(e.offset, e.offset + e.length);
      return /^https?:\/\//i.test(u) ? u : `https://${u}`;
    }
  }
  return /https?:\/\/\S+/i.exec(body)?.[0] ?? null;
}

/** Where a forwarded post came from, and its public link when the channel is public. */
export function originOf(m: TgMessage): { name: string | null; postUrl: string | null } {
  const o = m.forward_origin;
  if (!o) return { name: null, postUrl: null };
  const username = o.chat?.username;
  return {
    name:
      o.chat?.title ??
      (username ? `@${username}` : null) ??
      o.sender_user?.first_name ??
      o.sender_user_name ??
      null,
    postUrl: username && o.message_id ? `https://t.me/${username}/${o.message_id}` : null,
  };
}

/** Handle one incoming message. `reply` sends text back to the chat. Exported for tests. */
export async function handleMessage(
  db: Db,
  m: TgMessage,
  reply: (text: string) => Promise<void>,
): Promise<void> {
  if (m.chat.type !== "private") return; // never act in groups or channels
  const profile = await currentProfile(db);
  if (!profile) return reply("StudyOS is not set up yet. Open StudyOS on your computer first.");
  const chatId = String(m.chat.id);
  const [link] = await db.select().from(telegramLinks).where(eq(telegramLinks.userId, profile.id));
  const text = (m.text ?? "").trim();

  if (!link) {
    const code = /^\/start\s+(\S+)/.exec(text)?.[1] ?? (/^[A-Z0-9]{6}$/.test(text) ? text : null);
    if (code && bot.pairCode && code.toUpperCase() === bot.pairCode) {
      await db
        .insert(telegramLinks)
        .values({ userId: profile.id, chatId, username: m.from?.username ?? null });
      bot.pairCode = null;
      bot.state = "ready";
      return reply(`Linked. ${TELEGRAM_EXPLAINER}`);
    }
    return reply(
      "This bot belongs to a StudyOS user. To link your own account, open StudyOS → Library → From Telegram and send the code shown there.",
    );
  }
  if (link.chatId !== chatId) return reply("This bot is private.");

  if (text === "/start" || text === "/help") return reply(TELEGRAM_EXPLAINER);

  const origin = originOf(m);
  const url = firstUrl(m) ?? origin.postUrl;
  let item: typeof telegramItems.$inferInsert;
  const base = { userId: profile.id, chatId, messageId: m.message_id, origin: origin.name };
  if (m.document) {
    const isPdf =
      m.document.mime_type === "application/pdf" || /\.pdf$/i.test(m.document.file_name ?? "");
    if (!isPdf)
      return reply("I can take links, text and PDF files. This file type is not supported.");
    if ((m.document.file_size ?? 0) > PDF_MAX)
      return reply(
        "This PDF is over 20 MB, the most a Telegram bot can download. Add it in StudyOS → Ask my PDF instead.",
      );
    item = {
      ...base,
      kind: "pdf",
      text: m.caption ?? null,
      url: origin.postUrl,
      fileId: m.document.file_id,
      fileName: m.document.file_name ?? "telegram.pdf",
      fileSize: m.document.file_size ?? null,
    };
  } else if (m.photo || m.video) {
    return reply("I can take links, text and PDF files. Photos and videos are not supported yet.");
  } else if (url) {
    item = {
      ...base,
      kind: "link",
      text: (m.text ?? m.caption ?? null)?.slice(0, 4000) ?? null,
      url,
    };
  } else if (text) {
    item = { ...base, kind: "text", text: text.slice(0, 4000) };
  } else return;

  const saved = await db
    .insert(telegramItems)
    .values(item)
    .onConflictDoNothing()
    .returning({ id: telegramItems.id });
  if (saved.length)
    await reply("Got it. It's waiting in StudyOS → Library → From Telegram for you to confirm.");
}

function titleFrom(text: string | null | undefined, fallback: string) {
  const line = (text ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l && !/^https?:\/\//i.test(l));
  return (line ?? fallback).slice(0, 200);
}

let stopper: AbortController | null = null;

/** Start polling when a token is set. Returns at once; runs until the process exits. */
export function startTelegramBot(db: Db, log: (msg: string) => void) {
  if (!token()) {
    bot.state = "waiting_for_token";
    return;
  }
  stopper = new AbortController();
  const signal = stopper.signal;
  bot.state = "starting";
  void (async () => {
    try {
      const me = await tg<{ username: string }>("getMe");
      bot.username = me.username;
      const p = await currentProfile(db);
      const [link] = p
        ? await db.select().from(telegramLinks).where(eq(telegramLinks.userId, p.id))
        : [];
      if (link) bot.state = "ready";
      else {
        bot.state = "not_linked";
        bot.pairCode = randomBytes(4).toString("hex").slice(0, 6).toUpperCase();
      }
      log(`Telegram bot @${me.username} is running (${bot.state}).`);
    } catch (e) {
      bot.state = "error";
      bot.error = (e as Error).message;
      log(`Telegram bot could not start: ${bot.error}`);
      return;
    }
    let offset = 0;
    while (!signal.aborted) {
      try {
        const updates = await tg<{ update_id: number; message?: TgMessage }[]>(
          "getUpdates",
          { offset, timeout: 30, allowed_updates: ["message"] },
          AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
        );
        for (const u of updates) {
          offset = u.update_id + 1;
          if (!u.message) continue;
          const chat = u.message.chat.id;
          await handleMessage(db, u.message, async (text) => {
            await tg("sendMessage", { chat_id: chat, text }).catch(() => undefined);
          }).catch((e) => log(`Telegram message skipped: ${(e as Error).message}`));
        }
        if (bot.state === "error") bot.state = bot.pairCode ? "not_linked" : "ready";
      } catch (e) {
        if (signal.aborted) break;
        bot.state = "error";
        bot.error = (e as Error).message;
        await new Promise((r) => setTimeout(r, 15_000));
      }
    }
  })();
}

export function stopTelegramBot() {
  stopper?.abort();
}

/** Test hook. */
export function setBotForTest(s: Partial<typeof bot>) {
  Object.assign(bot, s);
}

export function telegramRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/telegram", async () => {
    const p = await requireProfile(db);
    const [link] = await db.select().from(telegramLinks).where(eq(telegramLinks.userId, p.id));
    const items = await db
      .select()
      .from(telegramItems)
      .where(eq(telegramItems.userId, p.id))
      .orderBy(desc(telegramItems.receivedAt))
      .limit(100);
    return {
      state: link && bot.state === "not_linked" ? "ready" : bot.state,
      botUsername: bot.username,
      error: bot.state === "error" ? bot.error : null,
      pairCode: link ? null : bot.pairCode,
      linked: link ? { username: link.username, at: link.linkedAt.toISOString() } : null,
      explainer: TELEGRAM_EXPLAINER,
      pending: items.filter((i) => i.status === "pending"),
      decided: items.filter((i) => i.status !== "pending").slice(0, 20),
    };
  });

  const decide = async (req: { params: unknown }) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const [item] = await db
      .select()
      .from(telegramItems)
      .where(and(eq(telegramItems.id, id), eq(telegramItems.userId, p.id)));
    if (!item) throw notFound("Telegram item");
    if (item.status !== "pending")
      throw new HttpError(409, "already_decided", "This item was already handled.");
    return { p, item };
  };

  app.post("/api/telegram/items/:id/accept", async (req) => {
    const { p, item } = await decide(req);
    const b = parse(
      z
        .object({
          title: z.string().trim().min(1).max(200).optional(),
          topicIds: z.array(z.string().min(1)).max(10).optional(),
          tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
        })
        .strict(),
      req.body ?? {},
    );
    let result: { kind: "link" | "doc"; id: string };
    if (item.kind === "pdf") {
      if (!token())
        throw new HttpError(
          409,
          "no_token",
          "The bot token is missing, so the PDF cannot be downloaded.",
        );
      const f = await tg<{ file_path: string }>("getFile", { file_id: item.fileId });
      const res = await fetch(`${apiBase()}/file/bot${token()}/${f.file_path}`, {
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok)
        throw new HttpError(
          502,
          "download_failed",
          `Telegram did not send the file (${res.status}).`,
        );
      const buf = Buffer.from(await res.arrayBuffer());
      const title = b.title ?? (item.fileName ?? "Telegram PDF").replace(/\.pdf$/i, "");
      const page = await extract(buf, "application/pdf", `${title}.pdf`);
      if (page.pages.join("").trim().length < 50)
        throw new HttpError(
          400,
          "no_text",
          "No readable text found in this PDF (a scan with no text layer?).",
        );
      const [row] = await db
        .insert(studyDocs)
        .values({ title, pages: page.pages, warnings: page.warnings })
        .returning({ id: studyDocs.id });
      result = { kind: "doc", id: row!.id };
    } else {
      const [row] = await db
        .insert(savedLinks)
        .values({
          userId: p.id,
          url: item.url,
          title:
            b.title ??
            titleFrom(item.text, item.origin ? `Post from ${item.origin}` : "Telegram message"),
          source: item.url ? sourceOf(item.url) : "Telegram",
          notes:
            [item.origin ? `Forwarded from ${item.origin}` : null, item.text]
              .filter(Boolean)
              .join("\n\n") || null,
          topicIds: b.topicIds ?? [],
          tags: b.tags ?? [],
        })
        .returning({ id: savedLinks.id });
      result = { kind: "link", id: row!.id };
    }
    await db
      .update(telegramItems)
      .set({
        status: "accepted",
        resultKind: result.kind,
        resultId: result.id,
        decidedAt: new Date(),
      })
      .where(eq(telegramItems.id, item.id));
    return { ok: true, result };
  });

  app.post("/api/telegram/items/:id/reject", async (req) => {
    const { item } = await decide(req);
    await db
      .update(telegramItems)
      .set({ status: "rejected", decidedAt: new Date() })
      .where(eq(telegramItems.id, item.id));
    return { ok: true };
  });

  app.post("/api/telegram/unlink", async () => {
    const p = await requireProfile(db);
    await db.delete(telegramLinks).where(eq(telegramLinks.userId, p.id));
    if (token() && bot.username) {
      bot.pairCode = randomBytes(4).toString("hex").slice(0, 6).toUpperCase();
      bot.state = "not_linked";
    }
    return { ok: true };
  });
}
