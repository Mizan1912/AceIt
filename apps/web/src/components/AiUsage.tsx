import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { api, type AiUsageSummary } from "../lib/api";
import { Card } from "./ui";

const n = (x: number) => x.toLocaleString("en-IN");

/** Small top-bar note: AI requests today; opens the usage panel in Setup. */
export function AiUsageBadge() {
  const u = useQuery({
    queryKey: ["ai-usage-summary"],
    queryFn: api.aiUsageSummary,
    refetchInterval: 60_000,
  });
  if (!u.data) return null;
  const t = u.data.total;
  const warn = t.limitHitsToday > 0 || u.data.providers.some((p) => p.resting);
  return (
    <Link
      to="/setup"
      hash="ai-usage"
      title="AI used today. Open AI usage in Setup."
      className={`inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-xs tabular-nums hover:bg-canvas ${warn ? "text-warn" : "text-muted"}`}
    >
      <span aria-hidden>✦</span>
      <span>
        AI {n(t.today)} today
        {warn ? " · limit hit" : ""}
      </span>
    </Link>
  );
}

function Row({ label, p }: { label: string; p: AiUsageSummary["total"] }) {
  return (
    <tr className="border-b border-line last:border-0">
      <td className="py-2 pr-2">{label}</td>
      <td className="px-2 tabular-nums">{n(p.today)}</td>
      <td className="px-2 tabular-nums">{n(p.month)}</td>
      <td className="px-2 tabular-nums max-sm:hidden">~{n(p.tokensMonth)}</td>
      <td className="px-2 tabular-nums">
        {p.limitHitsMonth ? `${p.limitHitsMonth} limit` : ""}
        {p.limitHitsMonth && p.failedMonth ? ", " : ""}
        {p.failedMonth ? `${p.failedMonth} failed` : ""}
        {!p.limitHitsMonth && !p.failedMonth ? "–" : ""}
      </td>
    </tr>
  );
}

/** Setup panel: how much AI was used, by provider and feature, and what is left today. */
export function AiUsageCard() {
  const u = useQuery({ queryKey: ["ai-usage-summary"], queryFn: api.aiUsageSummary });
  if (!u.data) return null;
  const d = u.data;
  return (
    <Card className="mt-4" id="ai-usage">
      <h2 className="font-semibold">AI usage</h2>
      <p className="mt-1 text-sm text-muted">
        {d.total.today} requests today, {d.total.month} this month (about {n(d.total.tokensMonth)}{" "}
        tokens).
        {d.last &&
          ` Last used ${new Date(d.last.at).toLocaleString()} for ${d.last.task.toLowerCase()}.`}
      </p>
      {d.providers.length > 0 && (
        <>
          <div className="relative mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="py-2 pr-2 font-medium">Provider</th>
                  <th className="px-2 font-medium">Today</th>
                  <th className="px-2 font-medium">Month</th>
                  <th className="px-2 font-medium max-sm:hidden">Tokens (month)</th>
                  <th className="px-2 font-medium">Problems</th>
                </tr>
              </thead>
              <tbody>
                {d.providers.map((p) => (
                  <Row key={p.id} label={p.label.replace(/ \(.*\)$/, "")} p={p} />
                ))}
              </tbody>
            </table>
          </div>
          <h3 className="mt-4 text-sm font-medium">Free limit left today</h3>
          <ul className="mt-1 space-y-1 text-sm">
            {d.providers.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2">
                <span>{p.label.replace(/ \(.*\)$/, "")}</span>
                <span className="text-muted tabular-nums">
                  {p.resting
                    ? `resting until ${new Date(p.resting.until).toLocaleTimeString()} (${p.resting.reason})`
                    : p.leftToday !== null
                      ? `${n(p.leftToday)} of ${n(p.dailyLimit!)} requests`
                      : "set per account by the provider"}
                  {!p.allowed && " · not allowed in the app yet"}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {d.tasks.length > 0 && (
        <>
          <h3 className="mt-4 text-sm font-medium">Used for</h3>
          <ul className="mt-1 space-y-1 text-sm">
            {d.tasks.map((t) => (
              <li key={t.task} className="flex justify-between gap-2">
                <span>{t.label}</span>
                <span className="text-muted tabular-nums">
                  {t.today} today · {t.month} this month
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-3 text-xs text-muted">{d.note}</p>
    </Card>
  );
}
