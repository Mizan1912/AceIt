import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, type TelegramItem } from "../lib/api";
import { Card, btnPrimary, btnSecondary } from "./ui";

const KIND: Record<TelegramItem["kind"], string> = { link: "Link", text: "Note", pdf: "PDF" };

function ItemRow({
  item,
  topics,
}: {
  item: TelegramItem;
  topics: { id: string; label: string }[];
}) {
  const qc = useQueryClient();
  const [topicId, setTopicId] = useState("");
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["telegram"] });
    void qc.invalidateQueries({ queryKey: ["links"] });
    void qc.invalidateQueries({ queryKey: ["docs"] });
  };
  const accept = useMutation({
    mutationFn: () => api.telegramAccept(item.id, topicId ? { topicIds: [topicId] } : {}),
    onSuccess: done,
  });
  const reject = useMutation({ mutationFn: () => api.telegramReject(item.id), onSuccess: done });
  const id = `tg-topic-${item.id}`;
  return (
    <li className="py-3">
      <p className="text-xs text-muted">
        {KIND[item.kind]} · {new Date(item.receivedAt).toLocaleString()}
        {item.origin ? ` · from ${item.origin}` : ""}
      </p>
      {item.kind === "pdf" && <p className="font-medium break-words">{item.fileName}</p>}
      {item.url && (
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all text-sm text-brand underline"
        >
          {item.url}
        </a>
      )}
      {item.text && <p className="mt-1 line-clamp-4 text-sm whitespace-pre-line">{item.text}</p>}
      <div className="mt-2 flex flex-wrap items-end gap-2">
        {item.kind !== "pdf" && (
          <div className="min-w-0 flex-1 basis-56">
            <label htmlFor={id} className="block text-xs text-muted">
              Topic (optional)
            </label>
            <select
              id={id}
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              className="min-h-11 w-full min-w-0 rounded-md border border-line bg-surface px-2 text-sm"
            >
              <option value="">No topic</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        )}
        <button className={btnPrimary} disabled={accept.isPending} onClick={() => accept.mutate()}>
          {item.kind === "pdf" ? "Add to Notes & files" : "Save to Library"}
        </button>
        <button
          className={btnSecondary}
          disabled={reject.isPending}
          onClick={() => reject.mutate()}
        >
          Reject
        </button>
      </div>
      {(accept.error || reject.error) && (
        <p className="mt-1 text-sm text-bad">{((accept.error ?? reject.error) as Error).message}</p>
      )}
    </li>
  );
}

/** Library → From Telegram: link your own bot, then confirm or reject what you forwarded (PRD TEL-02/03/08). */
export function TelegramInbox({ topics }: { topics: { id: string; label: string }[] }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["telegram"], queryFn: api.telegram, refetchInterval: 20_000 });
  const unlink = useMutation({
    mutationFn: api.telegramUnlink,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["telegram"] }),
  });
  if (!q.data) return null;
  const d = q.data;
  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">From Telegram</h2>
        {d.state === "ready" && d.botUsername && (
          <a
            href={`https://t.me/${d.botUsername}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-brand underline"
          >
            Open @{d.botUsername}
          </a>
        )}
      </div>
      <p className="mt-1 text-sm text-muted">{d.explainer}</p>

      {d.state === "waiting_for_token" && (
        <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
          Waiting for your bot token. Create a bot with @BotFather in Telegram, put its token in
          D:\AceIt\.env as <code>TELEGRAM_BOT_TOKEN=…</code>, then restart StudyOS.
        </p>
      )}
      {d.state === "starting" && <p className="mt-3 text-sm">Starting the bot…</p>}
      {d.state === "error" && (
        <p className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm">
          The bot can't reach Telegram right now: {d.error}. It keeps trying. If the token was
          changed, check it in .env and restart StudyOS.
        </p>
      )}
      {d.state === "not_linked" && d.pairCode && (
        <div className="mt-3 rounded-md border border-blue-200 bg-blue-50 p-3 text-sm">
          <p className="font-medium">Link your Telegram account</p>
          <p className="mt-1">
            Open{" "}
            <a
              className="text-brand underline"
              href={`https://t.me/${d.botUsername}?start=${d.pairCode}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              @{d.botUsername}
            </a>{" "}
            and tap Start, or send it this code:{" "}
            <span className="font-mono text-base font-semibold tracking-widest">{d.pairCode}</span>
          </p>
        </div>
      )}

      {d.pending.length > 0 ? (
        <>
          <h3 className="mt-4 text-sm font-semibold">Waiting for you ({d.pending.length})</h3>
          <ul className="divide-y divide-line">
            {d.pending.map((i) => (
              <ItemRow key={i.id} item={i} topics={topics} />
            ))}
          </ul>
        </>
      ) : (
        d.state === "ready" && (
          <p className="mt-3 text-sm text-muted">
            Nothing waiting. Forward a post, link, note or PDF to your bot and it appears here.
          </p>
        )
      )}
      {d.linked && (
        <p className="mt-3 text-xs text-muted">
          Linked to {d.linked.username ? `@${d.linked.username}` : "your account"}.{" "}
          <button
            className="min-h-11 underline hover:text-bad"
            onClick={() => {
              if (
                confirm("Unlink your Telegram account? The bot will stop accepting your messages.")
              )
                unlink.mutate();
            }}
          >
            Unlink
          </button>
        </p>
      )}
    </Card>
  );
}
